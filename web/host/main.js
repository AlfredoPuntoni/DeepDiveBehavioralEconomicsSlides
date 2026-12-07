// The presenter's screen: plain slides first, then the game show, then slides again.
import { Show, quadTransform } from './show.js';
import { sfx, unlock, toggleMute, level, lag, setLate, wake, audioState, onAudio } from './sfx.js';
import { Deck } from './deck.js';
import { Dominoes, snapshot } from './dominoes.js';
import { HostArena } from './arena.js';

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
const key = params.get('key') || '';
const slideEl = $('slide'), inner = slideEl.querySelector('.inner'), dark = $('dark'), canvas = $('stage'), hud = $('hud');
const show = new Show(canvas);
const deck = new Deck(inner);
// A slide marked ::dominoes is drawn as a 3D row of dominoes over the plain slide.
const dom = new Dominoes($('dominoes'), { drive: params.has('drive'), sfx });
let domSlide = null, domSpent = null, lastIndex = -2, snap = null;
// Sound and picture reach the room by different roads. The row sends each knock early by the sound's own delay,
// which the browser reports. The [ and ] keys trim that by ear, 20 ms a press, and the trim is remembered.
dom.lagOf = lag;
let trimTimer = null;
function setTrim(sec, say = true) {
  dom.trim = Math.max(-0.3, Math.min(0.3, Math.round(sec * 50) / 50)); setLate(-dom.early());
  try { localStorage.setItem('stai.soundTrim', String(dom.trim)); } catch { /* private window */ }
  if (!say) return;
  let el = $('trimnote'); if (!el) { el = document.createElement('div'); el.id = 'trimnote'; el.style.cssText = 'position:fixed;left:50%;bottom:4vh;transform:translateX(-50%);z-index:50;padding:.5em 1em;border-radius:.6em;background:rgba(12,12,14,.88);color:#fff;font:600 16px system-ui,sans-serif;pointer-events:none;transition:opacity .3s'; document.body.append(el); }
  const ms = Math.round(dom.trim * 1000); el.textContent = ms === 0 ? 'Sound timing: as measured' : `Sound ${Math.abs(ms)} ms ${ms > 0 ? 'earlier' : 'later'}`; el.style.opacity = 1;
  clearTimeout(trimTimer); trimTimer = setTimeout(() => { el.style.opacity = 0; }, 1400);
}
try { setTrim(parseFloat(localStorage.getItem('stai.soundTrim')) || 0, false); } catch { /* private window */ }
const ratio = () => Math.min(devicePixelRatio || 1, 1.5);
deck.onChange = (s, step) => {
  const forward = deck.index === lastIndex + 1, backward = deck.index === lastIndex - 1; lastIndex = deck.index;
  if (s.dominoes && s !== domSpent) {
    const arrive = (ok) => {
      if (!ok || deck.slide !== s) return;
      if (dom.visible) { if (dom.lead) dom.enter(null); else dom.setStep(deck.step); return; } // (a click on the way out turns it round)
      if (forward && deck.step === 0) dom.enter(snap);            // the slide we came from tips over onto the row
      else if (backward && deck.step === s.steps) dom.rise();     // back from the slide after: the crash runs backward
      else { dom.show(); dom.setStep(deck.step, true); }
      snap = null;
    };
    if (domSlide === s && dom.ready) arrive(true); else { domSlide = s; dom.load(s.dominoes, s.title, s.setting).then(arrive); }
  } else {
    if (!s.dominoes) domSpent = null;
    const nx = deck.slides[deck.index + 1], near = nx && nx.dominoes && nx === domSlide && dom.ready;
    if (near && backward && dom.visible) { dom.leave(snapshot(slideEl, ratio())); return; } // back out the way we came in, onto this slide
    if (near && dom.lead) return;                                                            // already on its way out
    dom.hide();
    if (nx && nx.dominoes && nx !== domSpent) { if (!near) { domSlide = nx; dom.load(nx.dominoes, nx.title, nx.setting); } } else domSlide = null; // build the row one slide early
  }
};
function crashDominoes() {
  if (!dom.ready) { if (deck.index < deck.count - 1) deck.go(deck.index + 1); return; }
  mode = 'crashing'; // the giant falls on the camera; the next slide is waiting under the dust
  dom.finale({
    onImpact: () => { domSpent = deck.slide; if (deck.index < deck.count - 1) deck.go(deck.index + 1); else deck.render(); },
    onDone: () => { mode = 'deck'; },
  });
}
if (params.has('drive')) { // for testing in a throttled background tab: frames from a timer, not from the display
  show.start = function () { if (this.running) return; this.running = true; this.clock.getDelta(); this._iv = setInterval(() => this.frame(), 16); };
  show.stop = function () { this.running = false; clearInterval(this._iv); };
}
const LETTERS = ['A', 'B', 'C', 'D'];
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

let mode = 'deck'; // deck | crashing | entering | show | leaving
let state = null, skew = 0, ws = null, ready = false, resumed = false;
let rumbling = 0, cyRamp = false;
const now = () => Date.now() + skew;
const send = (m) => { if (ws && ws.readyState === 1) ws.send(JSON.stringify(m)); };

