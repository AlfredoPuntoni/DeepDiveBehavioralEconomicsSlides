// Biofilm Brawl on the phone: the game the room plays while the Questions slide is up.
// The page (index.html) owns the link to the server and hands this file every message. When the game is on and
// you have joined, this covers the page with a close-up of your blob; when it stops, the page shows again.
//
// Your own blob moves at once from your thumb, by the same rules the server uses (arena-rules.js), and is then
// eased toward the server's answer. Everything else is drawn about a tenth of a second in the past, moving
// smoothly between the pictures the server sends. That keeps it playable on a slow link.
import * as R from './arena-rules.js';
import { STEP, Clock, World, Food, Fx, tint, drawBlob, drawName, nameWidth, drawCrown, covered, drawGround, drawFood, drawLane, drawBrush, clock as mmss } from './arena-kit.js';

const { W, H, HZ } = R;
const QS = new URLSearchParams(location.search);
const LAG = Number(QS.get('lag')) || 0, JIT = Number(QS.get('jit')) || 0; // testing only: hold every message this long, each way
const MEASURE = QS.has('stats') || LAG > 0 || JIT > 0;                      // testing only: keep numbers on how well the blob tracks
const STICK = 56;   // how far the thumb moves, in screen pixels, for full speed
const SEND_GAP = 66; // the thumb is sent at most 15 times a second
const CSS = `
html.arena-on, html.arena-on body { overflow: hidden; overscroll-behavior: none; }
html.arena-on body { position: fixed; inset: 0; width: 100%; }
html.arena-on .offline { z-index: 60; }
#arena { position: fixed; inset: 0; z-index: 40; background: #D9D4CB; color: #111; font-family: 'Outfit', system-ui, sans-serif; overflow: hidden; opacity: 0; transition: opacity .3s;
  touch-action: none; -webkit-user-select: none; user-select: none; -webkit-touch-callout: none; -webkit-tap-highlight-color: transparent; }
#arena.on { opacity: 1; }
#arena * { -webkit-user-select: none; user-select: none; }
#arena canvas.a-view { position: absolute; inset: 0; width: 100%; height: 100%; display: block; }
#arena .a-hud { position: absolute; left: 0; right: 0; top: 0; padding: max(10px, env(safe-area-inset-top)) max(10px, env(safe-area-inset-right)) 0 max(10px, env(safe-area-inset-left)); display: flex; align-items: flex-start; gap: 8px; pointer-events: none; }
#arena .a-pill { background: rgba(255,255,255,.95); border: 2.5px solid #111; border-radius: 14px; padding: 5px 11px 6px; line-height: 1.1; }
#arena .a-pill small { display: block; font-size: 11px; font-weight: 800; letter-spacing: .1em; text-transform: uppercase; color: #666; }
#arena .a-pill b { font-family: 'Bungee', sans-serif; font-weight: 400; font-size: 22px; }
#arena .a-pill i { font-style: normal; font-size: 13px; font-weight: 600; color: #666; }
#arena .a-rank { display: flex; align-items: center; gap: 9px; }
#arena .a-chip { width: 22px; height: 22px; border-radius: 50%; border: 2.5px solid #111; flex: none; }
#arena .a-time.hot b { color: #F57518; }
#arena .a-space { flex: 1; }
#arena canvas.a-map { width: 112px; height: 70px; border: 2.5px solid #111; border-radius: 10px; background: #fff; display: block; box-sizing: content-box; }
#arena .a-warn { position: absolute; left: 50%; top: calc(max(10px, env(safe-area-inset-top)) + 92px); transform: translateX(-50%); background: #F57518; color: #fff; border: 2.5px solid #111; border-radius: 99px; padding: 7px 18px; font-weight: 800; font-size: 17px; white-space: nowrap; pointer-events: none; opacity: 0; transition: opacity .15s; }
#arena .a-warn.on { opacity: 1; animation: a-beat .5s ease-in-out infinite; }
@keyframes a-beat { 50% { transform: translateX(-50%) scale(1.07); } }
#arena .a-toast { position: absolute; left: 50%; bottom: calc(max(18px, env(safe-area-inset-bottom)) + 84px); transform: translateX(-50%); background: #111; color: #fff; border-radius: 99px; padding: 8px 18px; font-weight: 800; font-size: 16px; white-space: nowrap; max-width: 92vw; overflow: hidden; text-overflow: ellipsis; pointer-events: none; opacity: 0; transition: opacity .25s; }
#arena .a-toast.on { opacity: 1; }
#arena .a-card { position: absolute; left: 50%; top: 46%; transform: translate(-50%, -50%) scale(.9); width: min(86vw, 340px); background: rgba(255,255,255,.97); border: 3px solid #111; border-radius: 22px; padding: 18px 18px 16px; text-align: center; pointer-events: none; opacity: 0; transition: opacity .2s, transform .25s cubic-bezier(.2,1.4,.4,1); box-shadow: 0 12px 32px rgba(0,0,0,.18); }
#arena .a-card.on { opacity: 1; transform: translate(-50%, -50%); }
#arena .a-card h3 { margin: 0; font-family: 'Bungee', sans-serif; font-weight: 400; font-size: 25px; line-height: 1.08; color: #F57518; }
#arena .a-card p { margin: 8px 0 0; font-size: 17px; font-weight: 600; color: #444; line-height: 1.3; }
#arena .a-card .big { font-family: 'Bungee', sans-serif; font-size: 44px; color: #111; line-height: 1; margin-top: 8px; }
#arena .a-card.a-hint { top: 76%; }
#arena .a-card ul { list-style: none; margin: 12px 0 0; padding: 0; text-align: left; }
#arena .a-card li { display: flex; align-items: center; gap: 10px; font-size: 18px; font-weight: 800; padding: 8px 0; border-top: 2px solid #eee; }
#arena .a-card li .n { font-family: 'Bungee', sans-serif; font-weight: 400; color: #999; width: 18px; }
#arena .a-card li .nm { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
#arena .a-card li .sz { font-weight: 600; color: #666; }
#arena .a-card li.rule { font-weight: 600; font-size: 17px; border: 0; padding: 5px 0; }
#arena .a-card li.rule svg { width: 28px; height: 28px; flex: none; }
#arena-note { background: #FF8C28; color: #1a1205; font-weight: 800; font-size: 16px; line-height: 1.3; border-radius: 14px; padding: 12px 14px; text-align: center; }
`;
const ICONS = {
  sugar: '<svg viewBox="0 0 34 34"><path d="M17 4 30 17 17 30 4 17Z" fill="#fff" stroke="#111" stroke-width="3" stroke-linejoin="round"/></svg>',
  blob: '<svg viewBox="0 0 34 34"><path d="M17 3c5 0 7 2 9 4s5 4 5 9-2 7-4 9-5 6-10 6-7-3-9-5-5-4-5-9 2-7 4-9 5-5 10-5Z" fill="#FF8C28" stroke="#111" stroke-width="3" stroke-linejoin="round"/></svg>',
  brush: '<svg viewBox="0 0 34 34"><rect x="2" y="13" width="21" height="8" rx="3" fill="#FF8C28" stroke="#111" stroke-width="2.6"/><rect x="17" y="8" width="15" height="18" rx="5" fill="#fff" stroke="#111" stroke-width="2.6"/></svg>',
};

