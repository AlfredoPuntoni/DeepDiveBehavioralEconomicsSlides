// Biofilm Brawl, the Questions game. The server runs the whole game so every screen agrees.
// Everyone is a blob of plaque on a tooth. Eat sugar to grow, swallow blobs clearly smaller than you,
// and keep out of the toothbrush's lane. Nobody is ever out: you come back small two seconds later.
//
// It shares only the players list (pid, name) and the sockets with the game show. Everything else is its own.
// A client asks to take part by sending ["hi", kind, aspect]. Clients that never say hi get nothing from here,
// so the game show's phones and pretend phones are left alone.
//
// Wire format. Rare messages are objects: { type: 'arena', k: ... }. The frequent ones are arrays of numbers:
//   to a phone  ["s", tick, ack, age, x, y, vx, vy, mass, flags, rank, players, back, by, [others], [food], [events]]
//   to the host ["h", tick, [everyone], [food], [events]]
//   to both     ["m", players, [top five: id, size, ...], [map: id, x/8, y/8, ...]]   about twice a second
//   from phone  ["i", seq, dx, dy]   the thumb, each -100..100, sent only when it changes
// others/everyone: id, x, y, radius, shield(0/1) per blob. food: slot, x, y, kind (0 = eaten) per change.
// events: kind, id, by, x, y  (1 swallowed, 2 brushed off, 3 scrubbed but alive).
import { performance } from 'node:perf_hooks';
import * as R from '../web/player/arena-rules.js';

const { W, H, HZ, DT, SNAP, M0 } = R;
const STEP_MS = 1000 / HZ;
const ROUND = Math.round(Number(process.env.ARENA_ROUND || 120) * HZ);   // steps of play
const PODIUM = Math.round(Number(process.env.ARENA_PODIUM || 6) * HZ);   // steps of podium
const RESPAWN = 2 * HZ, SHIELD = 3 * HZ, GRACE = 8 * HZ, HOSTLESS = 20 * HZ;
const FOOD_CAP = 400, TINTS = 18;
const LOG = !!process.env.ARENA_LOG;
const TITLE = 'Biofilm Brawl';
// Sample players the server plays by itself, so the board is never empty. ARENA_BOTS=0 turns them off.
const BOTS = Math.max(0, Math.min(40, Math.round(Number(process.env.ARENA_BOTS ?? 10))));
const BOT_NAMES = ['S. mutans', 'Lactobacillus', 'Actinomyces', 'Veillonella', 'Fusobacterium', 'P. gingivalis', 'Prevotella', 'Rothia', 'Neisseria', 'S. oralis',
  'S. sobrinus', 'T. denticola', 'Capnocytophaga', 'S. mitis', 'Eikenella', 'Tannerella', 'S. sanguinis', 'S. gordonii', 'Pellicle', 'Calculus'];
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