// ------------------------------------------------------------ small helpers
class Timeline {
  constructor() { this.items = []; this.t = 0; this.active = false; this.skipping = false; }
  run(items) { this.items = items.slice().sort((a, b) => a[0] - b[0]); this.t = 0; this.active = true; }
  tick(dt) { if (!this.active) return; this.t += dt; while (this.items.length && this.items[0][0] <= this.t) this.items.shift()[1](); if (!this.items.length) this.active = false; }
  skip() { this.skipping = true; while (this.items.length) this.items.shift()[1](); this.skipping = false; this.active = false; }
}
const tl = new Timeline();
const D = (d) => (tl.skipping ? 0 : d);            // camera moves snap when the presenter skips ahead
const snd = (fn) => { if (!tl.skipping) fn(); };   // and sounds stay quiet
let pending = [];
const after = (s, fn) => pending.push(setTimeout(fn, s * 1000));
const clearPending = () => { pending.forEach(clearTimeout); pending = []; };
const on = (id, yes) => $(id).classList.toggle('off', !yes);
const note = (text) => { $('hostnote').textContent = text; };
const say = (s) => (s.hostLine ? `  ·  Say: "${s.hostLine}"` : '');

// The slide is 1920 wide and as tall as the window's shape needs, so it always fills the whole window.
let slideH = 1080;
function fitDeck() {
  const W = innerWidth, H = innerHeight;
  slideH = Math.round((1920 * H) / W);
  slideEl.style.height = slideH + 'px';
  slideEl.style.transform = `scale(${W / 1920})`;
}
function flashWhite(strength = 0.7) {
  const f = $('flash'); f.style.transition = 'none'; f.style.opacity = strength;
  requestAnimationFrame(() => requestAnimationFrame(() => { f.style.transition = 'opacity .7s'; f.style.opacity = 0; }));
}
let bannerTimer = null;
function banner(big, sub = '', color = '#fff', ms = 3600, top = '24%') {
  const b = $('banner'); clearTimeout(bannerTimer);
  b.style.top = top; b.style.setProperty('--glow', color);
  b.querySelector('.big').textContent = big; b.querySelector('.sub').textContent = sub;
  on('banner', true);
  if (ms) bannerTimer = setTimeout(() => on('banner', false), ms);
}
function card(big, sub, color) {
  const c = $('namecard'); c.style.setProperty('--glow', color);
  c.querySelector('.big').textContent = big; c.querySelector('.sub').textContent = sub;
  on('namecard', false); requestAnimationFrame(() => requestAnimationFrame(() => on('namecard', true)));
}
function hideHud() {
  for (const id of ['scorebar', 'lobby', 'names', 'qband', 'tiles', 'aichip', 'banner', 'namecard', 'final']) on(id, false);
  note('');
}

// ------------------------------------------------------------ slides to show and back
function enterShow(instant = false) {
  if (mode !== 'deck' || !ready) return;
  mode = 'entering';
  document.body.classList.add('show');
  canvas.style.transition = 'none'; canvas.style.display = 'block'; canvas.style.opacity = 1;
  show.resize(); show.start();
  send({ type: 'stage', stage: 'show' });
  if (!instant && state && state.phase !== 'lobby') send({ type: 'reset' });
  show.lights('off'); show.level.cy = 0; show.sweep = 0; show.steamOn = 0; show.steamOut = 0; $('nextbtn').style.visibility = $('backbtn').style.visibility = 'hidden';
  show.setBig('off'); show.setPortal(true); show.setShift(0, 0);
  show.crowd.mood(0.05);
  lastScore = { humans: 0, ai: 0 }; show.paintPodiums(lastScore, (state && state.teams) || { humans: 'Team Human', ai: 'M.O.L.A.R.' });
  hud.style.display = 'block'; hideHud();
  dark.style.transition = 'opacity .18s';
  deck.dismissPopup();
  const A = show.actors, deckEl = $('deck');
  // Until the slide lets go it stays pinned to the window: a plain white page, with only steam drawn over it.
  pinned = true; fitDeck(); show.shot(show.fitScreen(0.994));
  tl.run([
    [0, () => { snd(() => sfx.rumble(6)); inner.classList.add('rumble'); }],
    [0.9, () => { show.steamOn = 0.7; snd(() => sfx.hiss(5)); }],
    [2.0, () => { show.steamOn = 1.2; }],
    [2.7, () => { // the slide lets go and falls back: it was the studio's big screen all along
      pinned = false; show.steamOut = 0.55; show.steamOn = 2.2; show.shake = 0.5; rumbling = 0.12; cyRamp = true; show.level.tGlow = 0.1;
      show.shot({ p: [0, 3.3, 14.6], t: [0, 2.9, -1], fov: 33 }, D(3.4), null, 'fall');
      snd(() => { sfx.thunk(); sfx.whoosh(); });
    }],
    [3.3, () => { show.steamOn = 1; }],
    [4.2, () => { show.steamOn = 0.5; }],
    [5.6, () => { deckEl.classList.add('glitch'); snd(() => sfx.glitch()); }],
    [6.3, () => { snd(() => sfx.powerDown()); dark.style.opacity = 1; deckEl.classList.remove('glitch'); inner.classList.remove('rumble'); rumbling = 0; show.steamOn = 0.2; }],
    [6.7, () => { show.setPortal(false); deckEl.style.visibility = 'hidden'; show.steamOn = 0; show.setBig('boot', { count: (state && state.playerCount) || 'MANY' }); snd(() => sfx.boot()); }],
    [9.5, () => { show.level.tGlow = 1; show.setBig('logo'); snd(() => sfx.thunk()); }],
    [10.0, () => {
      show.lights('on'); cyRamp = false; show.level.cy = 1;
      if (!tl.skipping) { flashWhite(0.55); sfx.thunk(); sfx.hit(); sfx.cheer(5, 0.3); show.jets(1.8); show.crowd.burst('cheer', 5); for (const a of Object.values(A)) a.play('Wave', 0.4); }
      show.shot('wide', D(1.4));
    }],
    [12.5, () => { mode = 'show'; phaseKey = ''; $('nextbtn').style.visibility = $('backbtn').style.visibility = ''; render(); }],
  ]);
  if (instant) tl.skip();
}

