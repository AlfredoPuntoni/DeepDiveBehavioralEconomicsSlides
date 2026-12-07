// A row of dominoes, each bigger than the last. One falls per click and lights up the next.
// The way in: the slide before stands at the head of the row as a white slab. It tips over onto a run of
// little dominoes, and the camera rides them to the first named one.
// The way out: the last and biggest falls on the camera, and the dust clears onto the next slide.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { ConvexGeometry } from 'three/addons/geometries/ConvexGeometry.js';
import { Puffs, Smoke } from './show.js';
import { Rubble } from './rubble.js';

const ORANGE = new THREE.Color('#FF8C28'), ORANGE_DEEP = new THREE.Color('#F57518'); // the orange the whole deck leans on
const GRAY = new THREE.Color('#84868c'), BG = new THREE.Color('#0c0c0e'), BLACK = new THREE.Color('#000000');
const DEG = Math.PI / 180;
const lerp = (a, b, t) => a + (b - a) * t;
const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const SKY = new THREE.Vector3(0, 1, 0);
const rnd = (a = 1, b) => (b === undefined ? Math.random() * a : a + Math.random() * (b - a));
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const two = (n) => String(n).padStart(2, '0');

// Shape of one domino, as fractions of its height.
const THICK = 0.16, WIDE = 0.52, GAP = 0.5;
export const SHAPE = { THICK, WIDE, GAP };
const SETTINGS = { baltimore: () => import('./baltimore.js') };
// Is the point inside the outline [x, z, x, z, ...]?
const inPoly = (P, x, z) => { let c = false; for (let i = 0, j = P.length - 2; i < P.length; j = i, i += 2) if ((P[i + 1] > z) !== (P[j + 1] > z) && x < ((P[j] - P[i]) * (z - P[i + 1])) / (P[j + 1] - P[i + 1]) + P[i]) c = !c; return c; };
// The way in: someone rides up from behind us on a dirt bike, smacks the slab over with a squeegee, and rides off on the
// back wheel. Times are seconds on the ride's own clock; sizes are metres (METRE of them to one row unit).
const METRE = 1.5, HIT = 1.6, RUN = 0.45;       // when the squeegee lands; and, played backward, seconds of ride for each domino that stands up
const RIDE = { v0: 5, acc: 3.6, vmax: 15, blade: 0.4, tip: [1.0, 0.68, -1.05] }; // speed in, pull away, top speed (metres, seconds); where on the slab the blade lands, as a share of its half-width right of centre; where the blade is in the rider's own frame if the model does not say
const TURN = [1.2, 1.5];                        // after the hit: how long the camera stays behind the rider, then how long it takes to come round to the row
// Where the camera sits while you click through: off to one side, a little above, looking down the row.
const AZ = 127 * DEG, EL = 21 * DEG, DIST = 5.6, SHIFT = 0.17;
// The lead-in: a slab the shape of the slide, then this many little dominoes before the first named one.
const LEAD = 9, LEAD_H = 0.26, SLAB_H = 0.62, SLAB_T = 0.03, SLAB_FACE = 0.96, FOV = 32;
// How a domino moves. Rates are per unit of that domino's own time, so big ones are slower.
const FALL = 16, LEAN = 2 * DEG;                // falling: it speeds up the further it leans
const KICK = 14 * DEG, CARRY = 16 * DEG;        // the push a click gives, and the push a hit passes on
const ROCK = 26 * DEG, PULL = 20 * DEG;         // the nudge a struck one gets if it stays up; the tug that starts one standing again
const CATCH = 10;                               // how hard a falling push fights one that was on its way back up
const UP = 36, UP_DAMP = 12, UP_LOOSE = 7;      // standing up: a spring that eases in; looser when more are still to stand

// The head of every row: the slab, then the little ones. `stride` is the run from one's back to the next one's back.
// A wet print on the slide: the band the blade pressed, suds at its ends, and a few runs of water below it.
function smearTexture() {
  const c = document.createElement('canvas'); c.width = 330; c.height = 250; const g = c.getContext('2d');
  let s = 7; const r = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  g.fillStyle = 'rgba(96,128,156,0.5)'; g.beginPath(); g.roundRect(42, 52, 246, 40, 12); g.fill();
  g.fillStyle = 'rgba(70,104,134,0.55)'; g.beginPath(); g.roundRect(48, 84, 234, 9, 4); g.fill();           // where the rubber edge sat
  for (let i = 0; i < 7; i++) { const x = 60 + r() * 210, len = 40 + r() * 100, w = 3 + r() * 4; g.fillStyle = 'rgba(96,128,156,0.42)'; g.beginPath(); g.roundRect(x, 90, w, len, w / 2); g.fill(); g.beginPath(); g.arc(x + w / 2, 90 + len, w * 0.9, 0, 6.3); g.fill(); }
  for (let i = 0; i < 46; i++) { const a = r() * 6.283, d = 30 + r() * 105, x = 165 + Math.cos(a) * d * 1.35, y = 74 + Math.sin(a) * d * 0.55; g.fillStyle = 'rgba(96,128,156,' + (0.25 + r() * 0.35).toFixed(2) + ')'; g.beginPath(); g.arc(x, y, 1.5 + r() * 5, 0, 6.3); g.fill(); }
  for (let i = 0; i < 16; i++) { const x = (i % 2 ? 44 : 286) + (r() - 0.5) * 22, y = 56 + r() * 34; g.strokeStyle = 'rgba(150,176,198,0.7)'; g.lineWidth = 1.5; g.beginPath(); g.arc(x, y, 3 + r() * 5, 0, 6.3); g.stroke(); } // suds
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
function leadIn() { const plan = [{ kind: 'slab', h: SLAB_H }]; for (let i = 0; i < LEAD; i++) plan.push({ kind: 'lead', h: LEAD_H * Math.pow(1 / LEAD_H, i / (LEAD + 1)) }); return plan; }
function stride(z) { return z.kind === 'slab' ? SLAB_T + Math.sqrt(z.h * z.h - Math.pow(0.8 * LEAD_H, 2)) : z.h * (THICK + (z.gap === undefined ? GAP : z.gap)); }
export function runIn() { return leadIn().reduce((x, z) => x + stride(z), 0); } // how far along the row the first named one stands

function labelTexture(text, number, big = false, wide = WIDE) {
  const W = 512, H = Math.round(W / wide), c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d'); g.fillStyle = '#000'; g.textAlign = 'center'; g.textBaseline = 'middle';
  if (number) { g.globalAlpha = 0.5; g.font = "800 84px 'Outfit', Arial, sans-serif"; g.fillText(number, W / 2, 86); g.globalAlpha = 1; }
  const words = String(text).toUpperCase().split(/\s+/), max = W - 70;
  let size = big ? 132 : 100, lines = [];
  for (; size >= 40; size -= 6) { // shrink until every word fits and there are at most five lines
    g.font = `800 ${size}px 'Outfit', Arial, sans-serif`; lines = []; let line = '';
    for (const w of words) { const t = line ? line + ' ' + w : w; if (g.measureText(t).width <= max || !line) line = t; else { lines.push(line); line = w; } }
    lines.push(line);
    if (lines.length <= 5 && lines.every((l) => g.measureText(l).width <= max)) break;
  }
  const lh = size * 1.06, y0 = big ? H * 0.44 - ((lines.length - 1) * lh) / 2 : 150 + size * 0.6; // high on the face, clear of the one that will lean on it
  lines.forEach((l, i) => g.fillText(l, W / 2, y0 + i * lh));
  g.fillRect(W / 2 - 46, y0 + (lines.length - 0.5) * lh + 26, 92, 10);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}

// A picture of the slide as it stands, drawn from the page's own text boxes, to wrap the slab in.
// Text, bullets, pictures and table lines only; it is on screen for a moment before the slab tips away.
export function snapshot(root, scale = 1) {
  const W = innerWidth, H = innerHeight, c = document.createElement('canvas'); c.width = Math.round(W * scale); c.height = Math.round(H * scale);
  const g = c.getContext('2d'); g.scale(scale, scale); g.fillStyle = '#fff'; g.fillRect(0, 0, W, H);
  const zoom = root.getBoundingClientRect().width / (root.offsetWidth || 1);
  const seen = (el) => !el.checkVisibility || el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true });
  try {
    for (const img of root.querySelectorAll('img')) { if (!seen(img) || !img.complete || !img.naturalWidth) continue; const r = img.getBoundingClientRect(); g.drawImage(img, r.left, r.top, r.width, r.height); }
    g.strokeStyle = '#000'; g.lineWidth = 2 * zoom;
    for (const cell of root.querySelectorAll('th, td')) { if (!seen(cell)) continue; const r = cell.getBoundingClientRect(); g.strokeRect(r.left, r.top, r.width, r.height); }
    for (const li of root.querySelectorAll('ul > li')) {
      if (!seen(li)) continue;
      const cs = getComputedStyle(li), fs = parseFloat(cs.fontSize) * zoom, r = li.getBoundingClientRect(), lh = (parseFloat(cs.lineHeight) || parseFloat(cs.fontSize) * 1.35) * zoom;
      g.fillStyle = cs.color; g.beginPath(); g.arc(r.left - fs * 0.62, r.top + lh / 2, fs * 0.135, 0, 7); g.fill();
    }
    const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT), range = document.createRange();
    g.textBaseline = 'alphabetic';
    for (let n = walk.nextNode(); n; n = walk.nextNode()) {
      const el = n.parentElement; if (!el || !n.data.trim() || !seen(el)) continue;
      const cs = getComputedStyle(el); g.font = `${cs.fontStyle} ${cs.fontWeight} ${parseFloat(cs.fontSize) * zoom}px ${cs.fontFamily}`; g.fillStyle = cs.color;
      const m = g.measureText('Hg'), asc = m.fontBoundingBoxAscent || parseFloat(cs.fontSize) * zoom * 0.9, desc = m.fontBoundingBoxDescent || parseFloat(cs.fontSize) * zoom * 0.22;
      for (const w of n.data.matchAll(/\S+/g)) { range.setStart(n, w.index); range.setEnd(n, w.index + w[0].length); const r = range.getBoundingClientRect(); if (r.width) g.fillText(w[0], r.left, r.top + (r.height - asc - desc) / 2 + asc); }
    }
  } catch { /* a plain white slab will do */ }
  return c;
}