let sock = null;   // the page's link to the server
let A = null;      // the game, while it is on
let hinted = false;
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// A link that holds each message for a while but never lets one overtake another (testing only).
function slowly() { let last = 0; return (fn) => { const at = Math.max(last, performance.now() + LAG + Math.random() * JIT); last = at; setTimeout(fn, at - performance.now()); }; }
const up = slowly(), down = slowly();
function send(m) {
  const go = () => { if (sock && sock.readyState === 1) sock.send(JSON.stringify(m)); };
  if (LAG || JIT) up(go); else go();
}
const hello = () => send(['hi', 'phone', Math.round((innerHeight / Math.max(1, innerWidth)) * 100)]);

const Arena = window.Arena = {
  open(ws) { sock = ws; hello(); },
  closed() { if (A) A.offline = true; },
  // Every message the page gets passes here. Returns true if it was the arena's.
  msg(m) {
    if (!Array.isArray(m) && !(m && m.type === 'arena')) return false;
    if (LAG || JIT) down(() => handle(m)); else handle(m);
    return true;
  },
  debug: {
    steer: (dx, dy) => { if (A && A.el) steer(dx, dy); },
    get on() { return !!(A && A.el); },
    get self() { return A && A.self; },
    get game() { return A; },
    stats() {
      if (!A || !A.stat) return null;
      const s = A.stat, c = s.corr.slice().sort((a, b) => a - b), v = s.vis.slice().sort((a, b) => a - b), f = (x) => +x.toFixed(2);
      const pick = (a, q) => (a.length ? f(a[Math.min(a.length - 1, Math.floor(a.length * q))]) : 0), mean = (a) => (a.length ? f(a.reduce((p, q) => p + q, 0) / a.length) : 0);
      const out = {
        corrections: c.length, corrMean: mean(c), corrP95: pick(c, 0.95), corrWorst: pick(c, 1), snaps: s.snapped,
        offsetMean: mean(v), offsetP95: pick(v, 0.95), offsetWorst: pick(v, 1),
        pxPerUnit: f(A.cw / A.cam.vw), rttMs: Math.round(A.inp.rtt), drawDelayMs: Math.round(A.clock.delay), jitterMs: Math.round(A.clock.jit),
        frames: s.frames, frameMs: f(s.gap / Math.max(1, s.frames)), frameWorstMs: f(s.gapMax), drawMs: f(s.draw / Math.max(1, s.frames)), sent: A.inp.seq,
      };
      A.stat = newStat();
      return out;
    },
  },
};
const newStat = () => ({ corr: [], vis: [], snapped: 0, frames: 0, gap: 0, gapMax: 0, draw: 0 });

