// Biofilm Brawl: what the big screen and the phone share. How to hear the server's clock, how to move
// other blobs smoothly between the pictures the server sends, and how everything is drawn.
// All drawing is in board units; the caller sets the scale. `px` is how many board units one screen pixel covers.
import { W, H, HZ, SNAP, brushLead, brushSpan } from './arena-rules.js';

export const STEP = 1000 / HZ; // milliseconds in one server step
const TAU2 = 6.2832;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

// ------------------------------------------------------------ the server's clock
// Each picture carries the server's step number. The fastest arrivals show how far behind this screen
// hears the server. Everything but your own blob is drawn a little in the past (about 100 ms), so there
// is always a newer picture to move toward. On a jumpy link the gap widens by itself.
export class Clock {
  constructor() { this.base = null; this.jit = 0; this.delay = 100; this.lastNow = 0; }
  heard(tick, now) {
    const s = now - tick * STEP;
    if (this.base === null || s < this.base) this.base = s; else this.base += 0.15; // creep, so a link that slows for good is followed
    this.jit = Math.max(s - this.base, this.jit - 0.5);
  }
  tick(now) { // the step to draw now
    if (this.base === null) return -1;
    const want = clamp(72 + this.jit * 1.15, 100, 260), dt = Math.min(100, now - this.lastNow); this.lastNow = now;
    this.delay += clamp(want - this.delay, -dt * 0.02, dt * 0.15);
    return (now - this.base - this.delay) / STEP;
  }
  head(now) { return this.base === null ? -1 : (now - this.base) / STEP; } // the newest step heard so far
}

// ------------------------------------------------------------ other blobs, moved smoothly
export class World {
  constructor() { this.ents = new Map(); this.seen = 0; }
  feed(tick, list) { // list: id, x, y, radius, shield for each blob in this picture
    const seen = ++this.seen;
    for (let k = 0; k < list.length; k += 5) {
      let e = this.ents.get(list[k]);
      if (!e) { e = { id: list[k], s: [], mark: 0, gone: -1, x: 0, y: 0, r: 0, f: 0, vis: false }; this.ents.set(e.id, e); }
      const s = e.s;
      if (s.length && tick - s[s.length - 1][0] > 3 * SNAP) { s.length = 0; e.vis = false; } // it was away: do not slide it across the gap
      s.push([tick, list[k + 1], list[k + 2], list[k + 3], list[k + 4]]);
      if (s.length > 8) s.shift();
      e.mark = seen; e.gone = -1;
    }
    for (const e of this.ents.values()) if (e.mark !== seen && e.gone < 0) e.gone = tick;
  }
  pose(tick, out) { // place every blob for the step being drawn; fills `out` with the ones on show
    out.length = 0;
    for (const e of this.ents.values()) {
      const s = e.s, n = s.length;
      if (!n) { this.ents.delete(e.id); continue; }
      if (tick < s[0][0]) { e.vis = false; continue; }
      const last = s[n - 1];
      let x, y, r, f;
      if (tick >= last[0]) {
        if (e.gone >= 0) { this.ents.delete(e.id); continue; }
        const p = n > 1 ? s[n - 2] : last, span = last[0] - p[0], k = span > 0 ? Math.min(3, tick - last[0]) / span : 0; // run on a little if the next picture is late
        x = last[1] + (last[1] - p[1]) * k; y = last[2] + (last[2] - p[2]) * k; r = last[3]; f = last[4];
      } else {
        let i = n - 2; while (i > 0 && s[i][0] > tick) i--;
        const a = s[i], b = s[i + 1], k = (tick - a[0]) / (b[0] - a[0]);
        x = a[1] + (b[1] - a[1]) * k; y = a[2] + (b[2] - a[2]) * k; r = a[3] + (b[3] - a[3]) * k; f = a[4];
      }
      e.x = x; e.y = y; e.r = e.vis ? e.r + (r - e.r) * 0.3 : r; e.f = f; e.vis = true;
      out.push(e);
    }
    return out;
  }
}