// Bits that fly off a hit: little domino-shaped chips that tumble and fall.
// An irregular, sharp-edged lump: the hull of a few scattered points. Three of these, stretched and squashed
// differently for every chip, stand in for all the ways a slab breaks.
function shard(seed) {
  let n = seed; const r = () => { n = (n * 16807) % 2147483647; return n / 2147483647; };
  const pts = [];
  for (let i = 0; i < 9; i++) { const u = r() * 2 - 1, a = r() * 6.283, q = Math.sqrt(1 - u * u), rad = 0.3 + 0.2 * r(); pts.push(new THREE.Vector3(q * Math.cos(a) * rad, u * rad, q * Math.sin(a) * rad)); }
  return new ConvexGeometry(pts);
}
// Pieces broken off a domino. Most are small flakes and slivers, a few are lumps. Each is thrown, tumbles, skips
// on the floor, then slides to a stop lying on its flat side, and stays there a while as rubble.
class Chips {
  constructor(max) {
    this.max = max; this.items = []; this.cursor = 0; this.floor = true;
    const mat = new THREE.MeshStandardMaterial({ roughness: 0.8, flatShading: true });
    this.mesh = new THREE.Group(); this.mesh.visible = false; this.parts = [];
    const per = Math.ceil(max / 3);
    for (let v = 0; v < 3; v++) {
      const m = new THREE.InstancedMesh(shard(17 + v * 97), mat, per);
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); m.frustumCulled = false; m.castShadow = true; m.receiveShadow = true;
      this.mesh.add(m); this.parts.push(m);
    }
    this.m = new THREE.Matrix4(); this.dq = new THREE.Quaternion(); this.sc = new THREE.Vector3(); this.col = new THREE.Color(); this.zero = new THREE.Matrix4().makeScale(0, 0, 0);
    this.host = null; this.v3 = new THREE.Vector3(); this.wet = false; // host: the row, whose sounds, camera and grit these use to be heard landing
    for (let i = 0; i < max; i++) {
      this.items.push({ life: 0, span: 1, p: new THREE.Vector3(), v: new THREE.Vector3(), q: new THREE.Quaternion(), flat: new THREE.Quaternion(), axis: new THREE.Vector3(1, 0, 0), rate: 0, sc: new THREE.Vector3(1, 1, 1), s: 1, g: 1, down: false });
      this.parts[i % 3].setMatrixAt(Math.floor(i / 3), this.zero); this.parts[i % 3].setColorAt(Math.floor(i / 3), GRAY);
    }
  }
  emit(p, v, { size = 0.1, life = 2, color = ORANGE, grav = 1, spin = 8 } = {}) {
    const i = this.cursor, c = this.items[i]; this.cursor = (i + 1) % this.max;
    c.p.fromArray(p); c.v.fromArray(v); c.axis.set(rnd(-1, 1), rnd(-1, 1), rnd(-1, 1)).normalize(); c.rate = rnd(0.4, 1) * spin;
    c.q.setFromAxisAngle(c.axis, rnd(6.3)); c.flat.setFromAxisAngle(SKY, rnd(6.3));
    const kind = Math.random(); // thin flakes, long slivers, and the odd lump (local y is always the thin way)
    if (kind < 0.55) c.sc.set(rnd(0.8, 1.2), rnd(0.16, 0.36), rnd(0.5, 1));
    else if (kind < 0.82) c.sc.set(rnd(1.3, 2), rnd(0.18, 0.32), rnd(0.22, 0.42));
    else c.sc.set(rnd(0.8, 1.1), rnd(0.5, 0.85), rnd(0.6, 1));
    c.sc.multiplyScalar(size); c.s = size; c.life = c.span = life; c.g = grav; c.down = false; c.told = 0; c.bounce = rnd(0.2, 0.4); // (how much of its speed the next skip keeps, picked now so the skip can be foreseen)
    const part = this.parts[i % 3]; part.setColorAt(Math.floor(i / 3), this.col.copy(color).multiplyScalar(rnd(0.7, 1))); part.instanceColor.needsUpdate = true; // the broken face is duller than the skin
  }
  clear() { this.items.forEach((c, i) => { c.life = 0; this.parts[i % 3].setMatrixAt(Math.floor(i / 3), this.zero); }); for (const m of this.parts) m.instanceMatrix.needsUpdate = true; this.mesh.visible = false; this.wet = false; const s = this.host && this.host.sfx; if (s && s.still) s.still(); }
  update(dt) {
    let alive = 0, said = false;
    const E = this.host, sfx = dt > 0 && E && E.sfx && E.sfx.chip ? E.sfx : null, L = sfx ? Math.max(0, E.early()) : 0; // the sounds of landing, and how far ahead to send them
    this.items.forEach((c, i) => {
      if (c.life <= 0) return;
      const part = this.parts[i % 3], at = Math.floor(i / 3);
      c.life -= dt; if (c.life <= 0) { part.setMatrixAt(at, this.zero); return; }
      alive++;
      if (!c.down) {
        c.v.y -= c.g * dt; c.p.addScaledVector(c.v, dt);
        c.q.premultiply(this.dq.setFromAxisAngle(c.axis, c.rate * dt));
        const lo = 0.3 * c.s;
        if (this.floor && c.p.y < lo && c.v.y < 0) { // it lands and skips; once it can no longer hop its own height, it stays down
          if (c.told) c.told--; else if (sfx) { said = true; sfx.chip(c.s, (c.v.y * c.v.y) / (2 * c.g * c.s), 0, this.across(c), c); } // (one that no frame saw coming, after a stall: heard now)
          c.p.y = lo; c.v.y *= -c.bounce; c.bounce = rnd(0.2, 0.4); c.v.x *= 0.62; c.v.z *= 0.62; c.rate *= 0.55;
          if (c.v.y * c.v.y < 2 * c.g * 0.35 * c.s) c.down = true;
        }
        if (sfx && this.floor && !c.down && c.told < 2 && this.tell(c, dt, L, sfx)) said = true;
      } else { // sliding to a stop, and tipping over onto its flat side
        const k = Math.exp(-7 * dt); c.v.x *= k; c.v.z *= k; c.p.x += c.v.x * dt; c.p.z += c.v.z * dt;
        c.p.y += (c.sc.y * 0.3 - c.p.y) * Math.min(1, 14 * dt); c.q.slerp(c.flat, Math.min(1, 12 * dt));
      }
      const k = Math.min(1, c.life / 0.5); // at the end it shrinks away
      part.setMatrixAt(at, this.m.compose(c.p, c.q, this.sc.copy(c.sc).multiplyScalar(k)));
    });
    this.mesh.visible = alive > 0; for (const m of this.parts) m.instanceMatrix.needsUpdate = true;
    if (said) sfx.chips();
    if (sfx) this.rain(dt, L, sfx);
  }
  // Send the sound of a landing that is now closer than the sound's own delay `L`, so it is heard as the chip is seen
  // to touch. A chip in the air is a thrown stone, so its landing is known ahead: the next one, and the skip after it.
  // (The half step taken off the speed is how update() moves them: it changes the speed first, then the place.)
  tell(c, dt, L, sfx) {
    const g = c.g, H = L + 1.25 * dt, lo = 0.3 * c.s; if (!(g > 0)) return false; // (a frame ahead and a little more, as the next frame may be a long one)
    let y = c.p.y - lo, v = c.v.y - 0.5 * g * dt, t = 0, said = false;
    for (let n = 0; n < 2; n++) {
      const h = H - t, d = v * v + 2 * g * y; if (h <= 0 || d < 0 || y + v * h - 0.5 * g * h * h > 0) break; // still in the air by then
      const w = Math.sqrt(d); t = Math.ceil((t + (v + w) / g) / dt) * dt; // w: how fast it comes down. t: the frame that will show it down
      if (n >= c.told) { c.told = n + 1; said = true; sfx.chip(c.s, (w * w) / (2 * g * c.s), t - L, this.across(c), c); }
      v = w * c.bounce; if (n || v * v < 2 * g * 0.35 * c.s) break; // after this one it stays down
      y = 0; v -= 0.5 * g * dt; // it leaves the floor on that frame
    }
    return said;
  }
  across(c) { const cam = this.host.camera; return cam ? this.v3.copy(c.p).project(cam).x : 0; } // where it is on the screen, -1 at the left edge to 1 at the right
  // Grit has no floor of its own: it falls through and fades. Count the grains that cross the floor now (as heard),
  // by how bright they still are, and the patter is turned up and down to match.
  rain(dt, L, sfx) {
    const G = this.host.sparks; if (!G || !sfx.patter) return;
    if (!this.floor || !G.points.visible) { if (this.wet) { this.wet = false; sfx.patter(0, 0, true); } return; }
    let n = 0, size = 0; const H = L + dt;
    for (let i = 0, j = 1; i < G.max; i++, j += 3) {
      const y = G.pos[j]; if (y <= 0 || G.life[i] <= 0) continue;
      const v = G.vel[j], hg = 0.5 * G.grav[i]; // (its pull is downward, so below zero)
      if (y + v * H + hg * H * H > 0 || y + v * L + hg * L * L <= 0) continue; // it lands after this frame, or was counted in an earlier one
      n += G.alpha[i]; size += G.alpha[i] * G.size[i];
    }
    if (n > 0 || this.wet) { this.wet = true; sfx.patter(n / dt, n > 0 ? size / n : 0); }
  }
}

export class Dominoes {
  constructor(layer, { drive = false, sfx = null } = {}) {
    this.layer = layer; this.drive = drive; this.sfx = sfx;
    this.D = []; this.N = 0; this.M = 0; this.F = 0; this.lead = null; this.rush = false; this.wantStep = null; this.cur = 0; this.k = 0; this.th = 0; this.om = 0; this.speed = 1; this.view = 0; this.vv = 0; this.anim = null; this.pending = null; this.bounce = null; this.lims = []; this.air = null; this.peak = 0; this.fx = null; this.breeze = null; this.sent = new Set(); this.lagOf = null; this.trim = 0; this.slabDown = true; this.stops = []; this.fill = 0; this.route = null; this.wide = WIDE; this.layout = null; this.fast = 6; this.town = null; this.end = null; this.haze = 1; this.veer = 0.3; this.deep = 0; this.setting = ''; this.scenery = null; this.rider = null; this.rq = null; this.motor = null;
    this.ready = false; this.visible = false; this.running = false; this.time = 0; this.shake = 0; this.token = 0;
  }