export function createArena({ sockets, players }) {
  const meta = new WeakMap(); // socket -> what this game knows about it
  let S = null, serial = 0;
  const raw = (sock, str) => { if (sock.ws.readyState === 1) sock.ws.send(str); };
  const obj = (o) => JSON.stringify({ type: 'arena', ...o });
  function toAll(str) { for (const sock of sockets) { const mt = meta.get(sock); if (mt && mt.hi) raw(sock, str); } }

  // ------------------------------------------------------------ start and stop
  function set(on) {
    if (on && !S) start(); else if (!on && S) stop();
  }
  function start() {
    S = {
      tick: 0, t0: performance.now(), timer: null,
      ents: [], byPid: new Map(), nextId: 1, board: [],
      fx: new Int16Array(FOOD_CAP), fy: new Int16Array(FOOD_CAP), ft: new Uint8Array(FOOD_CAP), fn: 0, fnat: 0, free: [], fd: [],
      ev: [], add: [], del: [],
      round: { n: 1, phase: 'play', end: ROUND, top: null },
      brush: null, brushId: 0, brushEnd: 0, nextBrush: 4 * HZ,
      lastHost: 0,
      stat: { n: 0, sum: 0, max: 0, maxAt: 0, late: 0, cpu: 0, cpuMax: 0, ring: new Float32Array(4096), pn: 0, pb: 0, pmax: 0, hn: 0, hb: 0, hmax: 0, skipped: 0 },
    };
    serial++;
    if (LOG) console.log('[arena] timers before start:', timers());
    for (let i = FOOD_CAP - 1; i >= 0; i--) S.free.push(i);
    for (let i = 0; i < BOTS; i++) addBot(i);
    S.timer = setTimeout(loop, STEP_MS);
    if (LOG) console.log('[arena] on');
  }
  function stop() {
    clearTimeout(S.timer);
    if (LOG) console.log('[arena] off', JSON.stringify(stats()));
    S = null;
    toAll(obj({ k: 'off' }));
    if (LOG) console.log('[arena] timers after stop:', timers());
  }
  const timers = () => process.getActiveResourcesInfo().filter((x) => x === 'Timeout').length; // for testing: nothing may be left running
  function loop() {
    if (!S) return;
    let due = Math.floor((performance.now() - S.t0) / STEP_MS) - S.tick;
    if (due > 6) { S.t0 += (due - 1) * STEP_MS; due = 1; } // after a stall, carry on from now instead of racing to catch up
    while (due-- > 0 && S) step();
    if (S) S.timer = setTimeout(loop, Math.max(1, S.t0 + (S.tick + 1) * STEP_MS - performance.now()));
  }

  // ------------------------------------------------------------ who is playing
  function spawn(e) {
    let best = null, bestScore = -Infinity;
    const b = S.brush, uv = { u: 0, v: 0 };
    for (let k = 0; k < 14; k++) {
      const x = 80 + Math.random() * (W - 160), y = 80 + Math.random() * (H - 160);
      let score = 900;
      for (const o of S.ents) {
        if (o === e || !o.alive) continue;
        const d = Math.hypot(o.x - x, o.y - y) - o.r * 2.2;
        if (d < score) score = d;
      }
      if (b && Math.abs(R.brushUV(b, x, y, uv).v) < b[3] + 60) score -= 2000;
      if (score > bestScore) { bestScore = score; best = [x, y]; }
    }
    e.x = best[0]; e.y = best[1]; e.vx = 0; e.vy = 0;
    e.m = M0; e.r = R.radius(M0); e.alive = true; e.back = 0; e.by = 0;
    e.shield = S.tick + SHIELD; e.scrub = 0;
  }
  function addEnt(pid) {
    const id = S.nextId++;
    const e = {
      id, pid, name: players.get(pid).name, tint: (id - 1) % TINTS,
      x: 0, y: 0, vx: 0, vy: 0, m: M0, r: R.radius(M0), alive: true, back: 0, by: 0, shield: 0, scrub: 0,
      ix: 0, iy: 0, pix: 0, piy: 0, pseq: 0, pnew: false, ack: 0, ackTick: 0,
      seen: S.tick, rank: 0, wire: '',
    };
    spawn(e);
    S.ents.push(e); S.byPid.set(pid, e);
    S.add.push([e.id, e.name, e.tint]);
    return e;
  }
  // A sample player: a blob like any other, steered by botThink() instead of a phone, and never dropped.
  function addBot(i) {
    const id = S.nextId++, pid = '~bot' + i;
    const e = {
      id, pid, name: BOT_NAMES[i % BOT_NAMES.length] + (i >= BOT_NAMES.length ? ' ' + (Math.floor(i / BOT_NAMES.length) + 1) : ''), tint: (id - 1) % TINTS,
      x: 0, y: 0, vx: 0, vy: 0, m: M0, r: R.radius(M0), alive: true, back: 0, by: 0, shield: 0, scrub: 0,
      ix: 0, iy: 0, pix: 0, piy: 0, pseq: 0, pnew: false, ack: 0, ackTick: 0,
      seen: S.tick, rank: 0, wire: '',
      bot: true, wit: 0.6 + 0.4 * Math.random(), wander: Math.random() * 6.283, think: i % 5,
    };
    spawn(e);
    S.ents.push(e); S.byPid.set(pid, e);
    S.add.push([e.id, e.name, e.tint]);
    return e;
  }
  // Where a sample player heads: away from anything that could swallow it, out of the brush's lane, and otherwise
  // toward the best food or a smaller blob near by. `wit` (0.6 to 1) is how sharp it is: the dull ones notice the
  // brush late and dawdle, so real players can beat them.
  const UV = { u: 0, v: 0 };
  function botThink(e) {
    let fx = 0, fy = 0, tx = 0, ty = 0, best = 0;
    for (const o of S.ents) {
      if (o === e || !o.alive) continue;
      const dx = e.x - o.x, dy = e.y - o.y, d = Math.hypot(dx, dy) || 1;
      if (o.r >= e.r * 1.1) { const gap = d - o.r, see = 230 * e.wit; if (gap < see) { const w = ((see - gap) / see) * 3; fx += (dx / d) * w; fy += (dy / d) * w; } }
      else if (e.r >= o.r * R.EAT_RATIO && S.tick >= o.shield && d < 360) { const sc = 30 / (d + 40); if (sc > best) { best = sc; tx = o.x; ty = o.y; } }
    }
    const b = S.brush;
    if (b && S.tick < S.brushEnd && S.tick > b[5] + (1 - e.wit) * 1.6 * R.BRUSH_WARN) {
      R.brushUV(b, e.x, e.y, UV); const lead = R.brushLead(b, S.tick);
      if (Math.abs(UV.v) < b[3] + e.r + 50 && UV.u > lead - b[8] - e.r - 40) { const sd = UV.v >= 0 ? 1 : -1; if (b[1] === 0) fy += sd * 4; else fx += sd * 4; }
    }
    for (let i = 0; i < FOOD_CAP; i++) {
      const k = S.ft[i]; if (!k) continue;
      const d = Math.hypot(S.fx[i] - e.x, S.fy[i] - e.y); if (d > 700) continue;
      const sc = R.FOOD[k] / (d + 40); if (sc > best) { best = sc; tx = S.fx[i]; ty = S.fy[i]; }
    }
    let dx, dy;
    if (best) { dx = tx - e.x; dy = ty - e.y; const d = Math.hypot(dx, dy) || 1; dx /= d; dy /= d; }
    else { e.wander += (Math.random() - 0.5) * 0.6; dx = Math.cos(e.wander); dy = Math.sin(e.wander); }
    const fl = Math.hypot(fx, fy);
    if (fl > 0.25) { dx = fx / fl + dx * 0.3; dy = fy / fl + dy * 0.3; }
    const d = Math.hypot(dx, dy) || 1, go = 0.7 + 0.3 * e.wit;
    e.ix = (dx / d) * go; e.iy = (dy / d) * go;
  }
  function dropEnt(e) {
    const i = S.ents.indexOf(e); if (i >= 0) S.ents.splice(i, 1);
    if (S.byPid.get(e.pid) === e) S.byPid.delete(e.pid);
    S.del.push(e.id);
  }
  function foodList() {
    const out = [];
    for (let i = 0; i < FOOD_CAP; i++) if (S.ft[i]) out.push(i, S.fx[i], S.fy[i], S.ft[i]);
    return out;
  }
  function roundInfo(e) {
    const r = S.round, o = { n: r.n, phase: r.phase, end: r.end };
    if (r.phase === 'podium') { o.top = r.top; if (e) o.you = [e.rank, S.ents.length, Math.round(e.alive ? e.m : M0)]; }
    return o;
  }
  function init(sock, mt, e) {
    mt.session = serial; mt.ent = e; mt.resync = false;
    raw(sock, obj({
      k: 'on', title: TITLE, tick: S.tick, me: e ? e.id : -1,
      roster: S.ents.map((x) => [x.id, x.name, x.tint]),
      food: foodList(), round: roundInfo(e), brush: S.brush,
    }));
  }
  // Every step: match the sockets to blobs. A phone that joins late gets a blob at once; one that drops keeps its
  // blob for a few seconds in case it comes straight back.
  function reconcile() {
    let hosts = 0;
    for (const sock of sockets) {
      const mt = meta.get(sock);
      if (!mt || !mt.hi) continue;
      if (sock.role === 'host') { hosts++; if (mt.session !== serial) init(sock, mt, null); continue; }
      const pid = sock.pid;
      if (!pid || !players.has(pid)) { if (mt.session !== serial || mt.ent) init(sock, mt, null); continue; }
      let e = S.byPid.get(pid);
      if (!e) e = addEnt(pid);
      e.seen = S.tick;
      if (mt.session !== serial || mt.ent !== e) { e.pseq = 0; e.ack = 0; e.ackTick = S.tick; e.pnew = false; init(sock, mt, e); }
    }
    if (hosts) S.lastHost = S.tick;
    for (let i = S.ents.length - 1; i >= 0; i--) {
      const e = S.ents[i]; if (e.bot) { e.seen = S.tick; continue; }
      const p = players.get(e.pid);
      if (!p || S.tick - e.seen > GRACE) { dropEnt(e); continue; }
      if (S.tick - e.seen > HZ / 2) { e.ix = 0; e.iy = 0; } // nobody is steering it
      if (S.tick % HZ === 0 && p.name !== e.name) { e.name = p.name; S.add.push([e.id, e.name, e.tint]); }
    }
  }

  // ------------------------------------------------------------ food
  function addFood(kind, x, y) {
    if (!S.free.length) return;
    const i = S.free.pop();
    x = Math.round(clamp(x, 24, W - 24)); y = Math.round(clamp(y, 24, H - 24));
    S.fx[i] = x; S.fy[i] = y; S.ft[i] = kind; S.fn++; if (kind < 3) S.fnat++;
    S.fd.push(i, x, y, kind);
  }
  function eatFood(i) {
    if (S.ft[i] < 3) S.fnat--;
    S.ft[i] = 0; S.fn--; S.free.push(i); S.fd.push(i, 0, 0, 0);
  }
  function growFood() {
    const want = Math.min(300, 150 + 2 * S.ents.length) - S.fnat;
    if (want <= 0) return;
    let n = S.tick < 3 ? want : Math.ceil(want * 0.04);
    while (n-- > 0) addFood(Math.random() < 0.06 ? 2 : 1, 30 + Math.random() * (W - 60), 30 + Math.random() * (H - 60));
  }

  // ------------------------------------------------------------ the toothbrush
  function planBrush() {
    const axis = Math.random() < 0.6 ? 0 : 1, hw = axis ? 190 : 150, cross = axis ? W : H;
    const lead = S.board[0];
    let c = hw + Math.random() * (cross - 2 * hw);
    if (lead && lead.alive && Math.random() < 0.55) c = (axis ? lead.x : lead.y) + (Math.random() - 0.5) * 160; // it leans toward the leader
    c = Math.round(clamp(c, hw, cross - hw));
    const b = [++S.brushId, axis, c, hw, Math.random() < 0.5 ? 1 : -1, S.tick, S.tick + R.BRUSH_WARN, Math.round((axis ? 800 : 1000) / HZ * 100) / 100, 260];
    S.brush = b; S.brushEnd = R.brushEndTick(b);
    toAll(obj({ k: 'brush', b }));
  }
  function brushStep() {
    const b = S.brush;
    if (!b) { if (S.tick >= S.nextBrush) planBrush(); return; }
    if (S.tick > S.brushEnd) { S.brush = null; S.nextBrush = S.tick + Math.round((6 + Math.random() * 4) * HZ); return; }
    const u1 = R.brushLead(b, S.tick); if (u1 <= 0) return;
    const u0 = u1 - b[8], hw = b[3], uv = { u: 0, v: 0 };
    for (const e of S.ents) {
      if (!e.alive || e.scrub === b[0] || S.tick < e.shield) continue;
      R.brushUV(b, e.x, e.y, uv);
      const du = Math.max(u0 - uv.u, 0, uv.u - u1), dv = Math.max(Math.abs(uv.v) - hw, 0), rr = e.r * 0.8;
      if (du * du + dv * dv >= rr * rr) continue;
      e.scrub = b[0];
      if (e.m < M0 * 1.4) { kill(e, null); continue; }
      const lost = e.m * 0.5;
      e.m = Math.max(M0 * 0.8, e.m - lost); e.r = R.radius(e.m);
      S.ev.push(3, e.id, 0, Math.round(e.x), Math.round(e.y));
      for (let n = Math.min(10, Math.floor(lost * 0.5 / R.FOOD[3])); n > 0; n--) { // half of what comes off is left behind as bits
        const a = Math.random() * 6.283, d = e.r + 20 + Math.random() * 70;
        addFood(3, e.x + Math.cos(a) * d, e.y + Math.sin(a) * d);
      }
    }
  }
  function kill(e, by) {
    S.ev.push(by ? 1 : 2, e.id, by ? by.id : 0, Math.round(e.x), Math.round(e.y));
    e.alive = false; e.back = S.tick + RESPAWN; e.by = by ? by.id : 0; e.m = M0; e.vx = 0; e.vy = 0;
  }

  // ------------------------------------------------------------ one step of the game
  function play() {
    const ents = S.ents, n = ents.length, tick = S.tick;
    for (const e of ents) {
      if (e.pnew) { e.ix = e.pix; e.iy = e.piy; e.ack = e.pseq; e.ackTick = tick; e.pnew = false; }
      if (!e.alive) { if (tick >= e.back) spawn(e); continue; }
      if (e.bot && (tick + e.think) % 5 === 0) botThink(e); // six times a second each, not all on the same step
      R.move(e, e.ix, e.iy, DT);
      if (e.m > R.DECAY_FROM) e.m -= (e.m - R.DECAY_FROM) * R.DECAY * DT;
    }
    // food
    const fx = S.fx, fy = S.fy, ft = S.ft;
    for (const e of ents) {
      if (!e.alive) continue;
      const x = e.x, y = e.y, r = e.r, r2 = r * r;
      for (let i = 0; i < FOOD_CAP; i++) {
        if (!ft[i]) continue;
        const dx = fx[i] - x; if (dx > r || dx < -r) continue;
        const dy = fy[i] - y; if (dx * dx + dy * dy > r2) continue;
        e.m = Math.min(R.MCAP, e.m + R.FOOD[ft[i]]); eatFood(i);
      }
      e.r = R.radius(e.m);
    }
    // blob swallows blob
    for (let i = 0; i < n; i++) {
      const a = ents[i]; if (!a.alive || tick < a.shield) continue;
      for (let j = i + 1; j < n; j++) {
        const b = ents[j]; if (!b.alive || tick < b.shield) continue;
        const big = a.r >= b.r ? a : b, small = big === a ? b : a;
        if (big.r < small.r * R.EAT_RATIO) continue;
        const reach = big.r - small.r * R.EAT_REACH, dx = a.x - b.x, dy = a.y - b.y;
        if (dx * dx + dy * dy > reach * reach) continue;
        big.m = Math.min(R.MCAP, big.m + small.m * R.EAT_GAIN); big.r = R.radius(big.m);
        kill(small, big);
        if (small === a) break;
      }
    }
    brushStep();
    growFood();
    if (tick % 15 === 0) rankAll();
  }
  function rankAll() {
    const b = S.ents.slice().sort((p, q) => (q.alive ? q.m : M0 - 1) - (p.alive ? p.m : M0 - 1));
    for (let i = 0; i < b.length; i++) b[i].rank = i + 1;
    S.board = b;
  }
  function roundStep() {
    const r = S.round;
    if (r.phase === 'play' && S.tick >= r.end) {
      rankAll();
      r.phase = 'podium'; r.end = S.tick + PODIUM;
      r.top = S.board.slice(0, 3).map((e) => [e.id, Math.round(e.alive ? e.m : M0)]);
      S.brush = null;
      sayRound();
    } else if (r.phase === 'podium' && S.tick >= r.end) {
      r.n++; r.phase = 'play'; r.end = S.tick + ROUND; r.top = null;
      S.ft.fill(0); S.fn = 0; S.fnat = 0; S.fd.length = 0; S.free.length = 0;
      for (let i = FOOD_CAP - 1; i >= 0; i--) S.free.push(i);
      for (let n = Math.min(300, 150 + 2 * S.ents.length); n > 0; n--) addFood(Math.random() < 0.06 ? 2 : 1, 30 + Math.random() * (W - 60), 30 + Math.random() * (H - 60));
      S.fd.length = 0; // the whole list goes out with the round message
      S.nextBrush = S.tick + 8 * HZ;
      for (const e of S.ents) spawn(e);
      rankAll();
      sayRound(foodList());
    }
  }
  function sayRound(food) {
    for (const sock of sockets) {
      const mt = meta.get(sock); if (!mt || mt.session !== serial) continue;
      const o = { k: 'round', round: roundInfo(mt.ent), brush: null };
      if (food) { o.food = food; mt.resync = false; }
      raw(sock, obj(o));
    }
  }

  function step() {
    const t = performance.now(), c0 = process.cpuUsage();
    reconcile();
    if (S.tick - S.lastHost > HOSTLESS) { stop(); return; } // the presenter's screen has gone: stop the game
    if (S.round.phase === 'play') play();
    S.tick++;
    roundStep();
    if (S.tick % SNAP === 0) snapshots();
    const ms = performance.now() - t, st = S.stat, cu = process.cpuUsage(c0), cpu = (cu.user + cu.system) / 1000;
    st.cpu += cpu; if (cpu > st.cpuMax) st.cpuMax = cpu;
    st.ring[st.n & 4095] = ms; st.n++; st.sum += ms; if (ms > st.max) { st.max = ms; st.maxAt = S.tick; } if (S.tick > 10 * HZ && ms > st.late) st.late = ms;
    if (LOG && S.tick % (10 * HZ) === 0) console.log('[arena]', JSON.stringify(stats()));
  }

  // ------------------------------------------------------------ the picture, 15 times a second
  function snapshots() {
    const tick = S.tick, ents = S.ents, st = S.stat;
    const tail = ',[' + S.fd.join(',') + '],[' + S.ev.join(',') + ']]';
    S.fd.length = 0; S.ev.length = 0;
    for (const e of ents) e.wire = e.alive ? e.id + ',' + Math.round(e.x) + ',' + Math.round(e.y) + ',' + Math.round(e.r) + ',' + (tick < e.shield ? 1 : 0) : '';
    let ros = null;
    if (S.add.length || S.del.length) { ros = obj({ k: 'ros', add: S.add, del: S.del }); S.add = []; S.del = []; }
    const wantMap = (tick / SNAP) % 8 === 0;
    let hostStr = null, mapStr = null, foodStr = null;
    for (const sock of sockets) {
      const mt = meta.get(sock); if (!mt || mt.session !== serial) continue;
      const ws = sock.ws; if (ws.readyState !== 1) continue;
      if (ros) ws.send(ros);
      const isHost = sock.role === 'host', me = mt.ent;
      if (!isHost && !(me && S.byPid.get(me.pid) === me)) continue;
      if (ws.bufferedAmount > 65536) { mt.resync = true; st.skipped++; continue; } // a slow link: drop this picture, do not queue it
      if (mt.resync) { mt.resync = false; ws.send(foodStr ??= obj({ k: 'food', food: foodList() })); }
      if (isHost) {
        if (!hostStr) {
          let s = '';
          for (const e of ents) if (e.wire) s += (s ? ',' : '') + e.wire;
          hostStr = '["h",' + tick + ',[' + s + ']' + tail;
        }
        ws.send(hostStr); st.hn++; st.hb += hostStr.length; if (hostStr.length > st.hmax) st.hmax = hostStr.length;
      } else {
        // only what is near this phone's view
        const vw = R.viewW(me.r), hx = vw / 2 + 120, hy = vw * mt.aspect / 2 + 120, mx = me.x, my = me.y;
        let s = '';
        for (const e of ents) {
          if (e === me || !e.wire) continue;
          const dx = e.x - mx, dy = e.y - my, pad = e.r;
          if (dx > hx + pad || dx < -hx - pad || dy > hy + pad || dy < -hy - pad) continue;
          s += (s ? ',' : '') + e.wire;
        }
        const out = '["s",' + tick + ',' + me.ack + ',' + (tick - me.ackTick) + ',' + Math.round(me.x * 10) / 10 + ',' + Math.round(me.y * 10) / 10 + ','
          + Math.round(me.vx * 10) / 10 + ',' + Math.round(me.vy * 10) / 10 + ',' + Math.round(me.m * 10) / 10 + ','
          + ((me.alive ? 2 : 0) | (tick < me.shield ? 1 : 0)) + ',' + me.rank + ',' + ents.length + ',' + (me.alive ? 0 : Math.max(0, me.back - tick)) + ',' + me.by
          + ',[' + s + ']' + tail;
        ws.send(out); st.pn++; st.pb += out.length; if (out.length > st.pmax) st.pmax = out.length;
      }
      if (wantMap) {
        if (!mapStr) {
          rankAll(); // rank on this step's sizes, so the list and its numbers always agree
          const top = [], map = [];
          for (const e of S.board.slice(0, 5)) top.push(e.id, Math.round(e.alive ? e.m : M0));
          for (const e of ents) if (e.alive) map.push(e.id, Math.round(e.x) >> 3, Math.round(e.y) >> 3);
          mapStr = '["m",' + ents.length + ',[' + top.join(',') + '],[' + map.join(',') + ']]';
        }
        ws.send(mapStr);
      }
    }
  }

  // ------------------------------------------------------------ what clients send
  function message(sock, m) {
    const k = m[0];
    if (k === 'hi') {
      let mt = meta.get(sock);
      if (!mt) { mt = { hi: true, aspect: 2.16, session: 0, ent: null, resync: false, sec: 0, cnt: 0 }; meta.set(sock, mt); }
      mt.aspect = clamp(Number(m[2]) || 216, 40, 300) / 100;
      if (!S) raw(sock, obj({ k: 'off' }));
      return;
    }
    if (k === '?' && sock.role === 'host') { raw(sock, obj({ k: 'stats', stats: stats() })); return; } // the server's own numbers, for testing
    if (!S) return;
    const mt = meta.get(sock); if (!mt) return;
    if (k === 'i') {
      const e = mt.ent; if (!e || S.byPid.get(e.pid) !== e) return;
      const sec = Math.floor(S.tick / HZ); if (sec !== mt.sec) { mt.sec = sec; mt.cnt = 0; }
      if (++mt.cnt > 40) return;
      const seq = m[1] | 0; if (seq <= e.pseq) return;
      let dx = clamp(Number(m[2]) || 0, -100, 100) / 100, dy = clamp(Number(m[3]) || 0, -100, 100) / 100;
      const len = Math.hypot(dx, dy); if (len > 1) { dx /= len; dy /= len; }
      e.pix = dx; e.piy = dy; e.pseq = seq; e.pnew = true;
    }
  }

  function stats() {
    if (!S) return { on: false };
    const st = S.stat, f = (v) => Math.round(v * 1000) / 1000;
    const recent = Array.from(st.ring.subarray(0, Math.min(st.n, 4096))).sort((a, b) => a - b), p99 = recent.length ? recent[Math.floor(recent.length * 0.99)] : 0;
    return {
      on: true, tick: S.tick, round: S.round.n, phase: S.round.phase, players: S.ents.length, food: S.fn,
      stepMs: { mean: f(st.sum / Math.max(1, st.n)), p99: f(p99), worst: f(st.max), worstAtStep: st.maxAt, worstAfter10s: f(st.late), cpuMean: f(st.cpu / Math.max(1, st.n)), cpuWorst: f(st.cpuMax), steps: st.n },
      phoneBytes: { mean: Math.round(st.pb / Math.max(1, st.pn)), worst: st.pmax, sent: st.pn },
      hostBytes: { mean: Math.round(st.hb / Math.max(1, st.hn)), worst: st.hmax, sent: st.hn },
      skipped: st.skipped,
    };
  }

  return { set, message, stats, get on() { return !!S; } };
}