// ------------------------------------------------------------ food
export const FOOD_CAP = 400;
export class Food {
  constructor() { this.x = new Int16Array(FOOD_CAP); this.y = new Int16Array(FOOD_CAP); this.k = new Uint8Array(FOOD_CAP); }
  set(list) { this.k.fill(0); this.delta(list); }
  delta(d) { for (let i = 0; i < d.length; i += 4) { const s = d[i]; if (s >= 0 && s < FOOD_CAP) { this.x[s] = d[i + 1]; this.y[s] = d[i + 2]; this.k[s] = d[i + 3]; } } }
}

// ------------------------------------------------------------ colours
// Eighteen tints that sit with the deck: its orange, black and grays, and a few quiet others.
export const TINTS = ['#FF8C28', '#3A3D42', '#FFC857', '#9AA0A6', '#E4572E', '#6C8EAD', '#F2A65A', '#7A9E7E', '#B5651D',
  '#C97B84', '#5F6B73', '#E9C46A', '#8E6C8A', '#F57518', '#4E8D8A', '#D4D7DB', '#A44A3F', '#B8B08D'];
const rgb = (hex) => [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)];
const mix = (c, to, k) => c.map((v, i) => Math.round(v + (to[i] - v) * k));
const css = (c, a = 1) => (a >= 1 ? `rgb(${c[0]},${c[1]},${c[2]})` : `rgba(${c[0]},${c[1]},${c[2]},${a})`);
const SHADES = TINTS.map((hex) => {
  const c = rgb(hex), lum = (c[0] * 299 + c[1] * 587 + c[2] * 114) / 255000;
  return { fill: hex, edge: css(mix(c, [0, 0, 0], lum < 0.35 ? 0.55 : 0.5)), sheen: css(mix(c, [255, 255, 255], 0.75), 0.42), dot: lum < 0.35 ? css(mix(c, [255, 255, 255], 0.5), 0.5) : css(mix(c, [0, 0, 0], 0.45), 0.42) };
});
export const tint = (i) => SHADES[((i % SHADES.length) + SHADES.length) % SHADES.length];