function handle(m) {
  if (Array.isArray(m)) {
    if (!A || !A.el) return;
    if (m[0] === 's') snap(m); else if (m[0] === 'm') { A.count = m[1]; A.top = m[2]; A.map = m[3]; }
    return;
  }
  if (m.k === 'on') begin(m);
  else if (m.k === 'off') end();
  else if (!A || !A.el) { /* not playing: nothing to keep */ }
  else if (m.k === 'ros') { for (const [id, name, tn] of m.add) A.roster.set(id, { name, tint: tn }); for (const id of m.del) A.roster.delete(id); }
  else if (m.k === 'food') A.food.set(m.food);
  else if (m.k === 'round') { A.round = m.round; A.brush = m.brush; if (m.food) A.food.set(m.food); paintCards(); }
  else if (m.k === 'brush') A.brush = m.b;
}

// ------------------------------------------------------------ on and off
function begin(m) {
  if (!document.getElementById('arena-css')) { const st = document.createElement('style'); st.id = 'arena-css'; st.textContent = CSS; document.head.append(st); }
  if (!A) A = { me: -1, el: null };
  A.offline = false; A.me = m.me; A.title = m.title || 'Biofilm Brawl';
  if (m.me < 0) { hide(); note(true); return; } // the game is on, but this phone has no name yet
  note(false);
  // the game's own state, fresh every time the server says "on" (a first start, a rejoin, or a link that came back)
  A.clock = new Clock(); A.world = new World(); A.food = new Food(); A.fx = new Fx();
  A.food.set(m.food);
  A.roster = new Map(m.roster.map(([id, name, tn]) => [id, { name, tint: tn }]));
  A.round = m.round; A.brush = m.brush; A.top = []; A.map = []; A.count = 0; A.events = []; A.list = [];
  A.self = { x: W / 2, y: H / 2, vx: 0, vy: 0, m: R.M0, r: R.radius(R.M0), rs: R.radius(R.M0), ox: 0, oy: 0, alive: false, known: false, shield: false, rank: 0, of: 0, backAt: 0, by: 0 };
  A.tmp = { x: 0, y: 0, vx: 0, vy: 0, m: 0, r: 0 };
  const old = A.inp;
  if (old) clearTimeout(old.timer);
  A.inp = { ix: old ? old.ix : 0, iy: old ? old.iy : 0, lx: old ? old.lx : 0, ly: old ? old.ly : 0, sx: 0, sy: 0, seq: 0, last: 0, timer: null, hist: [], acked: 0, rtt: 150 };
  A.cam = A.cam || { x: W / 2, y: H / 2, vw: R.viewW(R.radius(R.M0)) };
  A.stat = newStat();
  if (!A.el) show();
  paintCards(); flush();
}
function end() {
  note(false);
  if (!A) return;
  hide(); A = null;
}
function show() {
  const el = A.el = document.createElement('div'); el.id = 'arena';
  el.innerHTML = `<canvas class="a-view"></canvas>
    <div class="a-hud">
      <div class="a-pill a-rank"><span class="a-chip"></span><div><small>Rank</small><b class="a-rk">-</b> <i class="a-of"></i></div></div>
      <div class="a-pill"><small>Size</small><b class="a-sz">${R.M0}</b></div>
      <div class="a-pill a-time"><small>Time</small><b class="a-tm">0:00</b></div>
      <div class="a-space"></div>
      <canvas class="a-map"></canvas>
    </div>
    <div class="a-warn">Brush! Get out of the lane</div>
    <div class="a-toast"></div>
    <div class="a-card a-out"></div>
    <div class="a-card a-pod"></div>
    <div class="a-card a-hint"><h3>${esc(A.title)}</h3><ul>
      <li class="rule">${ICONS.sugar}Eat sugar to grow</li><li class="rule">${ICONS.blob}Swallow smaller plaque</li><li class="rule">${ICONS.brush}Dodge the toothbrush</li></ul>
      <p>Drag anywhere to steer.<br>Let go to stop.</p></div>`;
  document.body.append(el);
  document.documentElement.classList.add('arena-on');
  const q = A.q = (s) => el.querySelector(s);
  A.canvas = q('.a-view'); A.ctx = A.canvas.getContext('2d', { alpha: false });
  A.mapCv = q('.a-map'); A.mapCtx = A.mapCv.getContext('2d');
  A.joy = null; A.lastNow = 0; A.lastHud = 0; A.toastTimer = null; A.lock = null;
  const meta = document.querySelector('meta[name="theme-color"]'); if (meta) { A.theme = meta.content; meta.content = '#D9D4CB'; }
  // one thumb: where it went down is the middle of the stick
  const L = A.listeners = [];
  const on = (target, type, fn, opt) => { target.addEventListener(type, fn, opt); L.push([target, type, fn, opt]); };
  on(el, 'pointerdown', (e) => {
    e.preventDefault(); wake();
    if (A.joy) return;
    A.joy = { id: e.pointerId, x0: e.clientX, y0: e.clientY, x: e.clientX, y: e.clientY, moved: false };
    try { el.setPointerCapture(e.pointerId); } catch { /* an old browser */ }
    if (!hinted) { hinted = true; q('.a-hint').classList.remove('on'); }
  });
  on(el, 'pointermove', (e) => {
    const j = A.joy; if (!j || e.pointerId !== j.id) return;
    e.preventDefault();
    j.x = e.clientX; j.y = e.clientY;
    let dx = j.x - j.x0, dy = j.y - j.y0; const len = Math.hypot(dx, dy);
    if (len > STICK) { j.x0 = j.x - (dx / len) * STICK; j.y0 = j.y - (dy / len) * STICK; dx = j.x - j.x0; dy = j.y - j.y0; } // the stick follows a long drag
    if (len < 5 && !j.moved) return;
    j.moved = true;
    const mag = Math.min(1, len / STICK);
    steer(len ? (dx / len) * mag : 0, len ? (dy / len) * mag : 0);
  });
  const lift = (e) => {
    const j = A.joy; if (!j || e.pointerId !== j.id) return;
    steer(0, 0); // letting go stops you
    A.joy = null;
  };
  on(el, 'pointerup', lift); on(el, 'pointercancel', lift);
  // no scrolling, zooming, text selection or pull-to-refresh while playing
  const block = (e) => { if (e.cancelable) e.preventDefault(); };
  for (const type of ['touchstart', 'touchmove', 'touchend', 'gesturestart', 'gesturechange', 'dblclick', 'contextmenu', 'selectstart']) on(el, type, block, { passive: false });
  on(window, 'resize', size); if (window.visualViewport) on(visualViewport, 'resize', size);
  on(document, 'visibilitychange', () => { if (!document.hidden) { wake(); if (A) A.lastNow = 0; } });
  size(); wake();
  document.fonts.load('800 16px Outfit'); document.fonts.load('20px Bungee');
  if (!hinted) { q('.a-hint').classList.add('on'); A.hintTimer = setTimeout(() => { hinted = true; if (A && A.el) A.q('.a-hint').classList.remove('on'); }, 6000); }
  requestAnimationFrame(() => { if (A && A.el) A.el.classList.add('on'); });
  A.raf = requestAnimationFrame(frame);
}
function hide() {
  if (!A || !A.el) return;
  const el = A.el;
  cancelAnimationFrame(A.raf); clearTimeout(A.toastTimer); clearTimeout(A.hintTimer); if (A.inp) clearTimeout(A.inp.timer);
  for (const [target, type, fn, opt] of A.listeners) target.removeEventListener(type, fn, opt);
  if (A.lock) { try { A.lock.release(); } catch { /* already gone */ } }
  const meta = document.querySelector('meta[name="theme-color"]'); if (meta && A.theme) meta.content = A.theme;
  document.documentElement.classList.remove('arena-on');
  el.classList.remove('on'); el.style.pointerEvents = 'none';
  setTimeout(() => { A2free(el); }, 320); // fade, then go
  A.el = A.canvas = A.ctx = A.mapCv = A.mapCtx = A.q = A.listeners = A.lock = A.joy = null;
  A.inp = null;
}
function A2free(el) { for (const c of el.querySelectorAll('canvas')) c.width = c.height = 0; el.remove(); }
async function wake() { // keep the screen on while playing, where the phone allows it
  try {
    if (!A || !A.el || A.lock || !('wakeLock' in navigator) || document.hidden) return;
    const lock = await navigator.wakeLock.request('screen');
    if (!A || !A.el) { lock.release(); return; }
    A.lock = lock; lock.addEventListener('release', () => { if (A && A.lock === lock) A.lock = null; });
  } catch { /* not allowed just now; the next touch tries again */ }
}
function size() {
  if (!A || !A.el) return;
  const cw = A.el.clientWidth, ch = A.el.clientHeight, dpr = Math.min(window.devicePixelRatio || 1, 2);
  A.cw = cw; A.ch = ch; A.dpr = dpr;
  A.canvas.width = Math.round(cw * dpr); A.canvas.height = Math.round(ch * dpr);
  A.mapCv.width = Math.round(112 * dpr); A.mapCv.height = Math.round(70 * dpr);
  hello(); // the server sends what is near the view, so it needs the screen's shape
}
// A phone that has not joined yet sees the page's own name form, with a line on top saying what is going on.
const FORM_LINE = 'Your name shows on your blob.';
let formWatch = null, formWas = null;
function formLine() { const main = document.getElementById('main'); return main && main.querySelector('#name') ? main.querySelector('.card p') : null; }
function note(yes) {
  let el = document.getElementById('arena-note');
  if (!yes) {
    if (el) el.remove();
    if (formWatch) { formWatch.disconnect(); formWatch = null; const p = formLine(); if (p && formWas !== null && p.textContent === FORM_LINE) p.textContent = formWas; } // put the form's own words back
    return;
  }
  const app = document.getElementById('app'), main = document.getElementById('main'); if (!app) return;
  if (!el) { el = document.createElement('div'); el.id = 'arena-note'; app.prepend(el); }
  el.textContent = `${(A && A.title) || 'Biofilm Brawl'} is on the big screen. Type a name to play.`;
  const patch = () => { const p = formLine(); if (p && p.textContent !== FORM_LINE) { formWas = p.textContent; p.textContent = FORM_LINE; } };
  if (main && !formWatch) { formWatch = new MutationObserver(patch); formWatch.observe(main, { childList: true }); }
  patch();
}

