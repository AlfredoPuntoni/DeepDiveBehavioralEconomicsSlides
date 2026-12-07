// All sound is made here with the Web Audio API, so the show needs no sound files.
let ctx = null, master = null, muted = false, bed = null, probe = null, hallIn = null, hiss = null, shift = 0, late = 0;

let tried = 0, heard = null;
function build() {
  ctx = new (window.AudioContext || window.webkitAudioContext)();
  master = ctx.createGain();
  master.gain.value = muted ? 0 : 0.7;
  const comp = ctx.createDynamicsCompressor();
  master.connect(comp); comp.connect(ctx.destination);
  // A big empty hall, made from fading noise. Sounds sent here ring on after they stop, which is what makes them feel huge.
  hallIn = ctx.createConvolver(); hallIn.buffer = hall(3.8);
  const wet = ctx.createGain(); wet.gain.value = 0.85; hallIn.connect(wet); wet.connect(master);
  hiss = noiseBuffer(6); // one stretch of noise that every sound borrows from, so no sound has to make its own
  try { chipKit(); } catch { kit = null; } // the sounds of chips and grit landing, worked out once; without them the rest still plays
  probe = ctx.createAnalyser(); probe.fftSize = 2048; probe.smoothingTimeConstant = 0.2; comp.connect(probe); // lets a test read how loud the output is
  const mine = ctx;
  ctx.onstatechange = () => { if (mine !== ctx) return; tell(); if (!document.hidden) wake(); };
}
// Ask a sleeping sound system to start again. Safari puts it to sleep ("suspended", or its own "interrupted")
// when the tab is hidden, the Mac sleeps or the output changes, and does not always wake it by itself.
export function wake() {
  if (!ctx || ctx.state === 'running' || ctx.state === 'closed') return;
  try { const p = ctx.resume(); if (p && p.catch) p.catch(() => {}); } catch { /* it will be tried again on the next press */ }
}
// Called from every key press and click, because only then does a browser let sound start.
export function unlock() {
  const now = performance.now();
  // Still asleep although an earlier press already tried to wake it: it is stuck. Throw it away and build a new one.
  if (ctx && ctx.state !== 'running' && tried && now - tried > 700) { const old = ctx; ctx = null; try { old.onstatechange = null; old.close(); } catch { /* gone already */ } tried = 0; }
  if (!ctx) build();
  if (ctx.state !== 'running') {
    if (!tried) tried = now;
    wake();
    // Safari can also say it is running and stay silent until a sound has been started inside a press: start a silent one.
    try { const s = ctx.createBufferSource(); s.buffer = ctx.createBuffer(1, 1, ctx.sampleRate); s.connect(ctx.destination); s.start(); } catch { /* no matter */ }
  } else tried = 0;
  tell();
}
// 'none' before the first press, then 'running', 'muted', or the sleeping state's name.
export function audioState() { return !ctx ? 'none' : muted ? 'muted' : ctx.state; }
export function onAudio(fn) { heard = fn; }
function tell() { if (heard) heard(audioState()); }
// How loud the output is right now, 0 to 1. Used to check that a sound really plays.
export function level() {
  if (!probe || ctx.state !== 'running') return 0;
  const d = new Float32Array(probe.fftSize); probe.getFloatTimeDomainData(d);
  let m = 0; for (const v of d) m = Math.max(m, Math.abs(v)); return m;
}
// Seconds between asking for a sound and hearing it, as the browser reports it. Small on built-in speakers,
// large on Bluetooth and some TVs.
export function lag() { return ctx ? (ctx.outputLatency || 0) + (ctx.baseLatency || 0) : 0; }
// Hold every sound back by this many seconds (for a screen that shows the picture late).
export function setLate(sec) { late = Math.max(0, sec); }
export function toggleMute() { muted = !muted; if (master) master.gain.value = muted ? 0 : 0.7; tell(); return muted; }

function hall(seconds) {
  const n = Math.floor(ctx.sampleRate * seconds), b = ctx.createBuffer(2, n, ctx.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = b.getChannelData(ch); let lp = 0;
    for (let i = 0; i < n; i++) { // the ring gets duller as it fades, as a real room's does
      const t = i / n; lp += (Math.random() * 2 - 1 - lp) * (0.55 - 0.5 * Math.sqrt(t));
      d[i] = lp * Math.pow(1 - t, 3.2) * Math.min(1, i / 300) * 1.5;
    }
    for (const [ms, v] of [[19, 0.5], [37, -0.4], [61, 0.32], [97, -0.22]]) d[Math.floor((ms + ch * 5) * ctx.sampleRate / 1000)] += v; // first echoes off far walls
  }
  return b;
}
function send(g, rev) { if (rev && hallIn) { const s = ctx.createGain(); s.gain.value = rev; g.connect(s); s.connect(hallIn); } }
function noiseBuffer(seconds = 2) {
  const b = ctx.createBuffer(1, ctx.sampleRate * seconds, ctx.sampleRate);
  const d = b.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  return b;
}
function env(g, t, a, peak, d, lin = false) { // lin: a steady swell, heard from the start, where the default stays quiet until late
  g.gain.cancelScheduledValues(t);
  g.gain.setValueAtTime(0.0001, t);
  if (lin) g.gain.linearRampToValueAtTime(peak, t + a); else g.gain.exponentialRampToValueAtTime(peak, t + a);
  g.gain.exponentialRampToValueAtTime(0.0001, t + a + d);
}
function tone(freq, { type = 'sine', at = 0, a = 0.005, d = 0.2, vol = 0.3, slide = 0, dest, rev = 0 } = {}) {
  if (!ctx) return;
  const t = ctx.currentTime + at + shift + late;
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type; o.frequency.setValueAtTime(freq, t);
  if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(20, freq * slide), t + a + d);
  env(g, t, a, vol, d);
  o.connect(g); g.connect(dest || master); send(g, rev);
  o.start(t); o.stop(t + a + d + 0.05);
  return g;
}
function noise({ at = 0, a = 0.01, d = 0.5, vol = 0.3, type = 'bandpass', freq = 1000, q = 1, sweep = 0, lin = false, rev = 0 } = {}) {
  if (!ctx) return;
  const t = ctx.currentTime + at + shift + late, len = Math.min(5.8, a + d + 0.12);
  const s = ctx.createBufferSource(); s.buffer = hiss;
  const f = ctx.createBiquadFilter(); f.type = type; f.frequency.setValueAtTime(freq, t); f.Q.value = q;
  if (sweep) f.frequency.exponentialRampToValueAtTime(Math.max(40, freq * sweep), t + a + d);
  const g = ctx.createGain(); env(g, t, a, vol, d, lin);
  s.connect(f); f.connect(g); g.connect(master); send(g, rev);
  s.start(t, Math.random() * (5.9 - len), len);
  return g;
}