function exitShow(toLaunch = false) {
  if (mode !== 'show') return;
  mode = 'leaving'; clearPending(); clearTimeout(bannerTimer); hideHud(); sfx.bedStop();
  const next = deck.showIndex >= 0 ? deck.showIndex + 1 : deck.index + 1;
  if (toLaunch && deck.showIndex >= 0) deck.go(deck.showIndex, deck.slides[deck.showIndex].steps); // back: land on the launch slide, ready to go again
  else deck.go(next < deck.count ? next : deck.index);
  dark.style.transition = 'none'; dark.style.opacity = 1; $('deck').style.visibility = 'visible';
  show.sweep = 0; show.setShift(0, 0);
  tl.run([
    [0, () => { show.lights('dim'); show.crowd.mood(0.1); snd(() => sfx.whoosh()); show.setBig('off'); show.shot(show.fitScreen(), D(3.0)); }],
    [1.5, () => { show.setPortal(true); dark.style.transition = 'opacity 1.2s'; dark.style.opacity = 0; show.steamOut = 0; show.steamOn = 0.5; snd(() => sfx.hiss(1.4)); }],
    [2.4, () => { show.steamOn = 0; }],
    [3.3, () => {
      show.stop(); show.setPortal(false); canvas.style.display = 'none'; hud.style.display = 'none';
      document.body.classList.remove('show'); fitDeck(); mode = 'deck';
      send({ type: 'stage', stage: 'done' }); send({ type: 'reset' });
    }],
  ]);
}

show.onFrame = (dt) => {
  tl.tick(dt);
  if (rumbling) show.shake = Math.max(show.shake, rumbling);
  if (cyRamp) show.level.cy = Math.min(1, show.level.cy + dt * 0.35);
  if (mode === 'show') liveQuestion();
};
let pinned = false;
show.afterFrame = () => { if (show.portal && !pinned) slideEl.style.transform = quadTransform(1920, slideH, show.screenCorners()); };

// ------------------------------------------------------------ the game overlay
let phaseKey = '', opened = false, lastTick = 99, lastScore = { humans: 0, ai: 0 }, lastQr = '', shownNames = new Set();