// ------------------------------------------------------------ the thumb
function steer(dx, dy) {
  const I = A.inp; if (!I) return;
  const qx = Math.round(dx * 100), qy = Math.round(dy * 100);
  if (Math.abs(qx - I.sx) + Math.abs(qy - I.sy) < 4 && (qx || qy || !(I.sx || I.sy))) { I.lx = I.sx; I.ly = I.sy; } // too small a change to send
  else { I.lx = qx; I.ly = qy; }
  let ix = I.lx / 100, iy = I.ly / 100; const len = Math.hypot(ix, iy); if (len > 1) { ix /= len; iy /= len; }
  I.ix = ix; I.iy = iy;
  flush();
}
function flush() {
  const I = A && A.inp; if (!I || (I.lx === I.sx && I.ly === I.sy)) return;
  const now = performance.now(), wait = I.last + SEND_GAP - now;
  if (wait > 0) { if (!I.timer) I.timer = setTimeout(() => { I.timer = null; flush(); }, wait); return; }
  I.sx = I.lx; I.sy = I.ly; I.last = now; I.seq++;
  I.hist.push({ seq: I.seq, t: now, ix: I.ix, iy: I.iy });
  if (I.hist.length > 60) I.hist.shift();
  send(['i', I.seq, I.sx, I.sy]);
}

