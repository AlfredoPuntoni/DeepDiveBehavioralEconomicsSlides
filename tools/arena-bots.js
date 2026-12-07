// Pretend phones for the Questions game (Biofilm Brawl):
//   node tools/arena-bots.js [how many] [delay in ms] [jitter in ms]
// They steer toward food, chase smaller blobs, run from bigger ones and step out of the brush's lane.
// The delay and jitter are added each way, to stand in for phones on a slow link.
//   URL=ws://localhost:4747/ws   which server to join
//   START=1                      also turn the game on, as the presenter's screen would (this laptop only)
//   STATS=1                      with START, print the server's own numbers every 5 seconds
import WebSocket from 'ws';
import * as R from '../web/player/arena-rules.js';

const N = Number(process.argv[2] || 30), LAG = Number(process.argv[3] || 0), JIT = Number(process.argv[4] || 0);
const URL = process.env.URL || 'ws://localhost:4747/ws';
const NAMES = ['S. mutans', 'Lactobacillus', 'Actinomyces', 'S. sobrinus', 'Veillonella', 'S. sanguinis', 'S. gordonii', 'Fusobacterium',
  'P. gingivalis', 'T. denticola', 'Prevotella', 'Capnocytophaga', 'Rothia', 'Neisseria', 'S. oralis', 'S. mitis', 'Eikenella', 'Tannerella',
  'Pellicle', 'Calculus', 'Sticky Film', 'Sweet Tooth', 'Acid Maker', 'Gumline', 'Fissure', 'Interproximal', 'Early Colony', 'Late Colony', 'Matrix', 'Glucan'];

// A link that holds each message for a while but never lets one overtake another.
function slowly() {
  let last = 0;
  return (fn) => {
    if (!LAG && !JIT) return fn();
    const at = Math.max(last, Date.now() + LAG + Math.random() * JIT); last = at;
    setTimeout(fn, at - Date.now());
  };
}

function bot(i) {
  const ws = new WebSocket(URL), up = slowly(), down = slowly();
  const pid = 'abot-' + i, name = NAMES[i % NAMES.length] + (i >= NAMES.length ? ' ' + (Math.floor(i / NAMES.length) + 1) : '');
  const send = (m) => up(() => { if (ws.readyState === 1) ws.send(JSON.stringify(m)); });
  let on = false, me = null, others = [], brush = null, tick = 0, seq = 0, sx = 0, sy = 0, wander = Math.random() * 6.283;
  const food = new Map();
  const setFood = (list) => { food.clear(); for (let k = 0; k < list.length; k += 4) food.set(list[k], [list[k + 1], list[k + 2], list[k + 3]]); };
  const deltas = (d) => { for (let k = 0; k < d.length; k += 4) { if (d[k + 3]) food.set(d[k], [d[k + 1], d[k + 2], d[k + 3]]); else food.delete(d[k]); } };

  ws.on('open', () => setTimeout(() => { send({ type: 'join', pid, name }); send(['hi', 'bot', 216]); }, 60 * i));
  ws.on('message', (data) => down(() => {
    const m = JSON.parse(String(data));
    if (Array.isArray(m)) {
      if (m[0] !== 's') return;
      tick = m[1];
      me = { x: m[4], y: m[5], m: m[8], r: R.radius(m[8]), alive: !!(m[9] & 2) };
      others = m[14]; deltas(m[15]);
    } else if (m.type === 'arena') {
      if (m.k === 'on') { on = true; setFood(m.food); brush = m.brush; }
      else if (m.k === 'off') { on = false; me = null; }
      else if (m.k === 'food') setFood(m.food);
      else if (m.k === 'round') { if (m.food) setFood(m.food); brush = m.brush; }
      else if (m.k === 'brush') brush = m.b;
    }
  }));
  ws.on('error', () => {});

  const think = setInterval(() => {
    if (!on || !me || !me.alive) return;
    let fx = 0, fy = 0, tx = 0, ty = 0, best = 0;
    // run from anything that could swallow me
    for (let k = 0; k < others.length; k += 5) {
      const ox = others[k + 1], oy = others[k + 2], or = others[k + 3], dx = me.x - ox, dy = me.y - oy, d = Math.hypot(dx, dy) || 1;
      if (or >= me.r * 1.1) {
        const gap = d - or;
        if (gap < 230) { const w = (230 - gap) / 230 * 3; fx += dx / d * w; fy += dy / d * w; }
      } else if (me.r >= or * R.EAT_RATIO && !others[k + 4] && d < 360) {
        const score = 30 / (d + 40); if (score > best) { best = score; tx = ox; ty = oy; }
      }
    }
    // step out of the brush's lane
    if (brush && tick < R.brushEndTick(brush)) {
      const uv = R.brushUV(brush, me.x, me.y, { u: 0, v: 0 }), lead = R.brushLead(brush, tick);
      if (Math.abs(uv.v) < brush[3] + me.r + 50 && uv.u > lead - brush[8] - me.r - 40) {
        const s = uv.v >= 0 ? 1 : -1;
        if (brush[1] === 0) fy += s * 4; else fx += s * 4;
      }
    }
    for (const [x, y, kind] of food.values()) {
      const d = Math.hypot(x - me.x, y - me.y), score = R.FOOD[kind] / (d + 40);
      if (score > best && d < 700) { best = score; tx = x; ty = y; }
    }
    let dx, dy;
    if (best) { dx = tx - me.x; dy = ty - me.y; const d = Math.hypot(dx, dy) || 1; dx /= d; dy /= d; }
    else { wander += (Math.random() - 0.5) * 0.6; dx = Math.cos(wander); dy = Math.sin(wander); }
    const fl = Math.hypot(fx, fy);
    if (fl > 0.25) { dx = fx / fl + dx * 0.3; dy = fy / fl + dy * 0.3; }
    const d = Math.hypot(dx, dy) || 1; dx = Math.round(dx / d * 100); dy = Math.round(dy / d * 100);
    if (Math.abs(dx - sx) + Math.abs(dy - sy) < 6) return;
    sx = dx; sy = dy; send(['i', ++seq, dx, dy]);
  }, 110 + Math.random() * 30);
  ws.on('close', () => clearInterval(think));
  return ws;
}

const all = [];
if (process.env.START) {
  const host = new WebSocket(URL + '?role=host');
  host.on('open', () => {
    host.send(JSON.stringify({ type: 'arena', on: true })); host.send(JSON.stringify(['hi', 'host']));
    if (process.env.STATS) setInterval(() => host.send(JSON.stringify(['?'])), 5000);
  });
  host.on('message', (d) => { const s = String(d); if (s.startsWith('{"type":"arena","k":"stats"')) console.log(s); });
  host.on('error', (e) => console.log('Could not turn the game on from here:', e.message));
  const bye = () => { try { host.send(JSON.stringify({ type: 'arena', on: false })); } catch {} setTimeout(() => process.exit(0), 150); };
  process.on('SIGINT', bye); process.on('SIGTERM', bye);
  all.push(host);
}
for (let i = 0; i < N; i++) all.push(bot(i));
console.log(`${N} arena bots joining ${URL}` + (LAG || JIT ? `, each way ${LAG} ms plus up to ${JIT} ms` : ''));