// ------------------------------------------------------------ a blob of plaque
const PX = new Float32Array(48), PY = new Float32Array(48);
function blobPath(ctx, x, y, r, seed, t, n) {
  const p1 = seed * 1.7, p2 = seed * 2.9 + 1, p3 = seed * 4.1 + 2, p4 = seed * 0.9 + 3;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * TAU2;
    const k = 0.95 + 0.055 * Math.sin(2 * a + p4 + t * 0.9) + 0.05 * Math.sin(3 * a + p1 - t * 1.3) + 0.035 * Math.sin(5 * a + p2 + t * 1.9) + 0.085 * Math.abs(Math.sin(3.5 * a + p3 + t * 0.6));
    PX[i] = x + Math.cos(a) * r * k; PY[i] = y + Math.sin(a) * r * k;
  }
  ctx.beginPath();
  ctx.moveTo((PX[n - 1] + PX[0]) / 2, (PY[n - 1] + PY[0]) / 2);
  for (let i = 0; i < n; i++) { const j = i + 1 === n ? 0 : i + 1; ctx.quadraticCurveTo(PX[i], PY[i], (PX[i] + PX[j]) / 2, (PY[i] + PY[j]) / 2); }
  ctx.closePath();
}
const frac = (v) => v - Math.floor(v);
// A soft, lumpy colony that wobbles. `id` picks its shape and its markings, `tn` its tint.
export function drawBlob(ctx, x, y, r, id, t, tn, px, shield = false) {
  const c = tint(tn), seed = id * 1.37, on = r / px; // on: its radius in screen pixels
  const n = clamp(Math.round(14 + on / 4), 16, 40);
  if (on > 9) { blobPath(ctx, x + r * 0.04, y + r * 0.1, r * 1.02, seed, t, n); ctx.fillStyle = 'rgba(0,0,0,.13)'; ctx.fill(); }
  blobPath(ctx, x, y, r, seed, t, n);
  ctx.fillStyle = c.fill; ctx.fill();
  ctx.lineWidth = Math.max(1.5 * px, r * 0.07); ctx.strokeStyle = c.edge; ctx.lineJoin = 'round'; ctx.stroke();
  if (on > 7) {
    // the cocci inside: loose, in a chain, or in pairs
    const kind = Math.floor((id - 1) / TINTS.length) % 3, wob = Math.sin(t * 1.6 + seed) * 0.03;
    ctx.fillStyle = c.dot; ctx.beginPath();
    if (kind === 0) {
      for (let j = 0; j < 7; j++) {
        const a = seed + j * 2.4 + wob * 3, d = r * (0.22 + 0.5 * frac(j * 0.618 + seed * 0.37)), q = r * (0.07 + 0.055 * frac(j * 0.33 + seed));
        const dx = x + Math.cos(a) * d, dy = y + Math.sin(a) * d; ctx.moveTo(dx + q, dy); ctx.arc(dx, dy, q, 0, TAU2);
      }
    } else if (kind === 1) {
      for (let j = 0; j < 6; j++) {
        const a = seed + j * 0.46 + wob * 2, d = r * (0.5 + 0.06 * Math.sin(j * 1.9 + seed)), q = r * 0.095;
        const dx = x + Math.cos(a) * d, dy = y + Math.sin(a) * d; ctx.moveTo(dx + q, dy); ctx.arc(dx, dy, q, 0, TAU2);
      }
    } else {
      for (let j = 0; j < 4; j++) {
        const a = seed + j * 1.7 + wob * 3, d = r * (0.3 + 0.3 * frac(j * 0.618 + seed * 0.21)), q = r * 0.085, b = a + 1.1;
        const dx = x + Math.cos(a) * d, dy = y + Math.sin(a) * d, ex = dx + Math.cos(b) * q * 1.7, ey = dy + Math.sin(b) * q * 1.7;
        ctx.moveTo(dx + q, dy); ctx.arc(dx, dy, q, 0, TAU2); ctx.moveTo(ex + q, ey); ctx.arc(ex, ey, q, 0, TAU2);
      }
    }
    ctx.fill();
    ctx.fillStyle = c.sheen; ctx.beginPath(); ctx.ellipse(x - r * 0.3, y - r * 0.36, r * 0.3, r * 0.16, -0.62, 0, TAU2); ctx.fill();
  }
  if (shield) { // just back: nothing can touch it for a moment
    const d = r * 0.26;
    ctx.setLineDash([d, d * 0.8]); ctx.lineDashOffset = -t * r * 0.9; ctx.lineWidth = Math.max(1.5 * px, r * 0.06); ctx.strokeStyle = 'rgba(40,40,40,.6)';
    ctx.beginPath(); ctx.arc(x, y, r * 1.24, 0, TAU2); ctx.stroke(); ctx.setLineDash([]);
  }
}