// ------------------------------------------------------------ a picture from the server
// ["s", tick, ack, age, x, y, vx, vy, mass, flags, rank, players, back, by, [others], [food], [events]]
function snap(m) {
  const now = performance.now(), S = A.self;
  A.clock.heard(m[1], now);
  A.world.feed(m[1], m[14]); A.food.delta(m[15]);
  for (let i = 0; i < m[16].length; i += 5) A.events.push([m[1], m[16][i], m[16][i + 1], m[16][i + 2], m[16][i + 3], m[16][i + 4]]);
  const alive = !!(m[9] & 2);
  S.shield = !!(m[9] & 1); S.rank = m[10]; S.of = m[11]; S.by = m[13];
  S.m = m[8]; S.r = R.radius(S.m);
  if (!alive) { if (S.alive || !S.known) { S.alive = false; S.known = true; S.backAt = now + m[12] * STEP; paintCards(); if (navigator.vibrate) navigator.vibrate(60); } return; }
  // The server's answer is for a moment in the past: it has only heard the thumb up to input number `ack`, and has
  // run `age` steps since. Play the thumb's later moves again from there to find where the blob should be now.
  const I = A.inp, h = I.hist, ack = m[2], st = A.tmp;
  while (h.length > 1 && h[1].seq <= ack) h.shift();
  st.x = m[4]; st.y = m[5]; st.vx = m[6]; st.vy = m[7]; st.m = S.m; st.r = S.r;
  let t = now, ix = 0, iy = 0, i = 0;
  if (A.round && A.round.phase === 'podium') { /* the board stands still between rounds: take the server's answer as it is */ }
  else if (h.length && h[0].seq === ack) {
    t = Math.min(now, h[0].t + m[3] * STEP); ix = h[0].ix; iy = h[0].iy; i = 1;
    if (ack !== I.acked) { I.acked = ack; I.rtt += (Math.max(0, Math.min(1500, now - h[0].t - m[3] * STEP)) - I.rtt) * 0.2; }
  } else if (h.length && h[0].seq > ack) t = Math.min(now, h[0].t); // the server has not heard the first move yet
  if (t < now - 1000) t = now - 1000;
  while (t < now) {
    while (i < h.length && h[i].t <= t) { ix = h[i].ix; iy = h[i].iy; i++; }
    let tn = Math.min(now, t + STEP); if (i < h.length && h[i].t < tn) tn = h[i].t;
    R.move(st, ix, iy, (tn - t) / 1000); t = tn;
  }
  const ex = st.x - S.x, ey = st.y - S.y, err = Math.hypot(ex, ey);
  if (!S.alive || !S.known || err > 240) { // just back, or far off: jump there
    if (S.known && S.alive) A.stat.snapped++;
    S.ox = 0; S.oy = 0;
    if (!S.alive) paintCardsSoon();
  } else { // close: take the server's answer, but let the picture ease over to it
    S.ox -= ex; S.oy -= ey; if (MEASURE) A.stat.corr.push(err);
  }
  S.x = st.x; S.y = st.y; S.vx = st.vx; S.vy = st.vy; S.alive = true; S.known = true;
}
function paintCardsSoon() { setTimeout(() => { if (A && A.el) paintCards(); }, 0); }