const TAGS = {
  humans: { dominant: 'On fire', ahead: 'In front', even: '', behind: 'Trailing', desperate: 'Needs a miracle' },
  ai: { dominant: 'Running hot', ahead: 'In front', even: '', behind: 'Recalculating', desperate: 'Overheating' },
};
function setIdles(s) {
  const m = s.momentum, A = show.actors;
  const idle = (mood) => (mood === 'dominant' || mood === 'ahead' ? 'IdleAhead' : mood === 'behind' || mood === 'desperate' ? 'IdleBehind' : 'Idle');
  A.cyborg.setIdle(idle(m.ai)); A.teacherA.setIdle(idle(m.humans)); A.teacherB.setIdle(idle(m.humans));
  show.crowd.mood(clamp(0.16 + 0.07 * m.lead, 0.06, 0.4), m.lead <= -2 ? 0.22 : 0, 0);
}
function paintScore(s) {
  $('nameH').textContent = s.teams.humans; $('nameR').textContent = s.teams.ai;
  $('numH').textContent = s.score.humans; $('numR').textContent = s.score.ai;
  $('tagH').textContent = TAGS.humans[s.momentum.humans] || ''; $('tagR').textContent = TAGS.ai[s.momentum.ai] || '';
  for (const [k, el] of [['humans', $('numH')], ['ai', $('numR')]]) {
    if (s.score[k] > lastScore[k]) { const t = el.parentElement; t.classList.remove('bump'); void t.offsetWidth; t.classList.add('bump'); }
  }
  if (s.score.humans !== lastScore.humans || s.score.ai !== lastScore.ai) show.paintPodiums(s.score, s.teams);
  lastScore = { ...s.score };
  const pips = $('pips'); pips.textContent = '';
  for (let i = 0; i < s.qTotal; i++) {
    const p = document.createElement('i');
    if (s.history[i]) p.className = s.history[i];
    else if (i === s.qIndex && s.phase !== 'final') p.className = 'now';
    pips.append(p);
  }
}
function paintLobby(s) {
  if (s.qrSvg !== lastQr) { lastQr = s.qrSvg; $('qr').innerHTML = s.qrSvg || ''; } // the server draws this picture
  $('joinurl').textContent = (s.joinUrl || '').replace(/^https?:\/\//, '');
  $('linknote').textContent = s.linkNote || '';
  $('count').firstElementChild.textContent = s.playerCount;
  const box = $('names'), live = new Set((s.players || []).map((p) => p.pid));
  for (const p of s.players || []) {
    if (shownNames.has(p.pid)) continue;
    shownNames.add(p.pid);
    const chip = document.createElement('span'); chip.textContent = p.name; chip.dataset.pid = p.pid; box.append(chip);
  }
  for (const chip of [...box.children]) if (!live.has(chip.dataset.pid)) { shownNames.delete(chip.dataset.pid); chip.remove(); }
}
function buildTiles(s) {
  const box = $('tiles'); box.textContent = '';
  box.style.gridTemplateColumns = `repeat(${s.question.choices.length}, 1fr)`;
  s.question.choices.forEach((text, i) => {
    const t = document.createElement('div'); t.className = 'tile c' + i;
    const fill = document.createElement('div'); fill.className = 'fill';
    const b = document.createElement('b'); b.textContent = LETTERS[i];
    const span = document.createElement('span'); span.textContent = text;
    t.append(fill, b, span); box.append(t);
  });
}
function paintTiles(s) {
  const tiles = [...$('tiles').children];
  if (tiles.length !== s.question.choices.length) { buildTiles(s); return paintTiles(s); }
  const total = Math.max((s.distribution || []).reduce((a, b) => a + b, 0), s.result ? s.result.voters : s.playerCount); // share of the room, not of the answers
  tiles.forEach((t, i) => {
    t.classList.toggle('manual', s.manualChoice === i && s.phase !== 'reveal');
    if (s.distribution) {
      const pct = total ? Math.round((100 * s.distribution[i]) / total) : 0;
      t.querySelector('.fill').style.height = total ? pct + '%' : '0';
      if (total && !t.querySelector('.pct')) { const p = document.createElement('div'); p.className = 'pct display'; p.textContent = pct + '%'; t.append(p); }
      if (s.aiChoice === i && !t.querySelector('.aipick')) { const a = document.createElement('div'); a.className = 'aipick display'; a.textContent = s.teams.ai; t.append(a); t.classList.add('pick'); }
    }
    if (s.phase === 'reveal') { t.classList.toggle('right', i === s.answer); t.classList.toggle('dim', i !== s.answer); }
  });
}
function chip(head, small = '') {
  const c = $('aichip'); c.textContent = head;
  if (small) { const sm = document.createElement('small'); sm.textContent = small; c.append(sm); }
  on('aichip', true);
}
function setTimer(left, total) {
  const t = $('timer'), frac = clamp(left / total, 0, 1);
  t.querySelector('.fg').style.strokeDashoffset = 276.5 * (1 - frac);
  t.querySelector('span').textContent = Math.ceil(left);
  t.classList.toggle('hot', left <= 5);
}

// runs every frame while a question is open
function liveQuestion() {
  const s = state; if (!s || s.phase !== 'question' || !s.question) return;
  const q = s.question, t = now();
  if (t < q.opensAt) { setTimer(q.seconds, q.seconds); return; }
  if (!opened) {
    opened = true; on('tiles', true); sfx.whoosh(); sfx.bedStart();
    show.setBig('timer', { endsAt: q.endsAt, seconds: q.seconds, now, kicker: `ROUND ${s.qIndex + 1} OF ${s.qTotal}` });
  }
  const left = Math.max(0, (q.endsAt - t) / 1000);
  setTimer(left, q.seconds);
  const whole = Math.ceil(left);
  if (whole !== lastTick && whole <= 5 && whole > 0) { if (whole <= 3) sfx.tock(); else sfx.tick(); }
  lastTick = whole;
}

function aiBuzz(quiet = false) {
  const s = state; if (mode !== 'show' || !s || s.phase !== 'question') return;
  chip(`${s.teams.ai} has locked in`);
  if (quiet) return;
  show.actors.cyborg.play('Buzz'); sfx.buzz(); show.flash('ai', 0.8);
}

function render() {
  const s = state; if (!s || mode !== 'show') return;
  const k = s.phase + ':' + s.qIndex;
  paintScore(s); paintLobby(s);
  if (k !== phaseKey) { phaseKey = k; enterPhase(s); }
  if (s.phase === 'question') {
    $('answered').textContent = s.playerCount ? `${s.answered} of ${s.playerCount} answered` : 'No phones in. Press A to D for the class answer.';
    paintTiles(s);
  }
  if (s.phase === 'locked') paintTiles(s);
}

function enterPhase(s) {
  clearPending();
  const ph = s.phase, A = show.actors, T = [A.teacherA, A.teacherB];
  const n = s.qIndex + 1, last = n >= s.qTotal, pass = Math.round((s.passMark ?? 0.5) * 100);
  on('lobby', ph === 'lobby'); on('names', ph === 'lobby'); on('scorebar', ph !== 'lobby');
  on('qband', ph === 'question' || ph === 'locked' || ph === 'reveal');
  on('tiles', ph === 'locked' || ph === 'reveal');
  on('aichip', false); on('namecard', false); on('final', false);
  if (ph !== 'reveal' && ph !== 'final') on('banner', false);
  if (ph !== 'question') sfx.bedStop();
  show.sweep = 0; show.lights('on');

  if (ph === 'lobby') {
    show.shot('lobby', 1.6); show.setShift(0.17, 0); show.setBig('logo');
    setIdles(s); show.crowd.mood(0.2);
    note('Next: start the show');
  }

  else if (ph === 'intro') {
    show.setShift(0, 0); show.setBig('logo'); sfx.whoosh();
    show.shot('cyborgLow', 1.4); A.cyborg.play('Win', 0.5); show.flash('ai', 0.7);
    card(s.teams.ai, s.lines.aiIntro, 'var(--ai)'); after(0.6, () => sfx.robotWin());
    after(4.4, () => {
      const names = s.teachers.length ? s.teachers.join(' and ') : 'Your faculty';
      show.shot('teachers', 1.4); T.forEach((t, i) => t.play('Wave', 0.4 + i * 0.15)); show.flash('humans', 0.7);
      card(s.teams.humans, s.lines.humansIntro || `${names}${s.playerCount ? `, plus ${s.playerCount} of you` : ', plus all of you'}`, 'var(--human)');
      show.crowd.burst('cheer', 3); sfx.cheer(2.5, 0.22);
    });
    after(8.8, () => {
      on('namecard', false); show.shot('duel', 1.6);
      banner(`${s.qTotal} questions`, `Get ${pass}% of the room right and the round is yours. Miss, and the machine can take it.`, '#fff', 4200, '40%');
    });
    after(13.4, () => show.shot('game', 2));
    note('Next: question 1');
  }

  else if (ph === 'question') {
    opened = false; lastTick = 99;
    show.setShift(0, 0); show.shot('game', 1.2); sfx.whoosh();
    $('qcat').textContent = `Round ${n} of ${s.qTotal}${s.question.category ? '  ·  ' + s.question.category : ''}`;
    $('qtext').textContent = s.question.text; $('qtext').classList.remove('small'); $('qcite').textContent = '';
    $('timer').style.display = ''; $('answered').style.display = '';
    buildTiles(s);
    A.cyborg.loop('Think'); T.forEach((t) => t.loop('Think'));
    show.crowd.mood(0.1, 0, 1);
    show.setBig('title', { kicker: `ROUND ${n} OF ${s.qTotal}`, text: 'GET READY', size: 170, color: '#2ee6ff' });
    if (s.aiBuzzed) aiBuzz(true);
    note('Next: stop the clock early' + say(s));
  }

  else if (ph === 'locked') {
    sfx.timesUp(); $('timer').style.display = 'none'; $('answered').style.display = 'none';
    if (!$('qtext').textContent) { $('qcat').textContent = `Round ${n} of ${s.qTotal}`; $('qtext').textContent = s.question.text; }
    paintTiles(s);
    chip(`${s.teams.ai} picked ${LETTERS[s.aiChoice]}`, s.aiQuip ? `"${s.aiQuip}"` : '');
    banner("Time's up", s.playerCount ? `${s.answered} answers in` : '', 'var(--hot)', 1500, '58%');
    show.shot('duel', 1.5); show.crowd.mood(0.12, 0, 1);
    show.setBig('title', { kicker: `ROUND ${n}`, text: 'LOCKED IN', size: 180, color: '#ff3f8e' });
    note('Next: reveal the answer' + (s.playerCount ? '' : '  ·  A to D sets the class answer') + say(s));
  }

  else if (ph === 'reveal') {
    const r = s.result, m = s.momentum, pct = Math.round(r.fraction * 100), swing = r.leadChanged ? 'Lead change! ' : r.tied ? 'All tied up! ' : '';
    on('qband', false); after(3.8, () => on('qband', true)); // the reaction gets the screen first, then the explanation
    $('timer').style.display = 'none'; $('answered').style.display = 'none';
    paintTiles(s);
    $('qcat').textContent = `Answer: ${LETTERS[s.answer]}. ${s.question.choices[s.answer]}`;
    $('qtext').textContent = s.explain || s.question.text; $('qtext').classList.toggle('small', !!s.explain);
    $('qcite').textContent = s.citation || '';
    chip(`${s.teams.ai} picked ${LETTERS[s.aiChoice]}`, r.aiRight ? 'Correct' : 'Wrong');
    setIdles(s);
    if (r.winner === 'humans') {
      const big = m.humans === 'dominant' || r.leadChanged || r.tied;
      T.forEach((t) => t.play(big ? 'CheerBig' : 'Cheer'));
      if (!r.aiRight) { A.cyborg.play('DejectedBig', 0.2); show.spark(); after(0.5, () => show.smoke()); sfx.glitch(); }
      else A.cyborg.play(m.ai === 'desperate' ? 'DejectedBig' : 'Dejected', 0.3);
      show.crowd.burst('cheer', big ? 5 : 3.5); sfx.correct(); sfx.cheer(big ? 4.5 : 3, big ? 0.35 : 0.25);
      show.flash('humans', 1); show.confetti(big ? 350 : 140);
      banner(`${s.teams.humans} takes it!`, swing + (r.voters ? `${pct}% of you got it right` : 'The class got it right') + (r.aiRight ? '' : `, and ${s.teams.ai} got it wrong`), 'var(--human)');
      show.setBig('title', { kicker: `ROUND ${n}`, text: 'HUMANS +1', size: 180, color: '#ffb52e' });
      show.shot('teachers', 1.0); after(3.8, () => show.shot('game', 1.8));
    } else if (r.winner === 'ai') {
      const big = m.ai === 'dominant' || r.leadChanged || r.tied;
      A.cyborg.play(big ? 'CheerBig' : 'Cheer'); T.forEach((t) => t.play(m.humans === 'desperate' ? 'DejectedBig' : 'Dejected', 0.3));
      show.crowd.burst('groan', 3); sfx.wrong(); sfx.groan(); after(0.6, () => sfx.robotWin()); show.flash('ai', 1);
      banner(`${s.teams.ai} takes it`, swing + (r.voters ? `Only ${pct}% of you got it. You needed ${pass}%.` : 'The class missed it'), 'var(--ai)');
      show.setBig('title', { kicker: `ROUND ${n}`, text: 'AI +1', size: 200, color: '#2ee6ff' });
      show.shot('cyborg', 1.0); after(3.8, () => show.shot('game', 1.8));
    } else {
      A.cyborg.play('DejectedBig', 0.2); show.spark(); after(0.5, () => show.smoke()); T.forEach((t) => t.play('Dejected', 0.3));
      show.crowd.burst('groan', 2.5); sfx.wrong(); sfx.glitch();
      banner('Nobody scores', `Even ${s.teams.ai} missed that one`, '#fff');
      show.setBig('title', { kicker: `ROUND ${n}`, text: 'NO SCORE', size: 180, color: '#ffffff' });
      show.shot('duel', 1.2); after(3.8, () => show.shot('game', 1.8));
    }
    note((last ? 'Next: the final result' : `Next: question ${n + 1}`) + say(s));
  }

  else if (ph === 'final') {
    const w = s.final.winner, f = $('final');
    f.textContent = '';
    if (s.top && s.top.length) {
      const h = document.createElement('h3'); h.textContent = 'Top players'; f.append(h);
      s.top.forEach((p, i) => {
        const row = document.createElement('div'); row.className = 'row';
        const a = document.createElement('span'); a.textContent = `${i + 1}. ${p.name}`;
        const b = document.createElement('span'); b.textContent = p.score.toLocaleString();
        row.append(a, b); f.append(row);
      });
      after(5, () => { on('final', true); show.setShift(0.12, 0); });
    }
    show.setShift(0, 0);
    if (w === 'humans') {
      T.forEach((t) => t.loop('Win')); A.cyborg.loop('Lose');
      show.crowd.mood(1); show.sweep = 1; show.flash('humans', 1);
      sfx.fanfare(); sfx.cheer(7, 0.35);
      for (let i = 0; i < 5; i++) after(i * 2.2, () => show.confetti(420));
      banner(`${s.teams.humans} wins!`, s.lines.humansWin, 'var(--human)', 0, '26%');
      show.setBig('title', { kicker: 'WINNER', text: s.teams.humans.toUpperCase(), size: 150, color: '#ffb52e' });
      show.shot('teachers', 1.2); after(4.5, () => show.shot('wide', 2.5));
    } else if (w === 'ai') {
      A.cyborg.loop('Win'); T.forEach((t) => t.loop('Lose'));
      show.crowd.mood(0.3, 0.15); show.crowd.burst('groan', 3); show.sweep = 0.6; show.flash('ai', 1);
      sfx.robotWin(); sfx.groan(2.2); after(1.2, () => sfx.fanfare());
      banner(`${s.teams.ai} wins`, s.lines.aiWins, 'var(--ai)', 0, '26%');
      show.setBig('title', { kicker: 'WINNER', text: s.teams.ai.toUpperCase(), size: 170, color: '#2ee6ff' });
      show.shot('cyborgLow', 1.2); after(4.5, () => show.shot('wide', 2.5));
    } else {
      A.cyborg.play('Cheer'); T.forEach((t) => t.play('Cheer'));
      show.crowd.mood(0.7); show.sweep = 0.8; sfx.fanfare(); sfx.cheer(4, 0.3); show.confetti(300);
      banner("It's a tie", s.lines.tie, '#fff', 0, '26%');
      show.setBig('title', { kicker: 'FINAL', text: 'TIE', size: 240, color: '#ffffff' });
      show.shot('duel', 1.2); after(4.5, () => show.shot('wide', 2.5));
    }
    note('Next: back to the slides');
  }
}

// ------------------------------------------------------------ input
let lastNext = 0;
function next() {
  // Some clickers fire twice, so a second press right behind the first is dropped. On the dominoes the
  // gap is much shorter, so fast clicks all count and the row runs faster.
  const t = performance.now(), fast = mode === 'deck' && deck.slide && deck.slide.dominoes;
  if (t - lastNext < (fast ? 70 : 250)) return; lastNext = t;
  unlock();
  if (mode === 'entering' || mode === 'leaving') { tl.skip(); return; }
  if (mode === 'crashing') { if (!dom.again()) dom.skip(); return; } // (if it was being undone, down it comes again)
  if (mode === 'deck') {
    if (dom.lead && dom.lead.dir > 0) { dom.hurry(); return; } // a click on the way into the dominoes hurries it along
    const cur = deck.slide, nx = deck.slides[deck.index + 1];
    if (nx && nx.dominoes && cur && !cur.dominoes && !cur.show && deck.step >= cur.steps) snap = snapshot(slideEl, ratio()); // a picture of this slide for the slab
    const r = deck.next(); if (r === 'show') enterShow(); else if (r === 'crash') crashDominoes(); return;
  }
  if (state && state.phase === 'final') exitShow(); else send({ type: 'next' });
}
// Back: in the slides, one step back. In the lobby (or the steam before it), back to the slide that
// launched the show. Once the game is running, it restarts the game, but only on a second press,
// so a stray click of a presenter remote cannot wipe the scores.
let backArmed = 0, backTimer = null;
function armBack(yes) {
  clearTimeout(backTimer); backArmed = yes ? performance.now() : 0;
  const b = $('backbtn'); b.classList.toggle('armed', yes); b.textContent = yes ? 'Press back again to restart' : '◀ Back';
  if (yes) backTimer = setTimeout(() => armBack(false), 4000);
}
function back() {
  if (mode === 'deck') { if (dom.lead && dom.lead.dir < 0) dom.hurry(); else deck.prev(); return; } // (a second back on the way out of the dominoes hurries it)
  if (mode === 'crashing') { dom.unfall(); return; } // back before the giant lands lifts it up again
  if (mode === 'entering') { tl.skip(); exitShow(true); return; }
  if (mode !== 'show') return;
  if (!state || state.phase === 'lobby') { armBack(false); exitShow(true); return; }
  if (backArmed && performance.now() - backArmed < 4000) { armBack(false); send({ type: 'reset' }); return; }
  armBack(true);
}

addEventListener('keydown', (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  const k = e.key;
  if (k === ' ' || k === 'ArrowRight' || k === 'PageDown' || k === 'Enter') { e.preventDefault(); next(); }
  else if (k === 'ArrowLeft' || k === 'PageUp' || k === 'Backspace') { e.preventDefault(); back(); }
  else if (k === 'm' || k === 'M') { unlock(); toggleMute(); }
  else if (k === '[' || k === ']') setTrim(dom.trim + (k === ']' ? 0.02 : -0.02));
  else if ((k === 'n' || k === 'N') && !e.shiftKey) window.open('/host/notes.html', 'deck-notes', 'width=1180,height=780'); // the presenter view
  else if (k === 'f' || k === 'F') { if (document.fullscreenElement) document.exitFullscreen(); else document.documentElement.requestFullscreen(); }
  else if (k === 'R' && e.shiftKey) { if (mode === 'show') send({ type: 'reset' }); }
  else if (k === 'X' && e.shiftKey) { if (mode === 'show') exitShow(); }
  else if (k === 'G' && e.shiftKey) { if (mode === 'deck' && deck.showIndex >= 0) deck.go(deck.showIndex, deck.slides[deck.showIndex].steps); }
  else if (mode === 'show' && state && (state.phase === 'question' || state.phase === 'locked')) {
    const i = '1234'.indexOf(k) >= 0 ? '1234'.indexOf(k) : 'abcd'.indexOf(k.toLowerCase());
    if (i >= 0 && i < state.question.choices.length) send({ type: 'manual', choice: i });
  }
});
$('deck').addEventListener('click', () => { if (mode === 'deck') next(); });
// The presenter view (notes.html) can drive the slides: its Next and Back do what the keys do here.
try { const ch = new BroadcastChannel('deck'); ch.onmessage = (e) => { const d = e.data || {}; if (d.type === 'next') next(); else if (d.type === 'back') back(); }; } catch {}
// A way out of the game show at any point while it runs, on to the slide after it (a second press while it is
// leaving cuts the leaving short). It is not shown on the slides.
function skipGame() {
  unlock();
  if (mode === 'deck') return;
  if (mode === 'leaving') { tl.skip(); return; }
  if (mode === 'entering') tl.skip();
  if (mode === 'show') { armBack(false); exitShow(); }
}
function syncSkip() {
  const b = $('skipbtn'); if (!b) return;
  b.classList.toggle('on', mode === 'entering' || mode === 'show'); // only while the game runs, never on a slide
  b.classList.toggle('up', mode === 'show');
}
if ($('skipbtn')) { $('skipbtn').addEventListener('click', (e) => { e.stopPropagation(); skipGame(); }); setInterval(syncSkip, 150); }
$('nextbtn').addEventListener('click', (e) => { e.stopPropagation(); next(); });
$('backbtn').addEventListener('click', (e) => { e.stopPropagation(); back(); });
// Sound may only start inside a key press or click, and Safari can put it back to sleep at any time (a hidden
// tab, a sleeping Mac, a change of speakers). So every press wakes it, and so does coming back to the page.
for (const ev of ['pointerdown', 'keydown', 'touchend']) addEventListener(ev, unlock, { capture: true, passive: true });
document.addEventListener('visibilitychange', () => { if (!document.hidden) wake(); });
addEventListener('pageshow', wake); addEventListener('focus', wake);
// A small note in the corner whenever sound is muted or asleep, so silence is never a surprise mid-talk.
let soundTimer = null;
onAudio((st) => {
  clearTimeout(soundTimer);
  const put = (text) => {
    let el = $('soundnote'); if (!el && !text) return;
    if (!el) { el = document.createElement('div'); el.id = 'soundnote'; el.style.cssText = 'position:fixed;left:1.2vw;bottom:1.6vh;z-index:50;padding:.35em .8em;border-radius:.5em;background:rgba(12,12,14,.82);color:#fff;font:600 14px system-ui,sans-serif;pointer-events:none'; document.body.append(el); }
    el.textContent = text; el.style.display = text ? '' : 'none';
  };
  if (st === 'muted') put('Muted. Press M for sound');
  else if (st === 'running' || st === 'none') put('');
  else soundTimer = setTimeout(() => { const now = audioState(); if (now !== 'running' && now !== 'none' && now !== 'muted') put('Sound is asleep. Press any key to wake it'); }, 900);
});
addEventListener('resize', () => { show.resize(); dom.resize(); if (mode === 'deck') fitDeck(); });
let idle = null;
addEventListener('mousemove', () => { document.body.classList.remove('nocursor'); clearTimeout(idle); idle = setTimeout(() => document.body.classList.add('nocursor'), 2500); });

// ------------------------------------------------------------ server link
function connect() {
  ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws?role=host${key ? '&key=' + encodeURIComponent(key) : ''}`);
  ws.onopen = () => arena.online();
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (arena.msg(m)) return; // the Questions game's own messages
    if (m.type === 'state') {
      state = m.state; skew = state.now - Date.now();
      if (!resumed && ready) resume();
      render();
    } else if (m.type === 'event') {
      const ev = m.event;
      if (ev.type === 'aiBuzz') aiBuzz();
      else if (ev.type === 'playerJoined' && mode === 'show') sfx.join();
      else if (ev.type === 'control') { if (ev.cmd === 'next') next(); else if (ev.cmd === 'prev') back(); else if (ev.cmd === 'show') enterShow(); }
    }
  };
  ws.onclose = () => setTimeout(connect, 1000);
}
// After a reload in the middle of a game, go straight back into it.
function resume() {
  resumed = true;
  if (params.has('show') || (state && ['intro', 'question', 'locked', 'reveal'].includes(state.phase))) enterShow(true);
}

// ------------------------------------------------------------ the Questions game
// A slide marked ::arena runs Biofilm Brawl (arena.js) for as long as it is up. Leaving the slide stops it.
const arena = new HostArena({ slideEl, send, state: () => state, ready: () => mode === 'deck' });
{ const moved = deck.onChange; deck.onChange = (s, step) => { moved(s, step); arena.want(s.arena != null && step >= s.arena); }; }

// ------------------------------------------------------------ start
fitDeck();
await deck.load();
connect();
try {
  await show.load((p) => { $('loading').textContent = `Loading the studio ${Math.round(p * 100)}%`; });
  await document.fonts.load('40px Bungee'); await document.fonts.load('600 40px Outfit');
  show.resize(); show.lights('on'); show.setBig('logo'); show.frame(); show.frame(); show.lights('off'); // warm up, so the first real frame is smooth
  ready = true; $('loading').textContent = '';
  if (state && !resumed) resume();
} catch (err) {
  console.error(err); $('loading').textContent = 'The studio did not load: ' + err.message;
}
window.stai = { show, deck, dom, sfx, level, lag, setTrim, audioState, arena, enterShow, exitShow, skipGame, next, back, get state() { return state; }, get mode() { return mode; } };