  // ---- one-time setup
  init() {
    if (this.renderer) return;
    this.layer.innerHTML = '<canvas></canvas><div class="dhud"><div class="dtitle"></div><ol class="dtrail"></ol><div class="dnow"><div class="dnum"></div><div class="dname"></div><div class="dsub"></div><div class="dbars"></div></div></div><div class="dblack"></div>';
    this.canvas = this.layer.querySelector('canvas'); this.hud = this.layer.querySelector('.dhud'); this.black = this.layer.querySelector('.dblack');
    const r = this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true, alpha: true });
    r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFSoftShadowMap; r.toneMapping = THREE.NoToneMapping;
    const s = this.scene = new THREE.Scene(); s.fog = new THREE.FogExp2(BG, 0.03);
    this.camera = new THREE.PerspectiveCamera(32, 1, 0.05, 2000);
    this.hemi = new THREE.HemisphereLight(0xffffff, 0x1a1a1e, 1.15); s.add(this.hemi);
    const k = this.key = new THREE.DirectionalLight(0xfff4ea, 2.6); k.castShadow = true; k.shadow.mapSize.set(2048, 2048); k.shadow.bias = -0.0004; k.shadow.normalBias = 0.03; s.add(k, k.target);
    this.front = new THREE.DirectionalLight(0xffe2c8, 0); s.add(this.front, this.front.target); // lights the giant's face for the finale
    this.world = new THREE.Group(); s.add(this.world);
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(6000, 6000), new THREE.MeshStandardMaterial({ color: 0x151517, roughness: 0.92 }));
    floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; this.world.add(floor); this.floor = floor;
    this.row = new THREE.Group(); this.world.add(this.row);
    this.dust = new Smoke(900, { floor: 0 }); s.add(this.dust.points);
    this.sparks = new Puffs(700, { soft: 0.2 }); s.add(this.sparks.points); // hot orange grit off the big hits
    this.chips = new Chips(360); s.add(this.chips.mesh);
    this.chips.host = this; // chips and grit make a sound where they land
    // What the giant comes down on breaks up: the building is cut away behind the giant's face, and lumps of it fly.
    this.cut = new THREE.Plane(new THREE.Vector3(0, 1, 0), 1e9); this.renderer.localClippingEnabled = true;
    this.rubble = new Rubble(900); this.rubble.mat.clippingPlanes = [this.cut]; s.add(this.rubble.mesh); this.crushed = null; this.grindFx = null;
    this.lamp = new THREE.SpotLight(0xffe2bd, 0, 0, 0.42, 0.7, 1.4); s.add(this.lamp, this.lamp.target); // the bike's headlamp: dark until it rides in
    import('./rider.js').then((m) => { // the rider is drawn by its own file; without it the slab just tips over as before
      const r = m.buildRider(); this.seat(r); this.world.add(r.group); this.rider = r;
      try { this.renderer.compile(this.scene, this.camera); } catch { /* it will be built on first sight */ }
      r.group.visible = false;
    }).catch(() => { this.rider = null; });
    this.clock = new THREE.Clock();
    this.resize();
  }
  resize() {
    if (!this.renderer) return;
    const W = this.layer.clientWidth || innerWidth, H = this.layer.clientHeight || innerHeight;
    this.W = W; this.H = H;
    this.renderer.setPixelRatio(Math.min(devicePixelRatio || 1, this.lowRes ? 1 : 1.5));
    this.renderer.setSize(W, H, false);
    this.camera.aspect = W / H;
    this.dust.mat.uniforms.uScale.value = this.sparks.mat.uniforms.uScale.value = H * this.renderer.getPixelRatio();
    if (this.ready && !this.lead) this.fitSlab();
  }

  // ---- build the row from the slide's list
  async load(items, title = '', setting = '') {
    const token = ++this.token;
    this.init(); this.ready = false;
    if ((setting || '') !== (this.setting || '')) { await this.dress(setting); if (token !== this.token) return false; }
    if (this.anim && this.anim.type === 'finale') this.endFinale();
    try { await document.fonts.load("800 90px 'Outfit'"); } catch { /* the fallback font will do */ }
    if (token !== this.token) return false;
    for (const d of this.D) { d.geo.dispose(); d.mat.dispose(); d.labels.forEach((l) => { if (l.material.map) l.material.map.dispose(); l.material.dispose(); l.geometry.dispose(); }); }
    this.row.clear(); this.D = []; this.items = items; this.title = title;
    const N = this.N = items.length, ratio = clamp(Math.pow(30, 1 / Math.max(1, N - 1)), 1.25, 1.5), wide = this.wide;
    // The row: the slab, the little ones growing toward the first named one, then the named ones.
    const plan = leadIn(), step = stride;
    this.F = 1 + LEAD; plan.forEach((z, n) => { z.z = (n - this.F) / LEAD; });
    const set = this.layout && this.layout(N, runIn()); // a setting may lay the named part out itself: [{ h, name, gap }]
    if (set) {
      const top = Math.log(set[set.length - 1].h) || 1;
      for (const z of set) plan.push({ kind: z.name === undefined ? 'fill' : 'item', i: z.name, h: z.h, gap: z.gap, z: Math.log(z.h) / top }); // how deep it sounds goes by its true size
    } else {
      const tall = (i) => Math.pow(ratio, i) * (i === N - 1 && N > 2 ? 1.3 : 1); // the last one is bigger still
      for (let i = 0; i < N; i++) {
        plan.push({ kind: 'item', i, h: tall(i), z: N > 1 ? i / (N - 1) : 1 });
        // Where the row has ground to cover, unnamed ones stand between the named, each a little bigger than the last.
        if (i < N - 1) for (let j = 1; j <= this.fill; j++) { const f = j / (this.fill + 1); plan.push({ kind: 'fill', h: tall(i) * Math.pow(tall(i + 1) / tall(i), f), z: (i + f) / (N - 1) }); }
      }
    }
    this.M = plan.length; this.stops = []; plan.forEach((z, n) => { if (z.kind === 'item') this.stops[z.i] = n; });
    let x = 0;
    plan.forEach((z, n) => {
      const h = z.h, slab = z.kind === 'slab', t = slab ? SLAB_T : h * THICK, w = slab ? (h * 16) / 9 : h * wide;
      const geo = new RoundedBoxGeometry(t, h, w, 3, h * (slab ? 0.006 : 0.022)); geo.translate(-t / 2, h / 2, 0);
      const mat = slab ? new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.7, emissive: 0xffffff, emissiveIntensity: 1, fog: false })
        : new THREE.MeshStandardMaterial({ color: GRAY.clone(), roughness: 0.55, emissive: ORANGE.clone(), emissiveIntensity: 0 });
      const mesh = new THREE.Mesh(geo, mat); mesh.castShadow = mesh.receiveShadow = true;
      const g = new THREE.Group(), seat = this.at(x + t); g.position.set(seat.x, 0, seat.z); g.rotation.y = seat.yaw; g.add(mesh); // the group sits on the edge the domino tips over, square to the row there
      const labels = [];
      const face = (side, tex) => {
        const m = new THREE.Mesh(new THREE.PlaneGeometry(w * 0.94, h * 0.94), new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
        m.position.set(side < 0 ? -t - h * 0.002 : h * 0.002, h / 2, 0); m.rotation.y = (side * Math.PI) / 2; g.add(m); labels.push(m);
      };
      if (z.kind === 'item') {
        face(-1, labelTexture(items[z.i].title, two(z.i + 1), false, wide));
        if (z.i === N - 1) face(1, labelTexture(items[z.i].title, '', true, wide)); // the giant shows its name to the camera as it comes down
      }
      if (slab) { // the slide's own picture goes on the side that faces us
        const m = this.face = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: this.blank(), color: 0xffffff, fog: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
        m.position.set(-t - h * 0.002, h / 2, 0); m.rotation.y = -Math.PI / 2; g.add(m); labels.push(m);
        // The wet mark the squeegee leaves where it lands.
        if (this.smear) { this.smear.geometry.dispose(); this.smear.material.dispose(); }
        const wet = this.smear = new THREE.Mesh(new THREE.PlaneGeometry(0.66 / METRE, 0.5 / METRE), new THREE.MeshBasicMaterial({ map: this.smearTex || (this.smearTex = smearTexture()), transparent: true, depthWrite: false, fog: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }));
        wet.visible = false; wet.renderOrder = 2; m.add(wet);
      }
      this.row.add(g);
      this.D.push({ kind: z.kind, z: z.z, h, t, w, x, px: x + t, g, geo, mat, mesh, labels, theta: 0, tf: slab ? 1.0 : 0.36 * Math.pow(h, 0.42) });
      x += step(z); // (the slab's top edge clips the first little one near its top; after that each stands half its height from the next)
    });
    this.fitSlab();
    this.lims = this.D.map((d, i) => this.limit(i, 0));
    this.survey();
    this.anim = null; this.pending = null; this.lead = null; this.wantStep = null; this.shake = 0;
    this.jump(this.F); this.paint();
    this.warm();
    this.ready = true;
    return true;
  }
  // A setting is a place for the row to stand in: it brings its own ground and buildings, bends the row along a
  // route, and says how big each domino is. If it cannot be loaded the row stands on the bare floor as before.
  async dress(name) {
    if (this.scenery) { this.world.remove(this.scenery); this.scenery = null; }
    this.setting = ''; this.wide = WIDE; this.layout = null; this.fast = 6; this.end = null; this.haze = 1; this.veer = 0.3; this.deep = 0; this.route = null; this.town = null; this.crushed = null; this.floor.visible = true;
    let note = this.layer.querySelector('.dcredit'); if (note) note.remove();
    if (!name || !SETTINGS[name]) return;
    try {
      const m = await SETTINGS[name](); await m.default(this); this.setting = name;
      if (this.credit) { note = document.createElement('div'); note.className = 'dcredit'; note.textContent = this.credit; note.style.cssText = 'position:absolute;right:1.4em;bottom:.9em;font:500 11px Outfit,Arial,sans-serif;letter-spacing:.02em;color:#77797f;pointer-events:none'; this.hud.appendChild(note); }
    }
    catch (e) { console.warn('dominoes: the setting "' + name + '" did not load, so the row stands on the bare floor.', e); this.wide = WIDE; this.layout = null; this.fast = 6; this.end = null; this.haze = 1; this.veer = 0.3; this.deep = 0; this.route = null; this.town = null; this.floor.visible = true; if (this.scenery) { this.world.remove(this.scenery); this.scenery = null; } this.setting = name; }
  }
  blank() { const t = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1); t.colorSpace = THREE.SRGBColorSpace; t.needsUpdate = true; return t; }
  // Draw everything once, unseen: the row, a puff, a spark and a chip. The graphics card builds its programs and
  // takes the label pictures now, so the first hit does not stall the picture while its sound plays on time.
  warm() {
    const last = this.D[this.M - 1], p = [last.px * 0.5, last.h * 0.3, 0];
    this.dust.emit(p, [0, 0, 0], { life: 0.05, a: 0.01 }); this.sparks.emit(p, [0, 0, 0], { life: 0.05, a: 0.01 }); this.chips.emit(p, [0, 0, 0], { size: 0.001, life: 0.05 });
    this.dust.update(0.001, this.camera); this.sparks.update(0.001); this.chips.update(0.001);
    this.place(this.raise({ s: last.h, pos: new THREE.Vector3(last.px, last.h * 1.5, last.h * 3 + 6), target: new THREE.Vector3(last.px, last.h * 0.4, 0), fov: 60, shift: 0, ref: last.px }));
    this.renderer.compile(this.scene, this.camera); this.renderer.render(this.scene, this.camera);
    this.dust.life.fill(0); this.sparks.life.fill(0); this.chips.clear();
  }
  // The slab is the shape of the window, so that face-on it fills the frame as the slide did.
  fitSlab() {
    const d = this.D[0]; if (!d || !this.face) return;
    const hF = d.h * SLAB_FACE, wF = hF * (this.W / this.H), w = wF + d.h * (1 - SLAB_FACE);
    if (this.smear) this.smear.position.set(RIDE.blade * 0.5 * w + 0.02, (this.rider ? this.rider.tip[1] : RIDE.tip[1]) / METRE - d.h / 2 - 0.07, 0.002);
    if (Math.abs(w - d.w) < 1e-4) return;
    d.geo.dispose(); d.geo = new RoundedBoxGeometry(d.t, d.h, w, 3, d.h * 0.006); d.geo.translate(-d.t / 2, d.h / 2, 0); d.mesh.geometry = d.geo; d.w = w;
    this.face.geometry.dispose(); this.face.geometry = new THREE.PlaneGeometry(wF, hF);
  }
  // Face-on to the slab, at the distance where it fills the frame.
  faceOn() {
    const d = this.D[0], dist = (d.h * SLAB_FACE) / (2 * Math.tan((FOV / 2) * DEG)), y = d.h / 2, x = d.x - d.h * 0.002;
    return this.raise({ s: d.h, pos: new THREE.Vector3(x - dist, y, 0), target: new THREE.Vector3(x, y, 0), fov: FOV, shift: 0, ref: x });
  }
  // ---- the rider
  // Sizes the rider's model for the row, and finds where their squeegee blade is at full stretch.
  seat(r) {
    let tip = RIDE.tip;
    try { r.pose({ swing: 1 }); r.group.updateMatrixWorld(true); const v = r.parts.squeegeeTip.getWorldPosition(new THREE.Vector3()); r.group.worldToLocal(v); if (isFinite(v.x + v.y + v.z) && v.z < -0.3) tip = v.toArray(); } catch { /* the usual place will do */ }
    r.tip = tip; r.group.scale.setScalar(1 / METRE); r.group.visible = false; r.pose({ swing: 0 });
  }
  // How far along the row the rider's back wheel is (metres past the slab's face) at `t` seconds after the hit, and how fast.
  rode(t) {
    const { v0, acc, vmax } = RIDE, tv = (vmax - v0) / acc, x0 = -(this.rider ? this.rider.tip[0] : RIDE.tip[0]) - 0.03;
    return [x0 + (t < 0 ? v0 * t : t < tv ? v0 * t + 0.5 * acc * t * t : v0 * tv + 0.5 * acc * tv * tv + vmax * (t - tv)), t < 0 ? v0 : Math.min(vmax, v0 + acc * t)];
  }
  // How hard the engine is turning, 0 to 1, at time `t` from the hit. Coming in: a steady throttle with two blips of the
  // wrist. Riding off: flat out through three gears, the note dropping at each change.
  revs(t, vel) {
    if (t < 0) { const b = (c, w) => Math.exp(-Math.pow((t - c) / w, 2)); return 0.3 + 0.4 * b(-1.22, 0.1) + 0.5 * b(-0.74, 0.11) + 0.12 * clamp(1 + t / 0.2); }
    const G = [RIDE.v0, 8.4, 11.8, RIDE.vmax + 0.6]; let i = 0; while (i < 2 && vel >= G[i + 1]) i++;
    return clamp(0.52 + 0.46 * (vel - G[i]) / (G[i + 1] - G[i]) + 0.012 * Math.sin(31 * t));
  }
  beside(xm) { const d = this.D[0], tz = this.rider ? this.rider.tip[2] : RIDE.tip[2]; return RIDE.blade * 0.5 * d.w * METRE - tz + this.veer * Math.max(0, xm - 1.5); } // metres to the right of the row
  // The camera for the ride at time `q`. Before the hit it faces the slide and draws back a little, so the squeegee
  // is seen coming in from the right. After it, it turns to follow the rider up the road, and trails off behind them.
  chase(q) {
    const d = this.D[0], x = d.x, t = q - HIT, M = 1 / METRE, A = this.faceOn();
    const back = ease(clamp((q - 0.2) / (HIT - 0.55))), e = ease(clamp(t / 0.85)), [xm] = this.rode(Math.max(0, t)), [x0] = this.rode(0);
    const far = Math.max(2, (this.D[this.F].px - x) * METRE - 2.5), go = far * (1 - Math.exp(-0.55 * (xm - x0) / far)), z = this.beside(xm); // (it never runs past the first named domino)
    const B = { s: d.h, fov: lerp(34, 37, e), shift: 0, ref: x,
      pos: new THREE.Vector3(x + (-2.75 + go) * M, lerp(0.6, 1.55, e) * M, lerp(-0.1, 0.55, e) * M),
      target: new THREE.Vector3(x + lerp(0.15, xm + 1.2, e) * M, lerp(0.48, 1.25, e) * M, lerp(0.2, 0.8 * z, e) * M) };
    this.raise(B);
    return this.blend(A, B, back);
  }
  // Where the rider is at time `q` on the ride's clock, and how they sit. Everything is a plain function of `q`,
  // so running the clock backward plays the ride backward.
  ride(dt) {
    const R = this.rider; if (!R) return;
    const q = this.rq, fin = this.anim && this.anim.type === 'finale';
    if (q == null || fin || !this.D.length) { R.group.visible = false; this.lamp.intensity = 0; if (this.motor) { this.motor.stop(); this.motor = null; } return; }
    const t = q - HIT, [xm, vel] = this.rode(t), zm = this.beside(xm);
    const f = this.at(this.D[0].px + xm / METRE), g = R.group, yaw = Math.atan(this.veer) * clamp((xm - 1.5) / 2);
    g.visible = xm < 140; g.position.set(f.x - (zm / METRE) * f.tz, 0, f.z + (zm / METRE) * f.tx); g.rotation.y = f.yaw - yaw;
    // The arm winds up as they come level with us, lands the blade on the slide at t = 0, pushes through, and comes home.
    const up = ease(clamp((t - 0.12) / 0.6)), swing = t < -0.5 ? 0 : t < -0.14 ? 0.5 * ease((t + 0.5) / 0.36) : t < 0 ? 0.5 + 0.5 * Math.pow((t + 0.14) / 0.14, 2) : 1 - 0.5 * ease(clamp(t / 0.14)); // (it springs back off the slide, and is held up for the ride away)
    R.pose({
      spin: xm / (R.size && R.size.wheelRadius ? R.size.wheelRadius : 0.33), wind: clamp(0.12 + vel / 16), time: q, wheelie: up * (0.86 + 0.05 * Math.sin(2.6 * t)), lean: 0.03 * Math.sin(1.7 * q) - 0.06 * swing * (1 - up),
      steer: 0.04 * Math.sin(2.3 * q) * (1 - up), suspension: -0.9 * Math.sin(Math.PI * clamp((t - 0.05) / 0.4)) + 0.08 * Math.sin(9 * q) * (1 - up),
      swing, look: 0.6 * clamp(1 + t / 0.7) * clamp(1 - t / 0.3), throttle: t < 0 ? 0.35 : 0.55 + 0.45 * up,
    });
    // The headlamp, and the engine: nearer is louder, and its note drops as it passes us.
    const L = this.lamp, C = this.camera.position, tilt = 0.86 * up, hx = g.position.x + f.tx * 0.9 * Math.cos(tilt), hz = g.position.z + f.tz * 0.9 * Math.cos(tilt), hy = (0.95 + 1.35 * Math.sin(tilt)) / METRE;
    L.intensity = g.visible ? 22 : 0; L.distance = 24; L.position.set(hx, hy, hz); L.target.position.set(hx + f.tx * 6 * Math.cos(tilt), hy - 0.45 + 6 * Math.sin(tilt), hz + f.tz * 6 * Math.cos(tilt));
    if (this.sfx && this.sfx.motor) {
      if (!this.motor || !this.motor.alive()) this.motor = this.sfx.motor();
      if (this.motor) {
        const dx = g.position.x - C.x, dz = g.position.z - C.z, flat = Math.max(0.3, Math.hypot(dx, dz)), dist = Math.max(0.8, Math.hypot(dx, dz, C.y - 0.6)) * METRE, dir = this.rd !== undefined && q < this.rd ? -1 : 1;
        const away = (dir * vel * (dx * f.tx + dz * f.tz)) / flat; // metres a second it is leaving us at
        const right = this.v3 || (this.v3 = new THREE.Vector3()); right.setFromMatrixColumn(this.camera.matrixWorld, 0);
        this.motor.set({ rev: this.revs(t, vel), vol: g.visible ? Math.pow(clamp(3 / dist), 0.7) * clamp((140 - xm) / 30) * (t < 0 ? 1 : 1 - 0.55 * Math.exp(-Math.pow(t / 0.13, 2))) : 0, /* it gives way to the slap for a moment */ pan: clamp((dx * right.x + dz * right.z) / flat, -1, 1), shift: 343 / (343 + clamp(away, -40, 40)) });
      }
    }
    this.rd = q;
    if (this.smear) this.smear.visible = t >= 0 || this.k > 0 || this.th > 0; // the wet mark is there from the moment the blade lands
  }
  // Water off the blade as it lands.
  splash() {
    const R = this.rider, d = this.D[0]; if (!R) return;
    const f = this.at(d.px), z = RIDE.blade * 0.5 * d.w, y = R.tip[1] / METRE, P = (dz, dy) => [f.x - 0.02 * f.tx - (z + dz) * f.tz, y + dy, f.z - 0.02 * f.tz + (z + dz) * f.tx];
    for (let i = 0; i < 46; i++) {
      const a = rnd(6.283), sp = rnd(0.5, 2.6), back = rnd(0.2, 1.6);
      const v = [-back * f.tx - Math.cos(a) * sp * f.tz, Math.sin(a) * sp * 0.8 + 0.5, -back * f.tz + Math.cos(a) * sp * f.tx];
      this.sparks.emit(P(rnd(-0.2, 0.2), rnd(-0.03, 0.03)), v, { life: rnd(0.35, 0.8), s0: rnd(0.012, 0.03), s1: 0.006, a: 0.9, color: Math.random() < 0.5 ? [0.72, 0.86, 1] : [0.95, 0.98, 1], drag: 1.2, grav: -5 });
    }
  }
  // u = 0: the slab glows pure white, as the slide did. u = 1: it is one more thing lying in the dark.
  slabLook(u) {
    const d = this.D[0]; if (!d) return;
    d.mat.emissiveIntensity = lerp(1, 0.02, u); d.mat.color.setScalar(lerp(1, 0.3, u)); this.face.material.color.setScalar(lerp(1, 0.3, u));
    this.layer.style.setProperty('--vig', u.toFixed(3));
  }

  // ---- how far domino j can tip before it touches the one in front, which itself leans by `next`
  limit(j, next) {
    const a = this.D[j], b = this.D[j + 1];
    if (!b) return 90 * DEG;
    const dx = b.px - a.px, cb = Math.cos(next), sb = Math.sin(next);
    const bx = dx - b.t * cb, by = b.t * sb; // the back bottom corner of the one in front, lifted as it tips
    const hits = (th) => {
      const s = Math.sin(th), c = Math.cos(th);
      const px = a.h * s - dx, py = a.h * c;                     // a's top front corner, seen from b's tipping edge
      const lx = px * cb - py * sb, ly = px * sb + py * cb;      // ... in b's own frame
      if (lx > -b.t && lx < 0 && ly > 0 && ly < b.h) return true;
      const qx = bx * c - by * s, qy = bx * s + by * c;          // b's lifted corner in a's own frame
      return qx > -a.t && qx < 0 && qy > 0 && qy < a.h;
    };
    let lo = 0, hi = 90 * DEG;
    for (let th = 1 * DEG; th <= 90 * DEG; th += 1 * DEG) { if (hits(th)) { hi = th; break; } lo = th; }
    if (lo >= 89.5 * DEG) return 90 * DEG;
    for (let i = 0; i < 12; i++) { const m = (lo + hi) / 2; if (hits(m)) hi = m; else lo = m; }
    return lo;
  }
  // Resting angles when domino k is the one standing next: everything before it lies on its neighbour.
  rest(k) { const th = new Array(this.M).fill(0); for (let j = k - 1; j >= 0; j--) th[j] = this.limit(j, th[j + 1]); return th; }
  pose(th) { th.forEach((v, i) => { this.D[i].theta = v; this.D[i].g.rotation.z = -v; }); }
  fallTime(k) { return this.D[k].tf; }
  upTime(k) { return 0.28 + 0.3 * this.fallTime(k); }

  // ---- stepping
  // `cur` is where the clicks say we should be. `k` is the domino in play right now: everything before it
  // lies fallen, everything after it stands, and it leans by `th` and turns at `om`. Clicks only move `cur`;
  // the row chases it, so a click mid-move bends the motion instead of restarting it.
  // Indexes here count the whole row. `F` is the first named domino, so slide step n is index F + n.
  // 0 for the first named one, 1 for the giant; below 0 for the little ones (-1 the smallest). Sets how deep a sound is.
  size(k) { const d = this.D[clamp(k, 0, this.M - 1)]; return d ? d.z : 0; }
  named(k) { let n = -1; for (const s of this.stops) if (s <= k) n++; return n; } // which named one index k is, or follows
  quiet() { if (this.air && this.sfx) this.sfx.hush(this.air.s); this.air = null; if (this.breeze && this.breeze.alive()) this.breeze.set(0, 300); }
  jump(k) { this.rq = null; this.quiet(); this.sent.clear(); this.slabDown = k > 0; this.peak = 0; this.cur = this.k = k; this.th = 0; this.om = 0; this.speed = 1; this.view = k; this.vv = 0; this.bounce = null; this.lit = k; this.pose(this.rest(k)); this.slabLook(k > 0 ? 1 : 0); }
  setStep(step, instant = false) {
    const a = this.anim;
    if (!this.ready || this.pending) return;
    if (a && a.type === 'finale') { if (a.rev && !instant) this.wantStep = step; return; } // it will step back once the giant is up
    const k = this.stops[clamp(step, 0, this.N - 1)];
    if (instant) { this.lead = null; this.jump(k); this.paint(); return; }
    if (this.lead || k === this.cur) return;
    this.cur = k;
    if (k > this.k) this.push();
  }
  push(by = 1) { const kick = (by * KICK) / this.fallTime(this.k); if (this.om < kick) this.om = Math.min(kick, this.om + kick); } // a click is a push
  setFace(snap) {
    const m = this.face.material; if (m.map) m.map.dispose();
    if (snap) { const t = new THREE.CanvasTexture(snap); t.colorSpace = THREE.SRGBColorSpace; t.generateMipmaps = false; t.minFilter = THREE.LinearFilter; t.anisotropy = 8; m.map = t; }
    else m.map = this.blank();
    this.renderer.initTexture(m.map); // hand it to the graphics card now, before anything moves
  }
  // The way in. `snap` is a picture of the slide we are leaving, to put on the slab.
  // While `lead` is set the camera is somewhere between face-on to the slab and its usual place at the side,
  // set by how far the wave has run. So the way in and the way out are one move, and it can turn round at any point.
  enter(snap) {
    if (!this.ready) return;
    if (this.visible && this.lead) { // turned round on the way out: if the rider had backed up past the slab, they come at it again
      const L = this.lead; L.dir = 1;
      if (this.rider && this.rq != null && this.rq < HIT && this.k === 0 && this.th === 0) { L.pushed = false; return; }
      L.pushed = true; this.cur = this.F; this.push(1.5); return;
    }
    this.layer.style.display = 'block'; this.resize(); this.fitSlab(); this.setFace(snap);
    this.hud.style.transition = 'none'; this.jump(0); this.paint(); void this.hud.offsetWidth; this.hud.style.transition = ''; // the words wait, unseen, until the wave reaches the first named one
    this.lead = { dir: 1, t: 0, pushed: false, u: 0 }; this.rush = false; this.rq = 0;
    this.show(true); this.frame(); // draw before the page next paints, so the slide never blinks
  }
  // The way out, backward: everything stands up again, down to the slab, and we end face-on to it,
  // looking at what is by then the slide underneath. `snap` is a picture of that slide.
  leave(snap) {
    const a = this.anim;
    if (!this.ready || !this.visible || (a && a.type === 'finale' && !a.rev)) { this.hide(); return; }
    if (a) this.endRise(a);
    if (this.pending) { const p = this.pending; this.pending = null; if (p.onDone) p.onDone(); }
    this.fitSlab(); this.setFace(snap); this.wantStep = null;
    this.lead = { dir: -1, t: 9, pushed: true, u: this.lead ? this.lead.u : 1 }; this.rush = false; this.cur = 0;
    if (this.rq == null) this.rq = HIT + RUN * (this.k + this.th / this.lims[this.k]); // the rider is somewhere up the road; they will back down it as the row stands up
  }
  hurry() { if (this.lead) this.rush = true; } // a click on the way in or out speeds it up
  atRest() { return this.k === this.cur && this.th === 0 && this.om === 0; }
  get step() { return this.cur < this.F ? this.cur - this.F : this.named(this.cur); }
  // How many seconds early a sound must be sent to be heard with the picture: the output's own delay, less the
  // screen's, plus whatever the presenter has dialled in by ear. Below zero means sounds are held back instead.
  early() { return Math.max(0, (this.lagOf ? this.lagOf() : 0) - 0.03) + this.trim; }
  // The hits that will come in the next `T` seconds if no one clicks: [seconds from now, the one that lands].
  ahead(T) {
    let k = this.k, th = this.th, om = this.om, t = 0; const g = this.cur, out = [], h = 0.004, end = T * this.speed;
    while (t < end && g > k) {
      const tf = this.fallTime(k); let acc = (FALL * (th + LEAN)) / (tf * tf); if (om < 0) acc -= (CATCH * om) / tf;
      om += acc * h; th += om * h; t += h; if (th < 0) { th = 0; if (om < 0) om = 0; }
      if (th >= this.lims[k]) { out.push([t / this.speed, k]); k++; th = 0; om = this.pending ? 0 : (g > k ? CARRY : ROCK) / this.fallTime(k); }
    }
    return out;
  }
  // Send the knock for any hit that is now closer than the sound's delay, so the two arrive together.
  foretell() {
    const L = this.early(); if (!this.sfx || L < 0.015 || this.cur <= this.k) return;
    for (const [t, k] of this.ahead(L)) if (!this.sent.has(k)) { this.sent.add(k); this.sfx.clack(this.size(k + 1), Math.max(0, t - L)); }
  }
  // The air: louder and higher the faster the one in play is turning, silent when nothing moves.
  blow(rate, size) {
    if (!this.sfx) return;
    if (this.breeze && !this.breeze.alive()) this.breeze = null;
    if (!this.breeze) { if (rate <= 0) return; this.breeze = this.sfx.wind(); if (!this.breeze) return; }
    const big = Math.max(0, size), r = clamp(rate);
    this.breeze.set(Math.pow(r, 1.4) * (size < 0 ? 0.05 : 0.09 + 0.2 * big), (size < 0 ? 900 : 620 / (1 + 1.7 * big)) * (0.6 + 1.1 * r));
  }
  onHit(k) {
    const a = this.D[k], z = this.size(k + 1), big = Math.max(0, z), s = Math.sin(a.theta), c = Math.cos(a.theta);
    this.lit = this.k; this.paint();
    if (this.sfx && !this.sent.delete(k)) this.sfx.clack(z); // (unless its sound was sent ahead)
    this.shake = Math.max(this.shake, z < 0 ? 0.004 : 0.008 + 0.034 * big * big);
    const life = 0.5 + 0.3 * Math.sqrt(a.h), n = z < 0 ? 5 : Math.round(16 + 30 * big);
    const fr = this.route && this.at(a.px); // (where the row bends, what is worked out beside a straight row is moved to its real place)
    const P = (p) => { if (fr) { const dx = p[0] - a.px, dz = p[2]; p[0] = fr.x + dx * fr.tx - dz * fr.tz; p[2] = fr.z + dx * fr.tz + dz * fr.tx; } return p; };
    const V = (v) => { if (fr) { const x = v[0], w = v[2]; v[0] = x * fr.tx - w * fr.tz; v[2] = x * fr.tz + w * fr.tx; } return v; };
    for (let i = 0; i < n; i++) { // a puff where they meet, and a scuff at the foot
      const foot = i % 3 === 2, p = foot ? [a.px + rnd(-0.1, 0.1) * a.h, 0.02 * a.h, rnd(-0.5, 0.5) * a.w] : [a.px + a.h * s, a.h * c, rnd(-0.5, 0.5) * a.w];
      this.dust.emit(P(p), V([rnd(-0.5, 0.5) * a.h, rnd(0.1, 0.8) * a.h, rnd(-0.6, 0.6) * a.h]), { life: rnd(0.9, 1.8) * life, s0: 0.12 * a.h, s1: rnd(0.5, 1.0) * a.h, a: rnd(0.2, 0.36), color: [0.78, 0.74, 0.7], drag: 2.2, grav: (foot ? 0.04 : 0.12) * a.h });
    }
    if (z < 0) return;
    // Where the edge struck, both dominoes chip. Fine grit sprays out, and flakes of the two break off: mostly small,
    // thrown forward and out to the sides, a few big ones dropping almost straight down.
    const top = [a.px + a.h * s, a.h * c], g = 2.2 * Math.sqrt(a.h) * a.h * 0.9, b = this.D[k + 1];
    const tone = (d) => (this.tmp || (this.tmp = new THREE.Color())).copy(d === b ? ORANGE : d.mat.color).multiplyScalar(0.95); // (the one struck is turning orange as it chips)
    for (let i = 0; i < 8 + 40 * big; i++) { const col = tone(i % 2 ? a : b);
      this.sparks.emit(P([top[0], top[1] - rnd(0, 0.03) * a.h, rnd(-0.5, 0.5) * a.w]), V([rnd(-0.4, 1) * a.h, rnd(-0.3, 1.1) * a.h, rnd(-0.9, 0.9) * a.h]), { life: rnd(0.5, 1.1) * life, s0: rnd(0.008, 0.02) * a.h, s1: 0.006 * a.h, a: 1, color: [col.r, col.g, col.b], drag: 0.7, grav: -g }); }
    for (let i = 0; i < 10 + 40 * big; i++) {
      const zz = rnd(-0.5, 0.5), size = a.h * (0.04 + 0.2 * Math.pow(Math.random(), 2.6)), heavy = size / (0.24 * a.h), sp = (1.3 - heavy) * rnd(0.7, 1.9) * a.h;
      this.chips.emit(P([top[0] + rnd(-0.01, 0.02) * a.h, top[1] - rnd(0, 0.06) * a.h, zz * a.w]), V([rnd(-0.35, 0.8) * sp, rnd(-0.1, 1) * sp, (zz * 1.6 + rnd(-0.45, 0.45)) * sp]),
        { size, life: rnd(2.6, 4.6), color: tone(Math.random() < 0.5 ? a : b), grav: g, spin: rnd(5, 15) / Math.sqrt(a.h) });
    }
  }

  // ---- the finale: the camera swings round in front of the giant, and it comes down on top of us
  finale({ onImpact, onDone } = {}) {
    const a = this.anim;
    if (a && a.type === 'finale' && a.rev) { a.rev = false; a.onImpact = onImpact; a.onDone = onDone; a.released = false; this.wantStep = null; this.roar(Math.max(0, a.t)); return; } // it was rising: down it comes again
    if (!this.ready || this.pending || (a && a.type === 'finale')) return;
    this.cur = this.M - 1;
    if (!this.atRest()) { this.pending = { onImpact, onDone }; return; } // let the row finish first; it hurries
    this.begin({ onImpact, onDone });
  }
  // The sounds of the fall, picked up `t` seconds into it.
  roar(t = 0) {
    if (!this.sfx) return;
    this.sfx.hush(this.fx); this.sfx.rumble(Math.max(0.6, 4.2 - t));
    this.fx = [...(t < 1.2 ? this.sfx.swing(1.7 - t) : []), ...this.sfx.loom(Math.max(0, 1.3 - t), Math.max(0.3, 2.45 - Math.max(0, t - 1.3)))];
  }
  // Where the camera ends up for the fall: in front of the giant, low, a little to one side. A setting may say where.
  ending() { const H = this.D[this.M - 1].h, E = this.end || {}; return { r: (E.r === undefined ? 0.8 : E.r) * H, az: E.az === undefined ? 0.11 : E.az, y: E.y === undefined ? 0.085 * H : E.y, swing: E.swing || 1.7, aim: (E.aim === undefined ? 0.6 : E.aim) * H }; }
  touch() { const e = this.ending(); return 90 * DEG - Math.atan2(e.y, e.r * Math.cos(e.az)) - 2.5 * DEG; } // the lean at which the giant meets the camera
  // Back, before it lands: the giant lifts and the camera swings home. Returns false if there was nothing to undo.
  unfall() {
    const a = this.anim;
    if (this.pending) { const p = this.pending; this.pending = null; if (p.onDone) p.onDone(); return true; }
    if (!a || a.type !== 'finale' || a.impact || a.rev) return false;
    a.rev = true; a.t = Math.min(a.t, 1.3 + 2.6 * Math.pow(this.touch() / (90 * DEG), 0.4));
    if (this.sfx) { this.sfx.hush(this.fx, 0.12); this.fx = this.sfx.swing(1.2); }
    return true;
  }
  again() { const a = this.anim; if (!a || a.type !== 'finale' || !a.rev) return false; a.rev = false; this.wantStep = null; this.roar(Math.max(0, a.t)); return true; }
  // Back from the slide after the crash: start with the giant on top of us, in the dark, and run the fall backward.
  rise() {
    if (!this.ready) return;
    this.lead = null; this.pending = null; this.jump(this.M - 1); this.paint();
    const G = this.D[this.M - 1], v = this.rowFrame(this.view), rel = v.pos.clone().sub(new THREE.Vector3(G.px, 0, 0));
    this.anim = { type: 'finale', rev: true, released: true, impact: false, hold: 0.4, t: 1.3 + 2.6 * Math.pow(this.touch() / (90 * DEG), 0.4), from: { r: Math.hypot(rel.x, rel.z), az: Math.atan2(rel.z, rel.x), y: rel.y, target: v.target.clone() }, base: this.rest(this.cur) };
    this.hud.style.opacity = 0; this.black.style.transition = 'none'; this.black.style.opacity = 0;
    this.world.visible = false; this.layer.classList.add('clear'); // the slide shows through while the dark comes down over it
    if (this.sfx) { this.sfx.rumble(2.2); this.fx = this.sfx.swing(2); }
    this.show(true); this.frame();
  }
  endRise(a) {
    this.anim = null; this.hud.style.opacity = ''; this.black.style.opacity = 0; this.front.intensity = 0; this.world.visible = true; this.layer.classList.remove('clear'); this.uncrumble();
    this.pose(a.base);
    if (!a.released) { a.released = true; if (a.onDone) a.onDone(); }
    if (this.wantStep != null) { const w = this.wantStep; this.wantStep = null; this.setStep(w); }
  }
  begin({ onImpact, onDone, skip } = {}) {
    this.pending = null; this.bounce = null; this.vv = 0; this.lead = null;
    const G = this.D[this.M - 1], v = this.rowFrame(this.view);
    const rel = v.pos.clone().sub(new THREE.Vector3(G.px, 0, 0));
    this.anim = { type: 'finale', t: 0, impact: false, onImpact, onDone, from: { r: Math.hypot(rel.x, rel.z), az: Math.atan2(rel.z, rel.x), y: rel.y, target: v.target.clone() }, base: this.rest(this.cur) };
    this.hud.style.opacity = 0; this.black.style.transition = 'none';
    this.quiet(); this.roar(0);
    if (skip) this.anim.t = 99;
  }
  skip() { const a = this.anim; if (a && a.type === 'finale' && !a.impact && !a.rev && a.t > 0.6) a.t = 99; } // a stray fast click must not skip the fall
  impact(a) {
    a.impact = true; a.t = 0;
    const cam = this.camera, H = this.D[this.M - 1].h, s = H * 0.12;
    const F = new THREE.Vector3(), R = new THREE.Vector3(), U = new THREE.Vector3(); cam.matrixWorld.extractBasis(R, U, F); F.negate();
    this.world.visible = false; this.scene.fog.density = 0; this.layer.classList.add('clear', 'shake');
    this.black.style.transition = 'none'; this.black.style.opacity = 1;
    this.lowRes = true; this.resize(); this.chips.floor = false; this.sparks.life.fill(0); this.rubble.clear(); if (this.grindFx) { this.grindFx.stop(); this.grindFx = null; }
    const at = (f, r, u) => cam.position.clone().addScaledVector(F, f * s).addScaledVector(R, r * s).addScaledVector(U, u * s);
    const out = (f, r, u) => R.clone().multiplyScalar(r * s).addScaledVector(U, u * s).addScaledVector(F, f * s);
    for (let i = 0; i < 170; i++) { // dust rolls out past the camera
      const tone = Math.random(), col = tone < 0.2 ? [0.86, 0.5, 0.2] : tone < 0.6 ? [0.3, 0.29, 0.28] : [0.5, 0.48, 0.46];
      this.dust.emit(at(rnd(2.5, 10), rnd(-7, 7), rnd(-4, 2.5)).toArray(), out(rnd(-2.5, 1), rnd(-3.5, 3.5), rnd(0.4, 4.5)).toArray(), { life: rnd(1.3, 2.8), s0: rnd(1.2, 2) * s, s1: rnd(3, 5.5) * s, a: rnd(0.3, 0.6), color: col, drag: 1.3, grav: 0.4 * s });
    }
    for (let i = 0; i < 420; i++) { // hot grit bursts outward from where it struck
      const ang = rnd(6.283), sp = rnd(2, 15) * (Math.random() < 0.25 ? 1.6 : 1), hot = Math.random();
      this.sparks.emit(at(rnd(3, 6), Math.cos(ang) * rnd(0.3, 2.5), Math.sin(ang) * rnd(0.3, 2) - 0.6).toArray(), out(rnd(-3, 0.5), Math.cos(ang) * sp, Math.sin(ang) * sp * 0.8 + 2).toArray(),
        { life: rnd(0.8, 2.5), s0: rnd(0.03, 0.1) * s, s1: 0.015 * s, a: rnd(0.8, 1), color: hot < 0.55 ? [1, 0.55, 0.16] : hot < 0.85 ? [0.96, 0.46, 0.09] : [1, 0.8, 0.5], drag: rnd(0.5, 1.1), grav: -rnd(4, 9) * s });
    }
    for (let i = 0; i < 150; i++) { // and chips of it tumble past us
      const ang = rnd(6.283), sp = rnd(1.4, 8), tone = Math.random();
      this.chips.emit(at(rnd(2.5, 9), Math.cos(ang) * rnd(0.4, 4), Math.sin(ang) * rnd(0.3, 2.6) - 0.5).toArray(), out(rnd(-4.5, -0.3), Math.cos(ang) * sp, Math.sin(ang) * sp * 0.75 + 3.2).toArray(),
        { size: rnd(0.25, 0.95) * s, life: rnd(1.8, 3), color: tone < 0.55 ? ORANGE : tone < 0.75 ? ORANGE_DEEP : tone < 0.9 ? GRAY : BG, grav: rnd(5.5, 9.5) * s, spin: rnd(3, 9) });
    }
    this.blow(0, 1);
    if (this.sfx && !a.boomed) { this.sfx.hush(this.fx, 0.05); this.fx = null; this.sfx.boom(); }
    if (a.onImpact) a.onImpact();
    requestAnimationFrame(() => requestAnimationFrame(() => { this.black.style.transition = 'opacity .9s ease-out'; this.black.style.opacity = 0; }));
  }
  // Put everything the finale changed back as it was.
  reset() {
    const a = this.anim; this.anim = null;
    this.layer.classList.remove('clear', 'shake'); this.world.visible = true; this.lowRes = false; this.black.style.opacity = 0; this.hud.style.opacity = '';
    this.front.intensity = 0; this.dust.life.fill(0); this.sparks.life.fill(0); this.chips.clear(); this.chips.floor = true; this.uncrumble();
    if (this.sfx && this.fx) { this.sfx.hush(this.fx); this.fx = null; }
    if (a && a.type === 'finale' && !a.released) { a.released = true; if (a.onDone) a.onDone(); }
  }
  endFinale() {
    this.reset(); this.stop(); this.visible = false;
    this.layer.style.display = 'none'; this.layer.classList.remove('on', 'snap');
    this.resize(); this.jump(this.M - 1);
  }

  // ---- camera
  // Views are worked out beside a straight row (`rowFrame`), then moved to where the row really runs (`raise`).
  rowFrame(v) {
    const i = clamp(Math.floor(v), 0, this.M - 1), j = Math.min(this.M - 1, i + 1), f = v - i, a = this.D[i], b = this.D[j];
    const s = a.h * Math.pow(b.h / a.h, f), px = lerp(a.px, b.px, f), az = AZ + 0.045 * Math.sin(this.time * 0.23);
    const near = this.N > 1 ? this.stops[this.N - 2] : this.M - 2; // the named one before the giant
    const g = ease(clamp((v - near) / (this.M - 1 - near))), el = lerp(EL, 12 * DEG, g); // for the giant: closer and lower, so it towers
    const target = new THREE.Vector3(px + lerp(0.38, 0.12, g) * s, lerp(0.62, 0.56, g) * s, 0);
    const dir = new THREE.Vector3(Math.cos(az) * Math.cos(el), Math.sin(el), Math.sin(az) * Math.cos(el));
    return { s, target, pos: target.clone().addScaledVector(dir, lerp(DIST, 3.5, g) * s), fov: FOV, shift: SHIFT, ref: px };
  }
  frameFor(v) { return this.raise(this.rowFrame(v)); }
  raise(v) { if (this.route) { this.lift(v.pos, v.ref); this.lift(v.target, v.ref); if (v.light) this.lift(v.light, v.ref); } return v; }

  // ---- the route
  // The row is laid out by distance run along a line. With no route that line is straight, along x. With one it
  // bends with the streets: `at(s)` gives the place and heading that far along, and `lift` takes a point worked
  // out beside a straight row, near distance `ref`, to where it belongs beside the bent one.
  setRoute(pts, round = 2) {
    if (!pts || pts.length < 2) { this.route = null; return; }
    const P = pts.map((p) => new THREE.Vector2(p.x, p.z)), line = [P[0].clone()];
    const add = (q) => { if (q.distanceTo(line[line.length - 1]) > 1e-6) line.push(q); };
    for (let i = 1; i < P.length - 1; i++) { // each corner is rounded off, so the heading turns smoothly
      const a = P[i - 1], v = P[i], b = P[i + 1], r = Math.min(pts[i].r || round, a.distanceTo(v) * 0.45, b.distanceTo(v) * 0.45);
      const p0 = v.clone().add(a.clone().sub(v).setLength(r)), p1 = v.clone().add(b.clone().sub(v).setLength(r));
      for (let j = 0; j <= 24; j++) { const t = j / 24; add(p0.clone().multiplyScalar((1 - t) * (1 - t)).addScaledVector(v, 2 * t * (1 - t)).addScaledVector(p1, t * t)); }
    }
    add(P[P.length - 1].clone());
    const s = [0], seg = []; for (let i = 1; i < line.length; i++) { s.push(s[i - 1] + line[i].distanceTo(line[i - 1])); seg.push(line[i].clone().sub(line[i - 1]).normalize()); }
    const tan = line.map((_, i) => (i === 0 ? seg[0] : i === line.length - 1 ? seg[i - 1] : seg[i - 1].clone().add(seg[i]).normalize()));
    this.route = { line, s, tan, len: s[s.length - 1] };
  }
  at(s) {
    const R = this.route; if (!R) return { x: s, z: 0, tx: 1, tz: 0, yaw: 0 };
    let i = 0; const n = R.s.length;
    if (s >= R.len) i = n - 2; else if (s > 0) { let lo = 0, hi = n - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (R.s[m] <= s) lo = m; else hi = m; } i = lo; }
    const a = R.line[i], b = R.line[i + 1], f = (s - R.s[i]) / (R.s[i + 1] - R.s[i]), ff = clamp(f); // (past either end it runs on straight)
    let tx = lerp(R.tan[i].x, R.tan[i + 1].x, ff), tz = lerp(R.tan[i].y, R.tan[i + 1].y, ff); const m = Math.hypot(tx, tz) || 1; tx /= m; tz /= m;
    let o = 0; // the row may also step to one side of its line: `off` is a list of [distance run, how far aside]
    if (R.off && R.off.length) { const O = R.off; let j = 0; while (j < O.length - 1 && O[j + 1][0] <= s) j++; const p = O[j], q = O[Math.min(O.length - 1, j + 1)]; o = q[0] > p[0] ? lerp(p[1], q[1], clamp((s - p[0]) / (q[0] - p[0]))) : p[1]; }
    return { x: a.x + (b.x - a.x) * f - o * tz, z: a.y + (b.y - a.y) * f + o * tx, tx, tz, yaw: Math.atan2(-tz, tx) };
  }

  // ---- the town
  // Buildings the row runs among: [{ mesh, h, pts: [x, z, ...], keep }], in the row's own units. One that stands where a
  // domino stands is taken away. One a domino falls across is pressed flat under it, and stands again if the fall is undone.
  // One that comes between the camera and the action sinks out of the way.
  setTown(list) {
    this.town = list && list.length ? list : null; if (!this.town) return;
    for (const b of this.town) {
      let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9; const P = b.pts;
      for (let i = 0; i < P.length; i += 2) { x0 = Math.min(x0, P[i]); x1 = Math.max(x1, P[i]); z0 = Math.min(z0, P[i + 1]); z1 = Math.max(z1, P[i + 1]); }
      Object.assign(b, { x0, x1, z0, z1, cx: (x0 + x1) / 2, cz: (z0 + z1) / 2, rad: Math.hypot(x1 - x0, z1 - z0) / 2, press: [], gone: false, hide: 0, held: 0 });
    }
  }
  survey() {
    const T = this.town; if (!T) return;
    const inside = (P, x, z) => { let c = false; for (let i = 0, j = P.length - 2; i < P.length; j = i, i += 2) if ((P[i + 1] > z) !== (P[j + 1] > z) && x < ((P[j] - P[i]) * (z - P[i + 1])) / (P[j + 1] - P[i + 1]) + P[i]) c = !c; return c; };
    for (const b of T) { b.press = []; b.gone = false; b.crush = null; }
    this.D.forEach((d, i) => {
      if (d.kind === 'slab') return;
      const f = this.at(d.px), top = i === this.M - 1 ? 88 * DEG : this.lims[i], reach = d.h * Math.sin(top), half = d.w / 2, m = Math.min(0.02 * d.h, 0.12);
      for (const b of T) {
        if (Math.hypot(b.cx - f.x, b.cz - f.z) > b.rad + d.h + d.w || (b.y0 && d.h < b.y0)) continue; // (it may pass under a bridge)
        const P = b.pts; let stand = false, near = Infinity, far = 0;
        const see = (x, z) => { const rx = x - f.x, rz = z - f.z, dx = rx * f.tx + rz * f.tz, dz = -rx * f.tz + rz * f.tx; if (Math.abs(dz) > half + m) return; if (dx > -d.t - m && dx < m) stand = true; else if (dx >= m && dx <= reach) { near = Math.min(near, dx); far = Math.max(far, dx); } };
        for (let a = 0, n = P.length; a < n; a += 2) { const c = (a + 2) % n; for (let u = 0; u < 1; u += 0.125) see(lerp(P[a], P[c], u), lerp(P[a + 1], P[c + 1], u)); } // along its walls
        for (let u = -1; u <= 1; u += 0.5) { // and where the domino's own foot and fall line lie inside it
          if (inside(P, f.x - 0.5 * d.t * f.tx - u * half * f.tz, f.z - 0.5 * d.t * f.tz + u * half * f.tx)) stand = true;
          for (let dx = m; dx <= reach; dx += reach / 12) if (inside(P, f.x + dx * f.tx - u * half * f.tz, f.z + dx * f.tz + u * half * f.tx)) { near = Math.min(near, dx); far = Math.max(far, dx + reach / 12); }
        }
        if ((stand || near < Infinity) && b.keep) { console.warn('dominoes: a building that must stay is in the way of domino ' + i + ': ' + (b.name || '')); continue; }
        if (stand) b.gone = true;
        else if (near < Infinity && b.h > near / Math.tan(top)) { if (i < this.M - 1) b.press.push({ i, d: near }); else b.crush = { d0: near, d1: Math.max(far, near) }; } // (what the giant falls on is not pressed flat: it breaks up)
      }
    });
    for (const b of T) if (b.cells) { this.world.remove(b.cells.mesh); b.cells.mesh.geometry.dispose(); b.cells.mesh.material.dispose(); b.cells = null; }
    this.crushed = T.filter((b) => b.crush && !b.gone);
    for (const b of this.crushed) this.fracture(b, inside);
  }
  // Make a building ready to break up under the giant. The strip of it that the giant will come down on is rebuilt as
  // a field of columns, which stay out of sight until a wave running just ahead of the giant's face reaches them: there
  // the building itself is cut away and the columns take its place, sinking and leaning as the wave passes on.
  fracture(b, inside) {
    const G = this.D[this.M - 1], f = this.at(G.px), half = G.w / 2, c = Math.max(0.13 * b.h, 0.035 * G.w), cells = [];
    for (let d = b.crush.d0 + c / 2; d < b.crush.d1 + c / 2; d += c) for (let u = -half + c / 2; u < half; u += c) {
      const x = f.x + d * f.tx - u * f.tz, z = f.z + d * f.tz + u * f.tx; if (!inside(b.pts, x, z)) continue;
      cells.push({ d, x, z, lag: rnd(0.3), tilt: rnd(0.25, 0.7) * (Math.random() < 0.5 ? -1 : 1), ax: rnd(6.283), deep: rnd(0.45, 0.9), slide: rnd(-0.4, 0.4) });
    }
    const geo = new THREE.BoxGeometry(c * 0.985, b.h, c * 0.985); geo.translate(0, -b.h / 2, 0); // (measured down from its top)
    const T = new THREE.Vector3(f.tx, 0, f.tz), L = new THREE.Vector3(-f.tz, 0, f.tx), F0 = new THREE.Vector3(f.x, 0, f.z);
    const wave = new THREE.Plane(T.clone(), 1e9), back = new THREE.Plane(T.clone().negate(), -1e9); // the wave: ahead of it the building, behind it the columns
    const mat = new THREE.MeshStandardMaterial({ roughness: 0.95, flatShading: true, clippingPlanes: [this.cut, back], clipShadows: true });
    const mesh = new THREE.InstancedMesh(geo, mat, Math.max(1, cells.length)); mesh.count = cells.length; mesh.frustumCulled = false; mesh.castShadow = true; mesh.receiveShadow = true; mesh.visible = false;
    const col = new THREE.Color(); cells.forEach((q, i) => { const t = Math.random(); mesh.setColorAt(i, t < 0.07 ? col.copy(ORANGE).multiplyScalar(0.8) : col.setScalar(rnd(0.14, 0.3))); });
    this.world.add(mesh);
    b.cells = { mesh, list: cells, c, wave, back, base: -T.dot(F0), yaw: f.yaw, lead: 0.38 * b.h, at: -1 };
    if (!b.cutMat) { // its own copy of its material, so the cut is made in this building only, and only under the giant
      const side = [new THREE.Plane(L.clone(), -L.dot(F0) - half), new THREE.Plane(L.clone().negate(), L.dot(F0) - half)];
      const own = (mt) => { const m = mt.clone(); m.clippingPlanes = [wave, ...side]; m.clipIntersection = true; m.clipShadows = true; return m; };
      if (b.glassy) { b.mesh.material = b.solid; b.glassy = false; } b.glass = null; // (any see-through copy is made again from the new one)
      b.mesh.material = Array.isArray(b.mesh.material) ? b.mesh.material.map(own) : own(b.mesh.material); b.cutMat = true;
    } else for (const m of [].concat(b.mesh.material)) m.clippingPlanes[0] = wave;
  }
  townStep(dt, v) {
    const T = this.town; if (!T || !this.world.visible) return;
    const C = this.camera.position, k = clamp(Math.round(this.view), 0, this.M - 1), ahead = this.D[Math.min(this.M - 1, k + 2)], back = this.D[Math.max(0, k - 3)];
    const fa = this.at(ahead.px), fb = this.at(back.px);
    const fin = this.anim && this.anim.type === 'finale'; // (on the swing round for the fall, only a building the camera is inside gives way)
    const marks = fin ? [] : [[v.target.x, v.target.y, v.target.z], [fa.x, ahead.h, fa.z], [fb.x, 0.3 * back.h, fb.z]]; // what must stay in sight
    for (const b of T) {
      let s = 1;
      for (const p of b.press) { const th = this.D[p.i].theta; if (th > 0.02) s = Math.min(s, p.d / Math.tan(th) / b.h); }
      const pad = fin ? 0.02 * v.s : 0;
      // (its box is tried first, then its real outline, so an L-shaped building is not cleared for a camera in its yard)
      let block = C.x > b.x0 - pad && C.x < b.x1 + pad && C.z > b.z0 - pad && C.z < b.z1 + pad && C.y < b.h * 1.05 + (fin ? 0 : 0.5 * v.s) && !(b.y0 && C.y < b.y0) && (inPoly(b.pts, C.x, C.z) || inPoly(b.pts, C.x + pad, C.z) || inPoly(b.pts, C.x - pad, C.z) || inPoly(b.pts, C.x, C.z + pad) || inPoly(b.pts, C.x, C.z - pad));
      for (let n = 0; n < marks.length && !block; n++) { // does the line from the camera to it pass through this building's box, below its roof?
        const [tx, ty, tz] = marks[n], dx = tx - C.x, dz = tz - C.z; let t0 = 0, t1 = 0.97;
        if (Math.abs(dx) < 1e-9) { if (C.x < b.x0 || C.x > b.x1) continue; } else { const a = (b.x0 - C.x) / dx, c = (b.x1 - C.x) / dx; t0 = Math.max(t0, Math.min(a, c)); t1 = Math.min(t1, Math.max(a, c)); }
        if (Math.abs(dz) < 1e-9) { if (C.z < b.z0 || C.z > b.z1) continue; } else { const a = (b.z0 - C.z) / dz, c = (b.z1 - C.z) / dz; t0 = Math.max(t0, Math.min(a, c)); t1 = Math.min(t1, Math.max(a, c)); }
        const ya = C.y + (ty - C.y) * t0, yb = C.y + (ty - C.y) * t1;
        if (t0 < t1 && Math.min(ya, yb) < b.h && !(b.y0 && Math.max(ya, yb) < b.y0)) {
          for (let q = 0; q <= 10 && !block; q++) { const t = lerp(t0, t1, q / 10), y = C.y + (ty - C.y) * t; if (y < b.h && !(b.y0 && y < b.y0) && inPoly(b.pts, C.x + dx * t, C.z + dz * t)) block = true; }
        }
      }
      b.held = block ? 0.5 : Math.max(0, b.held - dt); // (it stays down a moment, so it does not flutter)
      b.hide += ((b.held > 0 ? 1 : 0) - b.hide) * Math.min(1, dt * 9); if (b.hide < 1e-3 && b.held <= 0) b.hide = 0;
      const y = b.gone ? 0 : Math.max(0.015, s);
      b.mesh.scale.y = Math.max(0.001, y); b.mesh.visible = y > 0.012;
      // One that is in the way is not taken down: it turns to glass, so the city stays whole and the row can be seen through it.
      const glass = b.hide > 0;
      if (glass !== !!b.glassy) {
        if (glass && !b.glass) { b.solid = b.mesh.material; const own = (mt) => { const c = mt.clone(); c.transparent = true; c.depthWrite = false; return c; }; b.glass = Array.isArray(b.solid) ? b.solid.map(own) : own(b.solid); }
        if (glass && !b.edges) { b.edges = new THREE.LineSegments(new THREE.EdgesGeometry(b.mesh.geometry, 35), new THREE.LineBasicMaterial({ color: 0xa4a7ae, transparent: true, opacity: 0, depthWrite: false })); b.mesh.add(b.edges); } // its outline stays, drawn in light
        b.mesh.material = glass ? b.glass : b.solid; b.glassy = glass; if (b.edges) b.edges.visible = glass;
      }
      if (glass) { for (const mt of [].concat(b.glass)) mt.opacity = lerp(1, 0.05, b.hide); b.edges.material.opacity = 0.4 * b.hide; }
    }
  }
  lift(p, ref) {
    if (!this.route) return p;
    const f = this.at(ref), dx = p.x - ref, dz = p.z; p.x = f.x + dx * f.tx - dz * f.tz; p.z = f.z + dx * f.tz + dz * f.tx; return p;
  }
  blend(a, b, u) { return { s: a.s * Math.pow(b.s / a.s, u), pos: a.pos.clone().lerp(b.pos, u), target: a.target.clone().lerp(b.target, u), fov: lerp(a.fov, b.fov, u), shift: lerp(a.shift, b.shift, u) }; }
  place(v) {
    const c = this.camera, sh = this.shake * v.s;
    c.position.copy(v.pos); if (sh) c.position.add(new THREE.Vector3(rnd(-sh, sh), rnd(-sh, sh), rnd(-sh, sh)));
    c.fov = v.fov; c.near = 0.03 * v.s; c.far = Math.max(600 * v.s, this.deep || 0);
    if (v.shift) c.setViewOffset(this.W, this.H, -v.shift * this.W, 0, this.W, this.H); else c.clearViewOffset();
    c.lookAt(v.target); c.updateProjectionMatrix(); c.updateMatrixWorld();
    if (this.world.visible) this.scene.fog.density = (0.026 * this.haze) / v.s;
    const k = this.key, sc = k.shadow.camera, L = v.light || v.target; // shadows follow the action at its own scale
    k.target.position.copy(L); k.position.copy(L).add(new THREE.Vector3(-0.5, 1, 0.62).normalize().multiplyScalar(16 * v.s));
    sc.left = sc.bottom = -7.5 * v.s; sc.right = sc.top = 7.5 * v.s; sc.near = 1 * v.s; sc.far = 40 * v.s; sc.updateProjectionMatrix();
  }

  // ---- every frame
  frame() {
    const dt = Math.min(0.05, this.clock.getDelta()); this.time += dt;
    if (!this.ready) return;
    this.shake = Math.max(0, this.shake - dt * 0.12);
    const a = this.anim;
    let view;
    if (a && a.type === 'finale') view = this.stepFinale(a, dt);
    else {
      const L = this.lead;
      const hit = this.rider ? HIT : 0.3, rate = this.rush ? 2.5 : 1; // (with no rider, the slab tips by itself after a beat)
      if (L && L.dir > 0) { // the ride in: its clock runs, and the slab is pushed when the squeegee lands
        if (L.stop > 0) L.stop -= dt; else this.rq = (this.rq == null ? hit : this.rq) + dt * rate; // (the ride holds its breath for a moment as the blade lands)
        const ahead = this.early();
        if (!L.pushed && !L.smacked && this.sfx && this.sfx.smack && this.rider && ahead > 0.015 && hit - this.rq <= ahead * rate) { L.smacked = true; this.sfx.smack(Math.max(0, (hit - this.rq) / rate - ahead)); }
        if (!L.pushed && this.rq >= hit) {
          L.pushed = true; this.cur = this.F; this.push(1.5);
          if (this.rider) { this.rq = hit; L.stop = 0.07; this.shake = Math.max(this.shake, 0.03); this.splash(); if (!L.smacked && this.sfx && this.sfx.smack) this.sfx.smack(); }
          L.smacked = true;
        }
      } else if (L) { // the way out: the rider backs down the road as the row stands up, reaches the slab as it comes upright, then backs away past us
        const c = this.k + this.th / this.lims[this.k], want = hit + RUN * c;
        if (c > 0 || !this.atRest()) { if (this.rq > want) this.rq = Math.max(want, this.rq - 3 * dt * rate); }
        else this.rq = Math.max(0, Math.min(this.rq, hit) - dt * rate);
        L.smacked = false;
      } else if (this.rq != null) { this.rq += dt; if (this.rq > HIT + 10) this.rq = null; } // long after the way in is over, the rider is still riding off
      this.stepRow(dt);
      // The camera glides after the action and keeps its speed when the goal moves, so a click never jolts it.
      // On the way in or out it looks a little further ahead, to ride the wave and not trail it.
      const look = L ? 1.8 : 1, goal = clamp(this.cur, Math.max(0, this.k - look), Math.min(this.M - 1, this.k + look));
      const st = (L ? 0.34 : 0.3 + 0.43 * this.fallTime(clamp(Math.ceil(goal), 0, this.M - 1))) / Math.sqrt(this.speed);
      const w = 2 / st, x = w * dt, e = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x), d = this.view - goal, tmp = (this.vv + w * d) * dt;
      this.vv = (this.vv - w * tmp) * e; this.view = goal + (d + tmp) * e;
      if (Math.abs(this.view - goal) < 1e-4 && Math.abs(this.vv) < 1e-4) { this.view = goal; this.vv = 0; }
      view = this.frameFor(this.view);
      if (L) { // face-on to the slab while it stands, round to the side as the wave runs from it
        const c = this.k + this.th / this.lims[this.k], wave = ease(Math.pow(clamp(c / this.F), 0.45));
        // With a rider the camera keeps to the ride's clock: it stays behind them a while, then comes round to the row.
        const want = this.rider ? ease(clamp((this.rq - HIT - TURN[0]) / TURN[1])) : wave;
        L.u += (want - L.u) * Math.min(1, dt * 16); if (Math.abs(want - L.u) < 6e-4) L.u = want;
        view = this.blend(this.rider ? this.chase(this.rq) : this.faceOn(), view, L.u); this.slabLook(clamp(wave * 1.6 - 0.06));
        if (L.dir > 0 && this.k >= this.F && L.u === 1) { this.lead = null; this.rush = false; this.slabLook(1); }
        else if (L.dir < 0 && this.k === 0 && this.atRest() && L.u === 0 && !(this.rider && this.rq > 0)) { // back where we began: the slab is the slide again, so step aside
          if (L.done) { this.lead = null; this.rush = false; this.hide(); return; }
          L.done = true; // one last frame, exactly face-on, before the page shows through
        }
      }
      if (this.pending && this.atRest()) { this.begin(this.pending); view = this.stepFinale(this.anim, 0); }
    }
    if (!this.anim || this.anim.type !== 'finale' || !this.anim.impact) this.tint(dt);
    this.ride(dt);
    if (this.visible) { this.place(view); this.townStep(dt, view); this.dust.update(dt, this.camera); this.sparks.update(dt); this.chips.update(dt); this.rubble.update(dt, this.under); this.renderer.render(this.scene, this.camera); }
  }
  // Move the row toward where the clicks say it should be. More clicks waiting means it all runs faster.
  stepRow(dt) {
    if (this.atRest() && !this.bounce) { this.speed = 1; this.blow(0, 0); return; }
    const behind = Math.abs(this.cur - this.k), L = this.lead, quick = Math.min(this.fast, Math.max(this.pending ? 2.5 : 1, 1 + 0.9 * (behind - 1)));
    const want = !L ? quick : this.rush ? 3.4 : L.dir > 0 ? 1 : this.k > this.F ? quick : 1.5; // the way in keeps its own pace; the way out is brisker
    this.speed += (want - this.speed) * Math.min(1, dt * (want > this.speed ? 10 : 4));
    const time = dt * this.speed, n = Math.max(1, Math.ceil(time / 0.005));
    for (let i = 0; i < n; i++) this.tick(time / n);
    const th = new Array(this.M).fill(0); th[this.k] = this.th;
    let give = 0; // the one that just landed bounces a little on the one it hit
    if (this.bounce) { const b = this.bounce; b.t += time / this.fallTime(b.j); if (b.t > 1 || b.j >= this.k) this.bounce = null; else give = 2.2 * DEG * Math.exp(-6 * b.t) * Math.abs(Math.sin(10 * b.t)); }
    for (let j = this.k - 1; j >= 0; j--) th[j] = this.limit(j, th[j + 1]) - (this.bounce && this.bounce.j === j ? give : 0);
    this.pose(th);
    const T = this.om > 0 ? this.fallTime(this.k) : this.upTime(this.k);
    this.blow((Math.abs(this.om) * T) / (this.om > 0 ? 1.9 : 3.2), this.k === 0 ? 0.4 : this.size(this.k));
    if (this.k === 0) this.slabDown = false;
    else if (!this.slabDown && th[0] > 80 * DEG) { this.slabDown = true; if (this.sfx) this.sfx.flop(); } // the slide comes to rest on the floor
    this.foretell();
  }
  tick(h) {
    const k = this.k, g = this.cur, lim = this.lims[k];
    if (g > k) { // falling: slow at first, faster as it leans; if it was on its way back up, it is caught and turned
      const T = this.fallTime(k);
      if (this.om > 0 && (!this.air || this.air.k !== k)) this.air = { k, s: null }; // (marks it as falling, so a catch knows)
      let acc = (FALL * (this.th + LEAN)) / (T * T); if (this.om < 0) acc -= (CATCH * this.om) / T;
      this.om += acc * h; this.th += this.om * h;
      if (this.th < 0) { this.th = 0; if (this.om < 0) this.om = 0; }
      if (this.th >= lim) { // it lands on the next one, which takes the push on, or rocks and holds if it is the last asked for
        this.D[k].theta = lim; this.k = k + 1; this.th = 0; this.om = this.pending ? 0 : (g > k + 1 ? CARRY : ROCK) / this.fallTime(k + 1);
        this.bounce = { j: k, t: 0 }; this.quiet(); this.peak = 0; this.onHit(k);
      }
      return;
    }
    if (g < k && this.th <= 0) { // this one is up; start on the one before it
      this.k = k - 1; this.th = this.peak = this.lims[k - 1]; this.om = -PULL / this.upTime(k - 1); this.bounce = null; this.lit = this.k; this.paint(); this.sent.clear();
      return;
    }
    if (this.th === 0 && this.om === 0) return;
    // Standing up. If it was still falling it is caught first: it gives a little, slows, then comes back.
    const T = this.upTime(k), more = g < k, soft = this.om > 0;
    if (this.air) { this.quiet(); if (this.sfx && this.th > 4 * DEG) this.sfx.grab(Math.max(0, this.size(k))); } // it was falling: the catch
    this.peak = Math.max(this.peak, this.th);
    const acc = (-(soft ? 0.35 : 1) * UP * this.th) / (T * T) - ((soft ? 0.5 * UP_DAMP : more ? UP_LOOSE : UP_DAMP) * this.om) / T;
    this.om += acc * h; this.th += this.om * h;
    if (this.th >= lim) { this.th = lim; if (this.om > 0) this.om = 0; }
    if (this.th <= 0 || (!more && this.th < 0.03 * DEG && Math.abs(this.om) < (0.3 * DEG) / T)) { this.th = 0; this.om = 0; if (this.peak > 6 * DEG && this.sfx) this.sfx.stand(k === 0 ? 0.25 : this.size(k)); this.peak = 0; }
  }
  stepFinale(a, dt) {
    if (a.rev && a.hold > 0) { a.hold -= dt; if (a.hold <= 0) { this.world.visible = true; this.layer.classList.remove('clear'); } } // the dark comes down first
    else a.t += a.rev ? -1.5 * dt : dt;
    const G = this.D[this.M - 1], H = G.h, end = this.ending();
    if (a.impact) { // the slide is free to click on while the last of it falls away
      if (a.t > 1.1 && !a.released) { a.released = true; if (a.onDone) a.onDone(); }
      if (a.t > 3.1) this.endFinale();
      return this.lastView;
    }
    const u = ease(clamp(a.t / end.swing)), r = lerp(a.from.r, end.r, u), az = lerp(a.from.az, end.az, u), y = lerp(a.from.y, end.y, u) + Math.sin(u * Math.PI) * 0.12 * H;
    const tip = 90 * DEG * Math.pow(clamp((a.t - 1.3) / 2.6), 2.5), touch = 90 * DEG - Math.atan2(end.y, end.r * Math.cos(end.az)) - 2.5 * DEG, dark = Math.min(66 * DEG, touch - 14 * DEG);
    const th = a.base.slice(); th[this.M - 1] = tip; for (let j = this.M - 2; j >= 0; j--) th[j] = this.limit(j, th[j + 1]);
    this.pose(th); this.crumble(a, tip, dt, end);
    this.front.intensity = 2.4 * u; this.lift(this.front.target.position.set(G.px, 0.5 * H, 0), G.px); this.lift(this.front.position.set(G.px + 3 * H, 1.1 * H, 1.2 * H), G.px);
    this.shake = Math.max(this.shake, 0.012 * (tip / (90 * DEG)));
    this.black.style.opacity = a.rev && a.hold > 0 ? clamp(1 - a.hold / 0.4) : clamp((tip - dark) / (touch - dark)) ** 2;
    const view = { s: lerp(H, 0.35 * H, u), pos: new THREE.Vector3(G.px + r * Math.cos(az), y, r * Math.sin(az)), target: a.from.target.clone().lerp(new THREE.Vector3(G.px - 0.1 * H, end.aim, 0), u), fov: lerp(FOV, 66, u), shift: SHIFT * (1 - u), light: new THREE.Vector3(G.px, 0.5 * H, 0), ref: G.px };
    view.s = H * lerp(1, 0.4, u); this.raise(view); this.lastView = view;
    this.blow(dt > 0 && a.tip0 !== undefined ? Math.abs(tip - a.tip0) / dt / (a.rev ? 1.6 : 1.1) : 0, 1); a.tip0 = tip;
    if (a.rev) { if (a.t <= 0) { this.blow(0, 1); this.endRise(a); } return view; }
    const L = this.early(); // send the blast ahead by the sound's own delay
    if (!a.boomed && L > 0.015 && this.sfx && tip > touch - 25 * DEG && 1.3 + 2.6 * Math.pow(touch / (90 * DEG), 0.4) - a.t <= L) { a.boomed = true; this.sfx.hush(this.fx, 0.05); this.fx = null; this.sfx.boom(); } // running backward: up it goes, and the camera swings home
    if (tip >= touch) { this.place(view); this.impact(a); }
    return view;
  }
  // What the giant comes down on. Its face is a plane in the world, and nothing is drawn behind it. A wave runs along
  // each building just ahead of where the face meets the roof: there the building breaks into columns that sink and
  // lean (see `fracture`). All of that is worked out from the lean alone, so when the fall is undone the building
  // stands whole again. On the way down, lumps and dust are thrown up along the wave as well.
  crumble(a, tip, dt, end) {
    const T = this.crushed; if (!T || !T.length) return;
    const G = this.D[this.M - 1], f = this.at(G.px), sn = Math.sin(tip), cs = Math.cos(tip), n = this.cut.normal, tn = Math.tan(tip);
    n.set(cs * f.tx, -sn, cs * f.tz); this.cut.constant = -(n.x * f.x + n.z * f.z);
    const stop = end.r * Math.cos(end.az), M4 = this.m4 || (this.m4 = new THREE.Matrix4()), Q = this.q4 || (this.q4 = new THREE.Quaternion()), Q2 = this.q5 || (this.q5 = new THREE.Quaternion()), P = this.p4 || (this.p4 = new THREE.Vector3()), S = this.s4 || (this.s4 = new THREE.Vector3(1, 1, 1)), AX = this.a4 || (this.a4 = new THREE.Vector3());
    if (!this.under) { // the floor under a lump: a roof the wave has not reached yet, or the street
      this.inside = (pts, x, z) => { let c = false; for (let i = 0, j = pts.length - 2; i < pts.length; j = i, i += 2) if ((pts[i + 1] > z) !== (pts[j + 1] > z) && x < ((pts[j] - pts[i]) * (z - pts[i + 1])) / (pts[j + 1] - pts[i + 1]) + pts[i]) c = !c; return c; };
      this.under = (x, z, y) => { for (const b of this.crushed || []) if (b.cells && y > 0.8 * b.h && x > b.x0 && x < b.x1 && z > b.z0 && z < b.z1 && b.cells.wave.distanceToPoint(P.set(x, 0, z)) > 0 && this.inside(b.pts, x, z)) return b.h; return 0; };
    }
    const fwd = !a.rev && dt > 0, grav = (9.8 / METRE) * 1.3, V = (v) => { const x = v[0], w = v[2]; v[0] = x * f.tx - w * f.tz; v[2] = x * f.tz + w * f.tx; return v; };
    let loud = 0, big = 0;
    for (const b of T) {
      const C = b.cells, at = Math.min(b.h * tn + C.lead * clamp(tip / (4 * DEG)), Math.min(b.crush.d1 + C.c, stop - 0.5 * C.c)), was = C.at < 0 ? at : C.at; C.at = at; // how far the wave has run
      C.wave.constant = C.base - at; C.back.constant = -C.base + at; C.mesh.visible = at > b.crush.d0;
      if (C.mesh.visible) {
        C.list.forEach((q, i) => {
          const w = clamp((at - (q.d - C.c / 2)) / C.lead - q.lag, 0, 1.6), drop = b.h * q.deep * Math.pow(w, 1.7);
          Q.setFromAxisAngle(SKY, C.yaw); Q2.setFromAxisAngle(AX.set(Math.cos(q.ax), 0, Math.sin(q.ax)), q.tilt * Math.pow(Math.min(1, w), 1.4)); Q2.multiply(Q);
          M4.compose(P.set(q.x + q.slide * C.c * w * f.tx, b.h - drop, q.z + q.slide * C.c * w * f.tz), Q2, S); C.mesh.setMatrixAt(i, M4);
        });
        C.mesh.instanceMatrix.needsUpdate = true;
      }
      if (!fwd || at <= was) continue;
      const from = Math.max(was, b.crush.d0), speed = (at - from) / dt, unit = 0.05 * b.h, want = Math.min(30, Math.ceil(((at - from) * G.w) / (6 * unit * unit)));
      loud = Math.max(loud, speed / (2.2 * b.h)); big = Math.max(big, b.h / G.h);
      for (let i = 0; i < want; i++) {
        const u = rnd(-0.5, 0.5) * G.w, d = rnd(from, at) - rnd(0, 1.5) * unit, x = f.x + d * f.tx - u * f.tz, z = f.z + d * f.tz + u * f.tx;
        if (!this.inside(b.pts, x, z)) continue;
        const sz = unit * rnd(0.45, 1) * (Math.random() < 0.2 ? 2.2 : 1), tone = Math.random(), col = tone < 0.12 ? [0.95, 0.5, 0.14] : tone < 0.5 ? [0.2, 0.2, 0.21] : tone < 0.85 ? [0.36, 0.35, 0.34] : [0.55, 0.53, 0.5];
        const out = Math.min(speed, 2.2 * b.h); // (near the end the wave runs faster than anything could be thrown)
        this.rubble.emit([x, b.h * rnd(0.85, 1.02), z], V([out * rnd(0.1, 0.75), rnd(0.35, 1.25) * b.h, (u / G.w) * 0.8 * out + rnd(-0.25, 0.25) * out]),
          { size: [sz * rnd(0.9, 1.9), sz * rnd(0.3, 0.8), sz * rnd(0.6, 1.3)], life: rnd(3, 5), color: col, grav, spin: rnd(2, 7) });
        if (i % 2 === 0) this.dust.emit([x, b.h * rnd(0.8, 1.05), z], V([out * rnd(0.1, 0.5), rnd(0.2, 0.7) * b.h, rnd(-0.3, 0.3) * out]), { life: rnd(1.6, 3.2), s0: rnd(0.12, 0.2) * b.h, s1: rnd(0.45, 0.85) * b.h, a: rnd(0.4, 0.65), color: tone < 0.5 ? [0.42, 0.4, 0.38] : [0.68, 0.64, 0.6], drag: 1.6, grav: 0.02 * b.h });
      }
      this.shake = Math.max(this.shake, 0.03 * clamp(at / stop) ** 2);
    }
    if (a.rev) this.rubble.fade();
    if (fwd && this.sfx && this.sfx.grind && loud > 0) {
      if (!this.grindFx || !this.grindFx.alive()) this.grindFx = this.sfx.grind();
      if (this.grindFx) this.grindFx.set(clamp(0.25 + loud));
      if (this.sfx.crack && this.time - (a.cracked || 0) > 0.09) { a.cracked = this.time; this.sfx.crack(clamp(big * rnd(0.6, 2.2))); }
    } else if (this.grindFx) this.grindFx.set(0);
  }
  // The cut is put away, and with it the columns, the lumps and the noise.
  uncrumble() {
    this.cut.constant = 1e9; this.rubble.clear(); if (this.grindFx) { this.grindFx.stop(); this.grindFx = null; }
    for (const b of this.crushed || []) if (b.cells) { b.cells.wave.constant = 1e9; b.cells.back.constant = -1e9; b.cells.mesh.visible = false; b.cells.at = -1; }
  }
  // Grey until struck; orange once it is in play, brightest for the one being talked about.
  tint(dt) {
    const k = Math.min(1, dt * 7);
    this.D.forEach((d, i) => {
      if (d.kind === 'slab') return;
      const on = i <= this.lit;
      d.mat.color.lerp(on ? (i === this.lit ? ORANGE : ORANGE_DEEP) : GRAY, k);
      d.mat.emissiveIntensity = lerp(d.mat.emissiveIntensity, i === this.lit ? 0.3 : on ? 0.1 : 0, k);
    });
  }
  // The words on screen: what has fallen so far, and the one standing now. Nothing until the first named one is reached.
  paint() {
    const q = (c) => this.hud.querySelector(c), k = this.lit < this.F ? -1 : this.named(this.lit), it = this.items[k] || {};
    this.hud.classList.toggle('pre', k < 0); if (k < 0) return;
    q('.dtitle').textContent = this.title || '';
    q('.dtrail').innerHTML = this.items.slice(0, k).map((x) => `<li>${esc(x.title)}</li>`).join('');
    q('.dnum').textContent = `${two(k + 1)} / ${two(this.N)}`;
    const name = q('.dname'); if (name.textContent !== (it.title || '')) { name.textContent = it.title || ''; name.classList.remove('in'); void name.offsetWidth; name.classList.add('in'); }
    q('.dsub').textContent = it.sub || '';
    const big = this.D[this.M - 1].h;
    q('.dbars').innerHTML = this.stops.map((n) => this.D[n]).map((d, i) => `<span class="${i <= k ? 'on' : ''}" style="height:${(0.5 + 3.3 * Math.pow(d.h / big, 0.55)).toFixed(2)}em"></span>`).join('');
  }

  // ---- show, hide, run
  show(instant = false) {
    if (this.visible) return;
    this.init(); this.visible = true; this.layer.style.display = 'block'; this.resize();
    this.layer.classList.toggle('snap', instant); void this.layer.offsetWidth; this.layer.classList.add('on'); this.start();
  }
  hide() {
    const a = this.anim;
    if (a && a.type === 'finale') { if (!a.rev) return; this.endRise(a); } // the finale clears itself away
    if (this.pending) { const p = this.pending; this.pending = null; if (p.onDone) p.onDone(); }
    this.quiet(); this.blow(0, 0); this.lead = null; this.wantStep = null;
    this.token++; if (!this.visible) return;
    this.visible = false; this.stop(); this.layer.classList.remove('on', 'snap'); this.layer.style.display = 'none';
  }
  start() {
    if (this.running) return; this.running = true; this.clock.getDelta();
    if (this.drive) this._iv = setInterval(() => this.frame(), 16);
    else { const loop = () => { if (!this.running) return; this.frame(); this._raf = requestAnimationFrame(loop); }; this._raf = requestAnimationFrame(loop); }
  }
  // Nothing is drawn after this, so nothing may go on sounding: the engine and the grinding are voices that play until told to stop.
  stop() { this.running = false; clearInterval(this._iv); cancelAnimationFrame(this._raf); this.hushAll(); }
  hushAll() {
    if (this.motor) { try { this.motor.stop(); } catch { /* gone already */ } this.motor = null; }
    if (this.grindFx) { try { this.grindFx.stop(); } catch { /* gone already */ } this.grindFx = null; }
    if (this.breeze && this.breeze.alive && this.breeze.alive()) this.breeze.set(0, 300);
  }
}