// ------------------------------------------------------------ the cards and the top bar
function toast(text) {
  if (!A || !A.el) return;
  const el = A.q('.a-toast'); el.textContent = text; el.classList.add('on');
  clearTimeout(A.toastTimer); A.toastTimer = setTimeout(() => { if (A && A.el) A.q('.a-toast').classList.remove('on'); }, 1600);
}
function paintCards() {
  if (!A || !A.el) return;
  const S = A.self, r = A.round, out = A.q('.a-out'), pod = A.q('.a-pod');
  const podium = r && r.phase === 'podium';
  if (podium) {
    const rows = (r.top || []).map(([id, sz], i) => { const who = A.roster.get(id); return who ? `<li><span class="n">${i + 1}</span><span class="a-chip" style="background:${tint(who.tint).fill}"></span><span class="nm">${esc(who.name)}</span><span class="sz">${sz}</span></li>` : ''; }).join('');
    pod.innerHTML = `<h3>Round ${r.n}</h3><p>Biggest colonies</p><ul>${rows}</ul>${r.you && r.you[0] ? `<p>You: ${r.you[0]} of ${r.you[1]}, size ${r.you[2]}</p>` : ''}<p>Next round in a moment</p>`;
  }
  pod.classList.toggle('on', !!podium);
  const dead = S.known && !S.alive && !podium;
  if (dead) {
    const who = S.by ? A.roster.get(S.by) : null;
    out.innerHTML = `<h3>${who ? esc(who.name) + ' swallowed you' : S.by ? 'Swallowed' : 'The brush got you'}</h3><p>Back in</p><div class="big a-back">2</div><p>You come back small.</p>`;
  }
  out.classList.toggle('on', dead);
}
function paintHud(now, head) {
  const S = A.self, q = A.q, who = A.roster.get(A.me), r = A.round;
  q('.a-chip').style.background = who ? tint(who.tint).fill : '#ccc';
  q('.a-rk').textContent = S.rank || '-'; q('.a-of').textContent = S.of ? 'of ' + S.of : '';
  q('.a-sz').textContent = Math.round(S.m);
  if (r) { const left = r.end - head, play = r.phase === 'play'; q('.a-tm').textContent = play ? mmss(left) : '0:00'; q('.a-time').classList.toggle('hot', play && left < 10 * HZ); }
  if (!S.alive && S.known) { const el = q('.a-back'); if (el) el.textContent = Math.max(1, Math.ceil((S.backAt - now) / 1000)); }
  // the small map: everyone as a dot, you in orange, the brush's lane, and the part of the board on your screen
  const c = A.mapCtx, d = A.dpr, mw = 112, mh = 70, kx = mw / W, ky = mh / H;
  c.setTransform(d, 0, 0, d, 0, 0); c.clearRect(0, 0, mw, mh);
  const b = A.brush;
  if (b && head < R.brushEndTick(b)) { c.fillStyle = 'rgba(245,117,24,.45)'; if (b[1] === 0) c.fillRect(0, (b[2] - b[3]) * ky, mw, 2 * b[3] * ky); else c.fillRect((b[2] - b[3]) * kx, 0, 2 * b[3] * kx, mh); }
  const map = A.map, lead = A.top && A.top[0];
  c.fillStyle = '#9a9a9a'; c.beginPath();
  for (let i = 0; i < map.length; i += 3) { if (map[i] === A.me || map[i] === lead) continue; const x = map[i + 1] * 8 * kx, y = map[i + 2] * 8 * ky; c.moveTo(x + 1.7, y); c.arc(x, y, 1.7, 0, 6.3); }
  c.fill();
  for (let i = 0; i < map.length; i += 3) if (map[i] === lead && lead !== A.me) { c.fillStyle = '#111'; c.beginPath(); c.arc(map[i + 1] * 8 * kx, map[i + 2] * 8 * ky, 3, 0, 6.3); c.fill(); }
  const vw = A.cam.vw, vh = vw * A.ch / A.cw;
  c.strokeStyle = 'rgba(0,0,0,.35)'; c.lineWidth = 1; c.strokeRect((A.cam.x - vw / 2) * kx, (A.cam.y - vh / 2) * ky, vw * kx, vh * ky);
  if (S.known) { c.fillStyle = '#FF8C28'; c.strokeStyle = '#111'; c.lineWidth = 1.5; c.beginPath(); c.arc(A.cam.x * kx, A.cam.y * ky, 4, 0, 6.3); c.fill(); c.stroke(); }
}