// A name, black with a white rim so it reads over anything.
export function drawName(ctx, text, x, y, size) {
  ctx.font = `800 ${size}px Outfit, system-ui, sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round'; ctx.lineWidth = size * 0.26; ctx.strokeStyle = 'rgba(255,255,255,.94)'; ctx.strokeText(text, x, y);
  ctx.fillStyle = '#111'; ctx.fillText(text, x, y);
}
const widths = new Map();
export function nameWidth(ctx, text) { // width at a size of 1
  let w = widths.get(text);
  if (w === undefined) { ctx.font = '800 100px Outfit, system-ui, sans-serif'; w = ctx.measureText(text).width / 100; if (document.fonts.check('800 100px Outfit')) widths.set(text, w); }
  return w;
}
// True if blob i of a list sorted small to big sits under a bigger one, so its name should not be drawn.
export function covered(list, i) {
  const e = list[i];
  for (let j = i + 1; j < list.length; j++) { const b = list[j], dx = b.x - e.x, dy = b.y - e.y, reach = b.r - e.r * 0.4; if (reach > 0 && dx * dx + dy * dy < reach * reach) return true; }
  return false;
}
export function drawCrown(ctx, x, y, s) { // marks the biggest blob
  ctx.beginPath();
  ctx.moveTo(x - s, y + s * 0.55); ctx.lineTo(x - s, y - s * 0.45); ctx.lineTo(x - s * 0.45, y); ctx.lineTo(x, y - s * 0.7); ctx.lineTo(x + s * 0.45, y); ctx.lineTo(x + s, y - s * 0.45); ctx.lineTo(x + s, y + s * 0.55);
  ctx.closePath(); ctx.fillStyle = '#FF8C28'; ctx.fill(); ctx.lineWidth = s * 0.2; ctx.lineJoin = 'round'; ctx.strokeStyle = '#1b1b1b'; ctx.stroke();
}

// ------------------------------------------------------------ the tooth surface
export function drawGround(ctx, x0, y0, x1, y1, px) {
  ctx.fillStyle = '#FBF7EF'; ctx.fillRect(0, 0, W, H);
  // a faint grid of pits, so you can see yourself move
  const gap = 100, s = Math.max(4, 2.2 * px);
  ctx.fillStyle = 'rgba(90,60,20,.13)'; ctx.beginPath();
  for (let x = Math.max(gap, Math.ceil(x0 / gap) * gap); x < Math.min(W, x1); x += gap) for (let y = Math.max(gap, Math.ceil(y0 / gap) * gap); y < Math.min(H, y1); y += gap) ctx.rect(x - s / 2, y - s / 2, s, s);
  ctx.fill();
}

// ------------------------------------------------------------ sugar, candy and plaque bits
export function drawFood(ctx, F, x0, y0, x1, y1, t, px) {
  const fx = F.x, fy = F.y, fk = F.k;
  let candy = 0, bits = 0;
  ctx.beginPath(); // sugar crystals: all in one path
  for (let i = 0; i < FOOD_CAP; i++) {
    const k = fk[i]; if (!k) continue;
    const x = fx[i], y = fy[i]; if (x < x0 || x > x1 || y < y0 || y > y1) continue;
    if (k === 2) { candy++; continue; } if (k === 3) { bits++; continue; }
    const a = i * 0.9, c = Math.cos(a) * 10, s = Math.sin(a) * 10;
    ctx.moveTo(x + c, y + s); ctx.lineTo(x - s, y + c); ctx.lineTo(x - c, y - s); ctx.lineTo(x + s, y - c); ctx.closePath();
  }
  ctx.fillStyle = '#fff'; ctx.fill(); ctx.lineJoin = 'round'; ctx.lineWidth = Math.max(1.3 * px, 2.4); ctx.strokeStyle = '#2b2b2b'; ctx.stroke();
  if (bits) {
    ctx.beginPath();
    for (let i = 0; i < FOOD_CAP; i++) { if (fk[i] !== 3) continue; const x = fx[i], y = fy[i]; if (x < x0 || x > x1 || y < y0 || y > y1) continue; ctx.moveTo(x + 7, y); ctx.arc(x, y, 7, 0, TAU2); }
    ctx.fillStyle = '#E9DCB4'; ctx.fill(); ctx.lineWidth = Math.max(1.2 * px, 2); ctx.strokeStyle = '#6f6243'; ctx.stroke();
  }
  if (candy) {
    ctx.lineWidth = Math.max(1.3 * px, 2.6); ctx.strokeStyle = '#7a3d0c';
    for (let i = 0; i < FOOD_CAP; i++) {
      if (fk[i] !== 2) continue; const x = fx[i], y = fy[i]; if (x < x0 - 30 || x > x1 + 30 || y < y0 - 30 || y > y1 + 30) continue;
      const k = 1 + 0.07 * Math.sin(t * 3.2 + i);
      ctx.save(); ctx.translate(x, y); ctx.rotate(i * 1.3 + Math.sin(t * 1.5 + i) * 0.18); ctx.scale(k, k);
      ctx.beginPath(); ctx.moveTo(-13, 0); ctx.lineTo(-28, -12); ctx.lineTo(-24, 0); ctx.lineTo(-28, 12); ctx.closePath();
      ctx.moveTo(13, 0); ctx.lineTo(28, -12); ctx.lineTo(24, 0); ctx.lineTo(28, 12); ctx.closePath();
      ctx.fillStyle = '#FFC48A'; ctx.fill(); ctx.stroke();
      ctx.beginPath(); ctx.ellipse(0, 0, 16, 12.5, 0, 0, TAU2); ctx.fillStyle = '#FF8C28'; ctx.fill(); ctx.stroke();
      ctx.beginPath(); ctx.ellipse(-4, -4, 7, 3.6, -0.5, 0, TAU2); ctx.fillStyle = 'rgba(255,255,255,.6)'; ctx.fill();
      ctx.restore();
    }
  }
}

// ------------------------------------------------------------ the toothbrush
// After this, +x runs along the sweep from the edge the brush enters by, and y runs across the lane.
function brushFrame(ctx, b) {
  const axis = b[1], c = b[2], dir = b[4];
  if (axis === 0) { if (dir > 0) ctx.transform(1, 0, 0, 1, 0, c); else ctx.transform(-1, 0, 0, 1, W, c); }
  else if (dir > 0) ctx.transform(0, 1, 1, 0, c, 0); else ctx.transform(0, -1, 1, 0, c, H);
}
function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}
// The marked lane: it shows from the first warning until the brush has gone by.
export function drawLane(ctx, b, tick, t) {
  if (!b || tick < b[5]) return;
  const L = brushSpan(b), hw = b[3], lead = brushLead(b, tick);
  if (lead - b[8] > L) return;
  const warn = tick < b[6];
  ctx.save(); brushFrame(ctx, b);
  ctx.beginPath(); ctx.rect(0, -hw, L, 2 * hw); ctx.clip();
  ctx.globalAlpha = Math.min(1, (tick - b[5]) / 6);
  ctx.fillStyle = warn ? `rgba(255,140,40,${(0.15 + 0.07 * Math.sin(t * 9)).toFixed(3)})` : 'rgba(255,140,40,.1)';
  ctx.fillRect(0, -hw, L, 2 * hw);
  ctx.strokeStyle = 'rgba(245,117,24,.4)'; ctx.lineWidth = 18; ctx.lineJoin = 'miter'; ctx.beginPath(); // arrows that run the way it will come
  const gap = 180, off = (t * 460) % gap, h = hw * 0.5;
  for (let u = off - gap; u < L + gap; u += gap) { if (u < lead) continue; ctx.moveTo(u - 44, -h); ctx.lineTo(u, 0); ctx.lineTo(u - 44, h); }
  ctx.stroke();
  ctx.strokeStyle = 'rgba(245,117,24,.95)'; ctx.lineWidth = 6; ctx.setLineDash([32, 22]); ctx.lineDashOffset = -t * 140;
  ctx.beginPath(); ctx.moveTo(0, -hw + 3); ctx.lineTo(L, -hw + 3); ctx.moveTo(0, hw - 3); ctx.lineTo(L, hw - 3); ctx.stroke();
  ctx.restore();
}
// The brush head, seen from above, with its handle trailing off the board and foam around it.
export function drawBrush(ctx, b, tick, t) {
  if (!b) return;
  const lead = brushLead(b, tick); if (lead <= 0) return;
  const L = brushSpan(b), len = b[8], hw = b[3];
  if (lead - len > L + 60) return;
  ctx.save(); brushFrame(ctx, b);
  ctx.translate(0, Math.sin(t * 44) * 6); // it scrubs from side to side as it goes
  const u1 = lead, u0 = lead - len, w = hw - 8;
  ctx.lineJoin = 'round'; ctx.lineWidth = 6; ctx.strokeStyle = '#1b1b1b';
  ctx.beginPath(); ctx.moveTo(u0 + 60, -w * 0.3); ctx.lineTo(u0 - 230, -w * 0.13); ctx.lineTo(u0 - 3400, -w * 0.17); ctx.lineTo(u0 - 3400, w * 0.17); ctx.lineTo(u0 - 230, w * 0.13); ctx.lineTo(u0 + 60, w * 0.3); ctx.closePath();
  ctx.fillStyle = '#FF8C28'; ctx.fill(); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(u0 - 420, -w * 0.055); ctx.lineTo(u0 - 1500, -w * 0.07); ctx.lineTo(u0 - 1500, w * 0.07); ctx.lineTo(u0 - 420, w * 0.055); ctx.closePath(); ctx.fillStyle = '#F57518'; ctx.fill();
  roundRect(ctx, u0, -w, len, 2 * w, Math.min(90, w * 0.7)); ctx.fillStyle = '#fff'; ctx.fill(); ctx.stroke();
  // tufts of bristles, the outer ones in orange
  const gap = 44, cols = Math.max(1, Math.floor((len - 70) / gap)), rows = Math.max(1, Math.floor((2 * w - 70) / gap));
  const cu = (u0 + u1) / 2 - (cols * gap) / 2, cv = -(rows * gap) / 2;
  for (let pass = 0; pass < 2; pass++) {
    ctx.beginPath();
    for (let i = 0; i <= cols; i++) for (let j = 0; j <= rows; j++) {
      const outer = j === 0 || j === rows || i === cols; if ((pass === 1) !== outer) continue;
      if ((i === 0 || i === cols) && (j === 0 || j === rows)) continue; // round the corners off
      const x = cu + i * gap + Math.sin(t * 38 + i * 2.1 + j) * 2.5, y = cv + j * gap + Math.cos(t * 41 + j * 1.7 + i) * 2.5;
      ctx.moveTo(x + 16, y); ctx.arc(x, y, 16, 0, TAU2);
    }
    ctx.fillStyle = pass ? '#FFB877' : '#F1F1F1'; ctx.fill(); ctx.lineWidth = 3; ctx.strokeStyle = pass ? '#B95610' : '#8f8f8f'; ctx.stroke();
  }
  // foam
  ctx.beginPath();
  for (let i = 0; i < 18; i++) {
    const ph = frac(t * 1.1 + i * 0.377), x = u1 + 26 - ph * (len + 200), y = (frac(i * 0.618 + 0.13) - 0.5) * 2.1 * w, q = (9 + 17 * frac(i * 0.271)) * (1 - ph * 0.7);
    ctx.moveTo(x + q, y); ctx.arc(x, y, q, 0, TAU2);
  }
  ctx.fillStyle = 'rgba(255,255,255,.92)'; ctx.fill(); ctx.lineWidth = 2.5; ctx.strokeStyle = 'rgba(40,40,40,.35)'; ctx.stroke();
  ctx.restore();
}

// ------------------------------------------------------------ little bursts when something happens
export class Fx {
  constructor() { this.p = []; }
  burst(x, y, color, n, speed, size, life = 0.6) {
    if (this.p.length > 400) return;
    for (let i = 0; i < n; i++) { const a = Math.random() * TAU2, v = speed * (0.4 + Math.random() * 0.8); this.p.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, r: size * (0.5 + Math.random() * 0.8), t: 0, life: life * (0.7 + Math.random() * 0.6), color }); }
  }
  draw(ctx, dt) {
    const p = this.p; let n = 0;
    for (let i = 0; i < p.length; i++) {
      const q = p[i]; q.t += dt; if (q.t >= q.life) continue;
      q.x += q.vx * dt; q.y += q.vy * dt; q.vx *= 1 - 3 * dt; q.vy *= 1 - 3 * dt;
      const k = 1 - q.t / q.life;
      ctx.globalAlpha = k; ctx.fillStyle = q.color; ctx.beginPath(); ctx.arc(q.x, q.y, q.r * (0.5 + 0.5 * k), 0, TAU2); ctx.fill();
      p[n++] = q;
    }
    p.length = n; ctx.globalAlpha = 1;
  }
}

export const clock = (ticks) => { const s = Math.max(0, Math.ceil(ticks / HZ)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