// ---- Chips and grit landing on the floor.
// One hit can throw fifty chips, so a landing must cost next to nothing. A few short strikes are worked out once,
// by maths, when the sound system is built: a burst of noise for the touch, and a handful of tones that ring and
// die fast for the piece itself. There is a set for each of four sizes, from a flake that ticks to a slab that
// thuds. A landing then plays one of them, faster or slower to suit the chip, through one gain.
let kit = null, rain = null, tokens = 14, tokenT = 0;
const CHIP_VOL = 0.12, GRIT_VOL = 0.08;        // the loudest a single chip gets, and the patter of grit: both far under a knock
const MAX_FRAME = 3, MAX_BURST = 14, MAX_RATE = 32; // voices: this many a frame, and one more for all the rest; this many in a rush, then this many a second
const SIZES = [0.045, 0.16, 0.6, 2.2], STEP = Math.log(3.65); // the chip each set is made for, in the row's own units (the first named domino is 1 tall)
const RING = [ // for each size, its tones: [pitch in Hz, seconds to die to a third, strength], the two lowest first
  [[3400, 0.006, 0.5], [5200, 0.004, 0.7], [7900, 0.003, 0.5], [11000, 0.002, 0.3]],
  [[1500, 0.016, 0.35], [2300, 0.012, 0.7], [3650, 0.009, 0.6], [5400, 0.006, 0.4]],
  [[330, 0.04, 0.4], [640, 0.03, 0.8], [1020, 0.024, 0.6], [1730, 0.016, 0.5], [2900, 0.01, 0.3]],
  [[72, 0.11, 1], [118, 0.09, 0.7], [210, 0.06, 0.55], [390, 0.04, 0.4], [720, 0.022, 0.3], [1300, 0.012, 0.2]],
];
const LONG = [0.04, 0.09, 0.22, 0.5], TOUCH = [0.0007, 0.001, 0.002, 0.004], SPREAD = [0.05, 0.07, 0.1, 0.16]; // seconds: the whole strike, the touch, and how far apart a clatter's pieces land
const got = { n: 0, top: [0, 1, 2].map(() => ({ vol: 0, size: 0, hard: 0, at: 0, pan: 0 })), more: 0, since: 0, e: 0, size: 0, hard: 0, at: 0, pan: 0 }; // the landings of the frame being gathered
const mid = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
// Add a tone that starts at full strength and dies away. No sin() per sample: a point going round a shrinking circle.
function ring(d, from, len, f, tau, a) {
  const sr = ctx.sampleRate, r = Math.exp(-1 / (tau * sr)), w = (2 * Math.PI * f) / sr, cr = r * Math.cos(w), ci = r * Math.sin(w), n = d.length;
  let x = a, y = 0;
  for (let i = 0; i < len; i++) { d[(from + i) % n] += y; const t = x * cr - y * ci; y = x * ci + y * cr; x = t; }
}
function trim(d, fade) { // bring the loudest point to 1, and the very end down to nothing
  let m = 1e-6; for (let i = 0; i < d.length; i++) m = Math.max(m, Math.abs(d[i]));
  for (let i = 0; i < d.length; i++) d[i] *= Math.min(1, (d.length - i) / fade) / m;
  return d;
}
function strike(k, hard) { // one piece of size k landing. hard: it came down fast, so the touch is sharper and the high tones louder
  const sr = ctx.sampleRate, d = new Float32Array(Math.floor(LONG[k] * sr)), nx = Math.floor(TOUCH[k] * (hard ? 1 : 1.6) * sr);
  let lp = 0;
  for (let i = 0; i < nx; i++) { lp += (Math.random() * 2 - 1 - lp) * (hard ? 0.9 : 0.35); const e = 1 - i / nx; d[i] = lp * e * e * (hard ? 0.9 : 0.5); }
  RING[k].forEach(([f, tau, a], m) => ring(d, 0, d.length, f * (0.94 + Math.random() * 0.12), tau, a * (hard || m < 2 ? 1 : 0.35)));
  return trim(d, sr * 0.003);
}
function clatter(k, soft, hard) { // five of them landing almost together, each a little different in pitch
  const sr = ctx.sampleRate, d = new Float32Array(Math.floor((SPREAD[k] * 1.2 + LONG[k] * 1.3) * sr));
  for (let j = 0; j < 5; j++) {
    const src = j % 2 ? soft : hard, at = j ? Math.floor(SPREAD[k] * (j / 4) * (0.75 + Math.random() * 0.45) * sr) : 0, rate = j ? 0.8 + Math.random() * 0.45 : 1, a = j ? 0.75 - 0.1 * j + Math.random() * 0.15 : 1;
    for (let i = 0, n = Math.floor((src.length - 1) / rate); i < n && at + i < d.length; i++) { const p = i * rate, q = Math.floor(p); d[at + i] += a * (src[q] + (src[q + 1] - src[q]) * (p - q)); }
  }
  return trim(d, sr * 0.003);
}
function sand(seconds) { // fine grains ticking down, to play round and round for as long as grit is landing
  const sr = ctx.sampleRate, d = new Float32Array(Math.floor(seconds * sr));
  for (let e = 0; e < 420 * seconds; e++) { const tau = 0.0006 + Math.random() * 0.0016; ring(d, Math.floor(Math.random() * d.length), Math.floor(tau * 6 * sr), 2600 + Math.random() * 6000, tau, 0.15 + Math.random() * Math.random()); }
  return trim(d, 1);
}
function sample(d) { const b = ctx.createBuffer(1, d.length, ctx.sampleRate); b.getChannelData(0).set(d); return b; }
function chipKit() {
  kit = null; rain = null;
  const bus = ctx.createGain(), wet = ctx.createGain(), out = [];
  wet.gain.value = 0.3; bus.connect(master); bus.connect(wet); wet.connect(hallIn); // some of each rings in the hall, as the knocks do
  for (const p of [-0.7, -0.35, 0, 0.35, 0.7]) { // five places across the room, so a chip is heard about where it is seen
    if (!ctx.createStereoPanner) { out.push(bus); continue; }
    const n = ctx.createStereoPanner(); n.pan.value = p; n.connect(bus); out.push(n);
  }
  const one = [], many = [];
  for (let k = 0; k < SIZES.length; k++) { const soft = strike(k, false), hard = strike(k, true); one.push([sample(soft), sample(hard)]); many.push(sample(clatter(k, soft, hard))); }
  kit = { bus, out, one, many, sand: sample(sand(2)) };
}
function land(size, hard, vol, at, pan, many) { // one voice: a player and a gain
  const k = mid(Math.round(Math.log(size / SIZES[0]) / STEP), 0, SIZES.length - 1), s = ctx.createBufferSource(), g = ctx.createGain();
  s.buffer = many ? kit.many[k] : kit.one[k][hard > 0.55 ? 1 : 0];
  s.playbackRate.value = mid(Math.sqrt(SIZES[k] / size), 0.6, 1.6) * (0.9 + 0.25 * hard) * (0.94 + Math.random() * 0.12); // smaller, or faster: higher
  g.gain.value = vol; s.connect(g); g.connect(kit.out[mid(Math.round(pan * 2 + 2), 0, 4)]);
  s.start(ctx.currentTime + at + late);
}
function fold(vol, size, hard, at, pan) { // one more landing for the voice that many share
  const e = vol * vol; if (!got.more) got.since = ctx.currentTime;
  got.more++; got.e += e; got.size += e * Math.log(size); got.hard += e * hard; got.at += e * at; got.pan += e * pan;
}
function forget() { got.n = got.more = 0; got.e = got.size = got.hard = got.at = got.pan = 0; }