// ------------------------------------------------------------ one picture on the phone
function frame(now) {
  if (!A || !A.el) return;
  A.raf = requestAnimationFrame(frame);
  const t0 = performance.now(), S = A.self, I = A.inp, cam = A.cam, c = A.ctx, st = A.stat;
  const gap = A.lastNow ? now - A.lastNow : 16, dt = Math.min(0.1, gap / 1000), t = now / 1000;
  if (A.lastNow) { st.gap += gap; if (gap > st.gapMax) st.gapMax = gap; } A.lastNow = now;
  // your own blob: move it now, from the thumb
  if (S.alive) {
    if (!(A.round && A.round.phase === 'podium')) for (let left = dt; left > 0.0005; left -= 1 / 30) R.move(S, I.ix, I.iy, Math.min(left, 1 / 30));
    const k = Math.exp(-dt / 0.12); S.ox *= k; S.oy *= k;
    cam.x = S.x + S.ox; cam.y = S.y + S.oy;
    if (MEASURE) st.vis.push(Math.hypot(S.ox, S.oy));
  }
  S.rs += (S.r - S.rs) * Math.min(1, dt * 8);
  cam.vw += (R.viewW(S.rs) - cam.vw) * Math.min(1, dt * 2.5);
  const cw = A.cw, ch = A.ch, sc = cw / cam.vw, k = sc * A.dpr, px = 1 / k;
  const x0 = cam.x - cw / 2 / sc, x1 = cam.x + cw / 2 / sc, y0 = cam.y - ch / 2 / sc, y1 = cam.y + ch / 2 / sc;
  c.setTransform(1, 0, 0, 1, 0, 0); c.fillStyle = '#D9D4CB'; c.fillRect(0, 0, A.canvas.width, A.canvas.height); // off the tooth
  c.setTransform(k, 0, 0, k, A.canvas.width / 2 - cam.x * k, A.canvas.height / 2 - cam.y * k);
  drawGround(c, x0, y0, x1, y1, px);
  c.lineWidth = 8; c.strokeStyle = '#111'; c.strokeRect(-4, -4, W + 8, H + 8);
  const tick = A.clock.tick(now), head = A.clock.head(now);
  // The brush is drawn where it will be when the server hears you, not where it was: that is the fair picture to dodge by.
  const bt = head + I.rtt / STEP, b = A.brush && bt < R.brushEndTick(A.brush) + 4 ? A.brush : null;
  let inLane = false;
  if (tick >= 0) {
    drawLane(c, b, bt, t);
    drawFood(c, A.food, x0, y0, x1, y1, t, px);
    const list = A.world.pose(tick, A.list), me = A.roster.get(A.me), lead = A.top && A.top[0];
    list.sort((p, q) => p.r - q.r);
    let mine = !S.alive;
    const self = () => { mine = true; drawBlob(c, cam.x, cam.y, S.rs, A.me, t, me ? me.tint : 0, px, S.shield); };
    for (const e of list) { if (!mine && e.r > S.rs) self(); const who = A.roster.get(e.id); drawBlob(c, e.x, e.y, e.r, e.id, t, who ? who.tint : 0, px, !!e.f); }
    if (!mine) self();
    const ev = A.events;
    while (ev.length && ev[0][0] <= tick) {
      const [, kind, id, by, x, y] = ev.shift(), who = A.roster.get(id), col = who ? tint(who.tint).fill : '#999';
      if (kind === 1) { A.fx.burst(x, y, col, 10, 240, 13); if (by === A.me && who) toast('You swallowed ' + who.name); }
      else { A.fx.burst(x, y, '#fff', 12, 300, 15, 0.7); A.fx.burst(x, y, col, kind === 2 ? 10 : 6, 260, 11); if (kind === 3 && id === A.me) toast('Scrubbed! Half your plaque is gone'); }
    }
    A.fx.draw(c, dt);
    drawBrush(c, b, bt, t);
    // Names: yours first, then the biggest. A name with no clear spot fades out until there is room.
    const put = A.put || (A.put = []); put.length = 0;
    const label = (who, x, y, r, crown) => {
      const size = Math.max(13, Math.min(22, r * sc * 0.42)) / sc, wide = nameWidth(c, who.name) * size, inside = wide < r * 1.75;
      const hw = wide / 2 + 3 / sc, hh = size * 0.55, tries = inside ? [y] : [y + r + size * 0.75, y - r - size * 0.75];
      let ly = tries[0], free = false;
      for (const ty of tries) {
        let clash = false;
        for (let k2 = 0; k2 < put.length; k2 += 4) if (Math.abs(put[k2] - x) < put[k2 + 2] + hw && Math.abs(put[k2 + 1] - ty) < put[k2 + 3] + hh) { clash = true; break; }
        if (!clash) { ly = ty; free = true; break; }
      }
      who.la = Math.max(0, Math.min(1, (who.la || 0) + (free ? dt * 5 : -dt * 7)));
      if (free) put.push(x, ly, hw, hh);
      if (who.la > 0.02) { c.globalAlpha = who.la; drawName(c, who.name, x, ly, size); c.globalAlpha = 1; }
      if (crown) drawCrown(c, x, (free && ly < y - r ? ly - size * 0.6 : y - r) - 13 / sc, 10 / sc);
    };
    if (S.alive && me) label(me, cam.x, cam.y, S.rs, A.me === lead);
    for (let i = list.length - 1; i >= 0; i--) { const e = list[i], who = A.roster.get(e.id); if (who && !covered(list, i)) label(who, e.x, e.y, e.r, e.id === lead); }
    if (b && S.alive) { const uv = R.brushUV(b, cam.x, cam.y, A.tmp2 || (A.tmp2 = { u: 0, v: 0 })); inLane = Math.abs(uv.v) < b[3] + S.rs * 0.8 && uv.u > R.brushLead(b, bt) - b[8] - S.rs; }
  }
  // screen space: the stick under the thumb, and an arrow at the edge toward a brush that is off the screen
  c.setTransform(A.dpr, 0, 0, A.dpr, 0, 0);
  if (b && !inLane) {
    const lo = b[2] - b[3], hi = b[2] + b[3], horiz = b[1] === 0;
    const before = horiz ? hi < y0 : hi < x0, after = horiz ? lo > y1 : lo > x1;
    if (before || after) {
      const ax = horiz ? cw / 2 : before ? 26 : cw - 26, ay = horiz ? (before ? 150 : ch - 60) : ch / 2, ang = horiz ? (before ? -Math.PI / 2 : Math.PI / 2) : before ? Math.PI : 0, beat = 1 + 0.12 * Math.sin(t * 10);
      c.save(); c.translate(ax, ay); c.rotate(ang); c.scale(beat, beat);
      c.beginPath(); c.moveTo(16, 0); c.lineTo(-10, -15); c.lineTo(-10, 15); c.closePath(); c.fillStyle = '#F57518'; c.fill(); c.lineWidth = 3; c.lineJoin = 'round'; c.strokeStyle = '#111'; c.stroke();
      c.restore();
      c.font = '800 13px Outfit, system-ui, sans-serif'; c.textAlign = horiz ? 'center' : before ? 'left' : 'right'; c.textBaseline = 'middle';
      c.lineWidth = 4; c.strokeStyle = '#fff'; c.fillStyle = '#111';
      const tx = horiz ? ax : before ? ax + 22 : ax - 22, ty = horiz ? (before ? ay + 26 : ay - 26) : ay;
      c.strokeText('BRUSH', tx, ty); c.fillText('BRUSH', tx, ty);
    }
  }
  const j = A.joy;
  if (j && j.moved) {
    c.beginPath(); c.arc(j.x0, j.y0, STICK, 0, 6.3); c.fillStyle = 'rgba(0,0,0,.06)'; c.fill(); c.lineWidth = 3; c.strokeStyle = 'rgba(0,0,0,.28)'; c.stroke();
    c.beginPath(); c.arc(j.x, j.y, 22, 0, 6.3); c.fillStyle = 'rgba(255,140,40,.85)'; c.fill(); c.lineWidth = 3; c.strokeStyle = '#111'; c.stroke();
  }
  if (now - A.lastHud > 200) {
    A.lastHud = now; paintHud(now, head);
    A.q('.a-warn').classList.toggle('on', inLane);
  } else if (inLane !== A.wasInLane) A.q('.a-warn').classList.toggle('on', inLane);
  A.wasInLane = inLane;
  st.frames++; st.draw += performance.now() - t0;
}

// The page may have opened its link before this file loaded.
try { if (typeof ws !== 'undefined' && ws && ws.readyState === 1) Arena.open(ws); } catch { /* the page will call open() */ }