export const sfx = {
  // What is playing now, as loudness (dB) in each band of pitch: for tests, which can draw the sound but not hear it.
  spectrum() { if (!probe || !ctx || ctx.state !== 'running') return null; const d = new Float32Array(probe.frequencyBinCount); probe.getFloatFrequencyData(d); return { db: d, hz: ctx.sampleRate / probe.fftSize }; },
  tick() { tone(1100, { type: 'square', d: 0.04, vol: 0.08 }); },
  tock() { tone(800, { type: 'square', d: 0.05, vol: 0.1 }); },
  join() { tone(660, { d: 0.09, vol: 0.12 }); tone(990, { at: 0.07, d: 0.12, vol: 0.12 }); },
  whoosh() { noise({ a: 0.15, d: 0.5, vol: 0.25, freq: 400, sweep: 6, q: 0.7 }); },
  hiss(len = 2.5) { noise({ a: 0.05, d: len, vol: 0.4, type: 'highpass', freq: 2500, q: 0.5, sweep: 0.5 }); noise({ a: 0.02, d: len * 0.6, vol: 0.2, freq: 900, q: 0.6 }); },
  // The low layers shake a room with real speakers; the 84 and 170 layers are what a laptop can play.
  rumble(len = 2) { noise({ a: 0.3, d: len, vol: 0.5, type: 'lowpass', freq: 90, q: 0.7 }); tone(42, { type: 'sine', a: 0.3, d: len, vol: 0.35 }); tone(84, { type: 'triangle', a: 0.4, d: len, vol: 0.12 }); noise({ a: 0.4, d: len, vol: 0.14, freq: 170, q: 0.8 }); },
  powerDown() { tone(900, { type: 'sawtooth', d: 0.9, vol: 0.2, slide: 0.05 }); noise({ d: 0.3, vol: 0.2, freq: 3000, sweep: 0.1 }); },
  boot() { [220, 330, 440, 660, 880].forEach((f, i) => tone(f, { type: 'square', at: i * 0.07, d: 0.08, vol: 0.08 })); },
  // One domino striking the next. Size runs from 0, the first named one, to 1, the giant; below 0 is a little
  // lead-in one. The little ones click like tiles. The named ones land like stone: a crack, a low knock that
  // drops in pitch, the floor taking the weight, and a hall that rings longer the bigger they are.
  clack(size = 0, at = 0) {
    shift = at; try { this.knock(size); } finally { shift = 0; } // `at`: seconds from now
  },
  knock(size) {
    if (size < 0) {
      const u = Math.max(0, 1 + size), f = 2600 - 1300 * u;
      tone(f, { type: 'triangle', d: 0.035 + 0.03 * u, vol: 0.1 + 0.08 * u, rev: 0.15 }); tone(f * 0.5, { d: 0.05 + 0.06 * u, vol: 0.06 + 0.12 * u, slide: 0.7, rev: 0.2 });
      noise({ d: 0.02 + 0.02 * u, vol: 0.1 + 0.06 * u, freq: 4200 - 1500 * u, q: 1.2 });
      return;
    }
    const s = Math.min(1, size), f = 360 / (1 + 3.4 * s);
    noise({ d: 0.05 + 0.06 * s, vol: 0.34 + 0.2 * s, freq: 2200 / (1 + 2.5 * s), q: 0.8, rev: 0.25 + 0.4 * s });                       // the crack of contact
    tone(f, { type: 'triangle', d: 0.35 + 1.0 * s, vol: 0.42 + 0.25 * s, slide: 0.5, rev: 0.35 + 0.5 * s });                            // the knock
    tone(f * 1.5, { type: 'sawtooth', d: 0.12 + 0.2 * s, vol: 0.05 + 0.04 * s, slide: 0.6, rev: 0.3 });                                 // an edge a small speaker can play
    tone(f * 0.5, { d: 0.6 + 1.6 * s, vol: 0.5 + 0.35 * s, slide: 0.45, rev: 0.2 });                                                    // the weight
    noise({ a: 0.01, d: 0.7 + 2.2 * s, vol: 0.14 + 0.3 * s, type: 'lowpass', freq: 420 - 200 * s, q: 0.6, rev: 0.5 + 0.4 * s });        // the floor taking it
    if (s > 0.3) {
      tone(48, { d: 1.2 + 1.6 * s, vol: 0.7 * s, slide: 0.55 });                                                                        // felt more than heard, in a room with real speakers
      noise({ at: 0.09 + 0.08 * s, d: 0.3 + 0.5 * s, vol: 0.1 * s, freq: 300, q: 0.7, rev: 0.9 });                                      // a slap back from far away
    }
  },
  // The slide itself landing on the little ones: soft and flat.
  flop() { tone(130, { d: 0.35, vol: 0.4, slide: 0.5, rev: 0.4 }); noise({ d: 0.28, vol: 0.28, type: 'lowpass', freq: 700, q: 0.5, rev: 0.4 }); noise({ d: 0.05, vol: 0.12, freq: 2600, q: 0.8 }); },
  // Air moving past something that is tipping. It runs all the time, silent, and the caller sets how loud and
  // how high it is from the real motion every frame, so it can never drift from the picture.
  wind() {
    if (!ctx) return null;
    const s = ctx.createBufferSource(); s.buffer = hiss; s.loop = true;
    const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = 0.7; f.frequency.value = 400;
    const g = ctx.createGain(); g.gain.value = 0; s.connect(f); f.connect(g); g.connect(master); s.start();
    const mine = ctx;
    return {
      alive() { return mine === ctx; }, // false once the sound system has been rebuilt: ask for a new one
      set(vol, freq) { const n = ctx.currentTime + late; g.gain.setTargetAtTime(Math.max(0, vol), n, 0.03); f.frequency.setTargetAtTime(Math.max(60, freq), n, 0.05); },
      stop() { const n = ctx.currentTime; g.gain.setTargetAtTime(0, n, 0.03); s.stop(n + 0.4); },
    };
  },
  // A small two-stroke dirt bike. Like wind(), it runs silent and the caller sets it from the bike's real motion
  // every frame: `rev` 0 to 1, `vol` 0 to 1 (how near it is), `pan` -1 to 1, and `shift`, the pitch change from its
  // speed toward or away from us (above 1 coming, below 1 going).
  motor() {
    if (!ctx) return null;
    try {
      const out = ctx.createGain(); out.gain.value = 0;
      const pan = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
      const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1200; lp.Q.value = 0.9;
      const drive = ctx.createWaveShaper(), n = 1024, curve = new Float32Array(n);
      for (let i = 0; i < n; i++) { const x = (i / (n - 1)) * 2 - 1; curve[i] = Math.tanh(3.6 * x) * 0.9; }
      drive.curve = curve;
      const pre = ctx.createGain(); pre.gain.value = 0.6;
      const fire = ctx.createOscillator(); fire.type = 'sawtooth';                 // one bang a turn
      const ring = ctx.createOscillator(); ring.type = 'square';                   // the pipe ringing above it
      const low = ctx.createOscillator(); low.type = 'triangle';                   // the body of it
      const gr = ctx.createGain(); gr.gain.value = 0.4; const gl = ctx.createGain(); gl.gain.value = 0.7;
      fire.connect(pre); ring.connect(gr); gr.connect(pre); low.connect(gl); gl.connect(pre);
      // No engine fires evenly, least of all a two-stroke off the throttle: slow noise pulls the note about.
      const wob = ctx.createBufferSource(); wob.buffer = hiss; wob.loop = true; wob.playbackRate.value = 0.0007;
      const jit = ctx.createGain(); jit.gain.value = 50; wob.connect(jit); for (const o of [fire, ring, low]) jit.connect(o.detune);
      // Each bang is heard by itself: the whole sound swells and drops once a turn. That is the "ring-ding" of it.
      const beat = ctx.createGain(); beat.gain.value = 0.62; const bd = ctx.createGain(); bd.gain.value = 0.38; fire.connect(bd); bd.connect(beat.gain);
      // The pipe: two fixed peaks that every note is pushed through, which give the bark its vowel.
      const p1 = ctx.createBiquadFilter(); p1.type = 'peaking'; p1.frequency.value = 640; p1.Q.value = 2; p1.gain.value = 9;
      const p2 = ctx.createBiquadFilter(); p2.type = 'peaking'; p2.frequency.value = 1800; p2.Q.value = 2.6; p2.gain.value = 8;
      const rasp = ctx.createBufferSource(); rasp.buffer = hiss; rasp.loop = true;  // the crackle of the exhaust, chopped at the firing rate
      const rf = ctx.createBiquadFilter(); rf.type = 'bandpass'; rf.frequency.value = 3000; rf.Q.value = 0.8;
      const chop = ctx.createGain(); chop.gain.value = 0.04; const depth = ctx.createGain(); depth.gain.value = 0.3;
      rasp.connect(rf); rf.connect(chop); fire.connect(depth); depth.connect(chop.gain); chop.connect(lp);
      pre.connect(drive); drive.connect(p1); p1.connect(p2); p2.connect(beat); beat.connect(lp); lp.connect(out);
      if (pan) { out.connect(pan); pan.connect(master); } else out.connect(master);
      send(out, 0.3);
      for (const o of [fire, ring, low]) { o.frequency.value = 60; o.start(); }
      rasp.start(0, Math.random() * 4); wob.start(0, Math.random() * 4);
      const mine = ctx;
      return {
        alive() { return mine === ctx; },
        set({ rev = 0, vol = 0, pan: side = 0, shift: bend = 1 } = {}) {
          const t = ctx.currentTime + late, f = (50 + 125 * rev) * bend; // a single cylinder: about 3,000 to 10,500 turns a minute
          fire.frequency.setTargetAtTime(f, t, 0.03); ring.frequency.setTargetAtTime(f * 2.01, t, 0.03); low.frequency.setTargetAtTime(f * 0.5, t, 0.03);
          lp.frequency.setTargetAtTime((900 + 4600 * rev) * bend, t, 0.04);
          jit.gain.setTargetAtTime(70 - 55 * rev, t, 0.1); depth.gain.setTargetAtTime(0.2 + 0.25 * rev, t, 0.05);
          out.gain.setTargetAtTime(Math.max(0, vol) * (0.3 + 0.34 * rev), t, 0.04);
          if (pan) pan.pan.setTargetAtTime(Math.max(-1, Math.min(1, side)), t, 0.05);
        },
        stop() { const t = ctx.currentTime; out.gain.setTargetAtTime(0, t, 0.05); for (const o of [fire, ring, low, rasp, wob]) o.stop(t + 0.5); },
      };
    } catch { return null; }
  },
  // A wet squeegee slapped flat on the slide: the smack of rubber, the big board taking it, the squelch of the water
  // pressed out, a squeak as the rubber drags, and drops falling off after.
  smack(at = 0) {
    shift = at;
    try {
      noise({ d: 0.05, vol: 0.98, type: 'highpass', freq: 1200, q: 0.6, rev: 0.4 });
      noise({ d: 0.11, vol: 0.72, freq: 800, q: 0.7, rev: 0.45 });
      tone(150, { type: 'triangle', d: 0.22, vol: 0.82, slide: 0.4, rev: 0.45 }); tone(75, { d: 0.3, vol: 0.55, slide: 0.5, rev: 0.3 });
      noise({ at: 0.012, a: 0.012, d: 0.22, vol: 0.75, freq: 2800, q: 2.2, sweep: 0.2, rev: 0.3 });        // the squelch: it falls as the water goes
      noise({ at: 0.03, a: 0.02, d: 0.28, vol: 0.3, type: 'highpass', freq: 4500, q: 0.5, rev: 0.3 });   // the spray off it
      tone(1300, { type: 'sawtooth', at: 0.05, a: 0.03, d: 0.13, vol: 0.09, slide: 1.9 }); tone(1960, { at: 0.05, a: 0.03, d: 0.12, vol: 0.06, slide: 1.8 });
      for (let i = 0; i < 7; i++) tone(900 + 1600 * Math.random(), { at: 0.1 + 0.05 * i + 0.3 * Math.random() * Math.random(), a: 0.004, d: 0.05, vol: 0.05 + 0.05 * Math.random(), slide: 1.8, rev: 0.2 }); // drops
    } finally { shift = 0; }
  },
  // A building being broken up: a grinding roar, silent until the caller turns it up with how fast the building is going.
  grind() {
    if (!ctx) return null;
    try {
      const out = ctx.createGain(); out.gain.value = 0;
      const a = ctx.createBufferSource(); a.buffer = hiss; a.loop = true; const fa = ctx.createBiquadFilter(); fa.type = 'lowpass'; fa.frequency.value = 260; fa.Q.value = 0.7;
      const b = ctx.createBufferSource(); b.buffer = hiss; b.loop = true; b.playbackRate.value = 0.6; const fb = ctx.createBiquadFilter(); fb.type = 'bandpass'; fb.frequency.value = 1300; fb.Q.value = 0.5; const gb = ctx.createGain(); gb.gain.value = 0.3;
      a.connect(fa); fa.connect(out); b.connect(fb); fb.connect(gb); gb.connect(out); out.connect(master); send(out, 0.5);
      a.start(0, Math.random() * 3); b.start(0, Math.random() * 3);
      const mine = ctx;
      return {
        alive() { return mine === ctx; },
        set(vol) { out.gain.setTargetAtTime(Math.max(0, Math.min(1, vol)) * 0.7, ctx.currentTime + late, 0.06); },
        stop() { const t = ctx.currentTime; out.gain.setTargetAtTime(0, t, 0.08); a.stop(t + 0.6); b.stop(t + 0.6); },
      };
    } catch { return null; }
  },
  // One piece of it breaking away. `size` 0 to 1.
  crack(size = 0.5, at = 0) {
    shift = at;
    try {
      const f = 240 / (1 + 2.5 * size);
      noise({ d: 0.04 + 0.05 * size, vol: 0.22 + 0.25 * size, freq: 1800 / (1 + 1.5 * size), q: 0.7, rev: 0.5 });
      tone(f, { type: 'triangle', d: 0.18 + 0.4 * size, vol: 0.2 + 0.25 * size, slide: 0.5, rev: 0.5 });
      noise({ a: 0.01, d: 0.3 + 0.6 * size, vol: 0.08 + 0.14 * size, type: 'lowpass', freq: 500, q: 0.6, rev: 0.6 });
    } finally { shift = 0; }
  },
  // Air moving as one tips over: it swells until the hit. Returns the sounds so a catch can cut them short.
  fall(size = 0, len = 0.3) { return [noise({ a: Math.max(0.05, len * 0.92), d: 0.07, vol: 0.09 + 0.17 * size, freq: 520 / (1 + 1.6 * size), sweep: 2.6, q: 0.7, lin: true })]; },
  // Caught mid-fall: a short creak as it takes the strain.
  grab(size = 0) { const f = 250 / (1 + 2.2 * size); tone(f, { type: 'triangle', a: 0.012, d: 0.14 + 0.16 * size, vol: 0.16 + 0.06 * size, slide: 1.45 }); tone(f * 2.02, { type: 'sawtooth', a: 0.01, d: 0.07 + 0.08 * size, vol: 0.035, slide: 1.3 }); noise({ d: 0.03, vol: 0.07, freq: 2400 / (1 + 2 * size), q: 1 }); },
  // Back on its foot: a soft knock.
  stand(size = 0) {
    if (size < 0) { const u = Math.max(0, 1 + size), f = 2100 - 900 * u; tone(f, { type: 'triangle', d: 0.03 + 0.03 * u, vol: 0.07 + 0.06 * u, rev: 0.15 }); noise({ d: 0.02, vol: 0.05 + 0.04 * u, freq: 3600 - 1200 * u, q: 1.2 }); return; } // a little one: a light tick
    const f = 560 / (1 + 3.2 * size); tone(f, { d: 0.05 + 0.12 * size, vol: 0.13 + 0.12 * size, slide: 0.8 }); tone(f * 0.5, { type: 'triangle', d: 0.07 + 0.16 * size, vol: 0.08 + 0.1 * size, slide: 0.75 }); noise({ d: 0.02 + 0.03 * size, vol: 0.05 + 0.04 * size, freq: 2600 / (1 + 3 * size), q: 0.9 }); 
  },
  // The camera swinging round in front of the giant.
  swing(len = 1.7) { return [noise({ a: len * 0.55, d: len * 0.5, vol: 0.22, freq: 260, sweep: 4.5, q: 0.6 })]; },
  // The giant coming down on us: a creak as it goes, then a rush that swells for `len` seconds.
  loom(at = 0, len = 2.4) {
    return [tone(70, { type: 'sawtooth', at, a: 0.5, d: 0.9, vol: 0.05, slide: 0.6 }), tone(96, { type: 'triangle', at, a: len * 0.95, d: 0.1, vol: 0.2, slide: 2.1 }),
      noise({ at, a: len * 0.96, d: 0.1, vol: 0.5, freq: 130, sweep: 9, q: 0.55, lin: true }), noise({ at: at + len * 0.5, a: len * 0.47, d: 0.08, vol: 0.2, type: 'highpass', freq: 1800, q: 0.5 })];
  },
  // Fade sounds out early (a list from fall, swing or loom).
  hush(list, t = 0.03) { if (!ctx || !list) return; for (const g of list) if (g) { const n = ctx.currentTime; if (g.gain.cancelAndHoldAtTime) g.gain.cancelAndHoldAtTime(n); else g.gain.cancelScheduledValues(n); g.gain.setTargetAtTime(0.0001, n, t); } },
  // The giant landing on us. Everything at once, then it rolls away for seconds.
  boom(at = 0) { shift = at; try { this.blast(); } finally { shift = 0; } },
  blast() {
    noise({ d: 0.14, vol: 0.9, type: 'highpass', freq: 900, q: 0.5, rev: 0.6 });                                                        // the crack
    tone(72, { d: 4.5, vol: 1, slide: 0.3 }); tone(140, { type: 'triangle', d: 3.2, vol: 0.75, slide: 0.28, rev: 0.7 }); tone(96, { type: 'sawtooth', d: 1.8, vol: 0.16, slide: 0.3, rev: 0.5 });
    noise({ d: 3.6, vol: 0.8, type: 'lowpass', freq: 2600, sweep: 0.04, q: 0.5, rev: 0.9 });                                            // the blast, closing down as it rolls off
    noise({ a: 0.02, d: 0.9, vol: 0.4, freq: 1200, q: 0.6, sweep: 0.3, rev: 0.5 });
    for (const [at, v] of [[0.3, 0.6], [0.66, 0.4], [1.1, 0.25]]) { tone(84, { at, d: 1.4, vol: v, slide: 0.4, rev: 0.6 }); noise({ at, d: 0.5, vol: v * 0.5, type: 'lowpass', freq: 500, q: 0.6, rev: 0.8 }); } // aftershocks
    for (let i = 0; i < 16; i++) { const at = 0.12 + Math.random() * 2.2, f = 300 + Math.random() * 1100, v = 0.1 * (1 - at / 3); tone(f, { type: 'triangle', at, d: 0.07, vol: v, rev: 0.5 }); noise({ at, d: 0.05, vol: v, freq: f * 2.5, q: 1, rev: 0.4 }); } // pieces landing
    for (let i = 0; i < 12; i++) tone(2400 + Math.random() * 3600, { at: Math.random() * 1.3, d: 0.05 + Math.random() * 0.12, vol: 0.02 + Math.random() * 0.03, slide: 0.7, rev: 0.6 }); // grit hissing past
    noise({ at: 0.1, a: 0.3, d: 3.2, vol: 0.16, type: 'highpass', freq: 3200, q: 0.4, sweep: 0.4, rev: 0.4 });                         // dust settling
  },
  // A chip landing on the floor. `size`: how big it is, in the row's own units. `drop`: how hard it comes down, as
  // the height of the fall in chip-sizes; a skip is a small drop, so it is quieter and duller. `at`: seconds from
  // now. `pan`: where it is across the screen, -1 to 1. Call once for each landing in a frame, then chips() to play them.
  chip(size, drop, at = 0, pan = 0) {
    if (!kit || !ctx || ctx.state !== 'running' || !(size > 0) || !(drop > 0.1)) return;
    const hard = mid(Math.log(drop / 0.2) / Math.log(300)), big = mid(Math.log(size / 0.03) / Math.log(150));
    const vol = CHIP_VOL * (0.33 + 0.67 * big) * (0.25 + 0.75 * hard * hard);
    at = at > 0 ? at : 0; pan = mid(pan || 0, -1, 1);
    let v = got.top[got.n];
    if (got.n < MAX_FRAME) got.n++;
    else { // no voice of its own for every one: the quietest joins the rest
      v = got.top[0]; for (let i = 1; i < MAX_FRAME; i++) if (got.top[i].vol < v.vol) v = got.top[i];
      if (vol <= v.vol) { fold(vol, size, hard, at, pan); return; }
      fold(v.vol, v.size, v.hard, v.at, v.pan);
    }
    v.vol = vol; v.size = size; v.hard = hard; v.at = at; v.pan = pan;
  },
  // Play the landings gathered this frame. The loudest few each get a voice; the rest share one, louder and longer.
  // Voices are rationed, so that a floor full of chips cannot swamp the knock or the machine.
  chips() {
    if (!got.n && !got.more) return;
    try {
      if (!kit || !ctx || ctx.state !== 'running') { forget(); return; }
      const now = ctx.currentTime; tokens = Math.min(MAX_BURST, tokens + Math.max(0, now - tokenT) * MAX_RATE); tokenT = now;
      for (let i = 0; i < got.n; i++) { const v = got.top[i]; if (tokens >= 1) { tokens--; land(v.size, v.hard, v.vol, v.at, v.pan, false); } else fold(v.vol, v.size, v.hard, v.at, v.pan); }
      got.n = 0;
      if (!got.more) return;
      if (tokens >= 1) { tokens--; const e = got.e; land(Math.exp(got.size / e), got.hard / e, Math.min(CHIP_VOL * 1.25, Math.sqrt(e)), got.at / e, got.pan / e, got.more > 1); }
      else if (now - got.since < 0.07) { got.at = 0; return; } // none to spare: these wait for the next voice, a frame or two on
      forget();
    } catch { forget(); }
  },
  // Grit raining onto the floor. Call every frame with how many grains a second are landing now, and how coarse they
  // are. A round of ticking grains is turned up and down to match, so the patter is as loud and as long as the fall of grit.
  patter(rate, size = 0, end = false) {
    try {
      if (rain && (rain.mine !== ctx || ctx.state !== 'running')) { try { rain.s.stop(); } catch { /* gone already */ } rain = null; }
      if (!kit || !ctx || ctx.state !== 'running') return;
      if (!rain) {
        if (!(rate > 0) || end) return;
        const s = ctx.createBufferSource(), g = ctx.createGain(); s.buffer = kit.sand; s.loop = true; g.gain.value = 0;
        s.connect(g); g.connect(kit.bus); s.start(0, Math.random() * 1.9); rain = { s, g, mine: ctx, vol: 0 };
      }
      const n = ctx.currentTime + late, vol = rate > 0 ? Math.min(GRIT_VOL, GRIT_VOL * 0.16 * Math.sqrt(rate)) : 0;
      rain.g.gain.setTargetAtTime(vol, n, vol > rain.vol ? 0.012 : 0.07); rain.vol = vol; // quick to rise with a grain, slow to fall away
      if (size > 0) rain.s.playbackRate.setTargetAtTime(mid(Math.pow(0.02 / size, 0.3), 0.5, 1.4), n, 0.05); // coarse grit ticks lower
      if (end) { rain.s.stop(n + 0.6); rain = null; }
    } catch { rain = null; }
  },
  // The floor has been cleared: nothing more will land. Cuts off whatever chip or grit sound was still on its way out.
  still() {
    forget();
    try {
      if (rain) this.patter(0, 0, true);
      if (!kit || !ctx) return;
      const n = ctx.currentTime, g = kit.bus.gain; g.cancelScheduledValues(n); g.setTargetAtTime(0, n, 0.01); g.setTargetAtTime(1, n + 0.25, 0.02);
    } catch { /* no matter */ }
  },
  thunk(at = 0) { tone(70, { at, d: 0.25, vol: 0.5, slide: 0.5 }); noise({ at, d: 0.08, vol: 0.3, freq: 2500, q: 0.8 }); },
  hit() { tone(55, { d: 1.2, vol: 0.6, slide: 0.5 }); noise({ d: 0.9, vol: 0.35, freq: 200, sweep: 8, q: 0.4 }); [262, 330, 392, 523].forEach(f => tone(f, { type: 'sawtooth', d: 1.4, vol: 0.07 })); },
  buzz() { tone(180, { type: 'sawtooth', d: 0.28, vol: 0.25 }); tone(184, { type: 'square', d: 0.28, vol: 0.12 }); },
  lock() { tone(520, { type: 'square', d: 0.06, vol: 0.12 }); tone(780, { type: 'square', at: 0.06, d: 0.1, vol: 0.12 }); },
  timesUp() { [660, 660, 440].forEach((f, i) => tone(f, { type: 'square', at: i * 0.16, d: 0.14, vol: 0.14 })); },
  correct() { [523, 659, 784, 1047].forEach((f, i) => tone(f, { type: 'triangle', at: i * 0.09, d: 0.35, vol: 0.2 })); tone(1568, { at: 0.36, d: 0.6, vol: 0.1 }); },
  wrong() { tone(311, { type: 'sawtooth', d: 0.35, vol: 0.18 }); tone(233, { type: 'sawtooth', at: 0.22, d: 0.6, vol: 0.2, slide: 0.7 }); },
  robotWin() { [196, 233, 196, 147].forEach((f, i) => tone(f, { type: 'square', at: i * 0.13, d: 0.16, vol: 0.14 })); tone(98, { type: 'sawtooth', at: 0.5, d: 0.7, vol: 0.2 }); },
  glitch() { for (let i = 0; i < 8; i++) tone(200 + Math.random() * 2400, { type: 'square', at: i * 0.045, d: 0.04, vol: 0.09 }); },
  cheer(len = 3, vol = 0.3) {
    noise({ a: 0.4, d: len, vol, freq: 1400, q: 0.5 }); noise({ a: 0.6, d: len * 0.8, vol: vol * 0.6, freq: 2800, q: 0.8 });
    for (let i = 0; i < 6; i++) tone(700 + Math.random() * 900, { at: Math.random() * len * 0.5, a: 0.05, d: 0.35, vol: 0.03, slide: 1.4 });
  },
  groan(len = 1.8) { noise({ a: 0.25, d: len, vol: 0.22, freq: 520, q: 1.2, sweep: 0.55 }); tone(190, { type: 'sawtooth', a: 0.2, d: len, vol: 0.05, slide: 0.7 }); },
  fanfare() { [392, 523, 659, 784, 659, 784, 1047].forEach((f, i) => tone(f, { type: 'sawtooth', at: i * 0.14, d: 0.3, vol: 0.12 })); tone(131, { at: 0.98, d: 1.6, vol: 0.3 }); },
  // a quiet pulse under the countdown; stop() ends it
  bedStart(bpm = 112) {
    if (!ctx || bed) return;
    const step = 60 / bpm / 2; let n = 0;
    const notes = [110, 110, 165, 110, 131, 110, 165, 147];
    bed = setInterval(() => { tone(notes[n % 8], { type: 'triangle', d: 0.16, vol: 0.09 }); if (n % 2 === 0) noise({ d: 0.03, vol: 0.03, type: 'highpass', freq: 7000 }); n++; }, step * 1000);
  },
  bedStop() { clearInterval(bed); bed = null; },
};
