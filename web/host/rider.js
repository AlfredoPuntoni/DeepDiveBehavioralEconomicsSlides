// The dirt bike and its rider, built from code: no model files, no pictures.
//
//   import { buildRider } from './rider.js';
//   const rider = buildRider({ shadows: true });
//   scene.add(rider.group);
//   rider.pose({ spin: distance / rider.size.wheelRadius, wheelie: 0.9, swing: 1 });
//
// Units are metres. Y is up, the bike faces +X, +Z is the rider's right (so his left is -Z).
// The origin of `group` is the point where the REAR wheel touches the ground.
//
// pose(p): every field is optional and keeps its last value when left out. No allocation.
//   spin        radians the REAR wheel has turned (distance / size.wheelRadius); the larger front wheel is turned to match
//   wheelie     RADIANS the bike is pitched nose-up about the rear contact point, 0 to about 1.1
//   lean        radians of roll about the line the wheels stand on; + leans to his right (+Z), - to his left
//   steer       radians the fork is turned; + turns left
//   suspension  -1 to 1; + squashes fork and rear shock (4.5 cm), - stretches them
//   swing       0 to 1, the squeegee in his LEFT hand
//                 0    held in close, upright beside his left thigh, blade up by his left shoulder
//                 0.5  cocked: hand back and up behind the left shoulder, squeegee held high (it stays upright in a wheelie)
//                 1    arm reached forward, down and left, blade pressed flat on a screen that stands ahead and to
//                      his left facing back at him: blade level (along Z), laid on the screen with its rubber edge
//                      leading (toward +X and down, see EDGE_DIR), the middle of that edge at
//                      SWING_TIP = (1.0, 0.68, -1.05) when everything else is at rest
//   look        radians the head turns; + turns left
//   throttle    0 to 1; right wrist rolls on, lamps glow more, he tucks forward a little, and the riding cycle grows
//   wind        0 to 1, his hair (fine straight strands over a cap, parted down the middle): 0 at rest, lying to each
//               side of the parting and hanging to the nape at the back; as it rises the strands let go one by one,
//               sweep back over his head and stream out behind, thin at the tips. It flutters by itself as `spin` and
//               `time` advance. The wind always comes from ahead of the bike, whichever way he looks
//   time        seconds, any real number (the ride's clock). Drives the riding cycle: he bobs on the seat, rocks fore and
//               aft, sways, pumps his elbows, flaps and grips his knees, nods and glances about. The cycle is a sum of
//               sines of `time` at rates that never fall in step, scaled by 0.35 + 0.65 * throttle, and is nought at
//               time 0. It is damped while swing > 0.6 so the blade stays put on the screen. Also drives the hair's flutter
//   stand       0 seated to 1 standing on the pegs
//   stow        0 to 1 (extra); 1 puts the left hand back on the bar with the squeegee pinned under it, pointing up and ahead
// pose() keeps nothing from call to call but the fields themselves: the same fields always give the same pose, so a
// clock run backward plays the ride backward.
// The body also answers the other fields: suspension (+ he crouches, elbows and knees out, and past half his bottom
// leaves the seat; - he is thrown up a little), wheelie (slides back, arms straighten, rises a little off the seat
// near 0.86), lean and steer (hips and shoulders lean against the bike's lean and into the turn), swing (trunk twists).
//
// parts: frontWheel, rearWheel, squeegee (handle), squeegeeHead, squeegeeTip (empty at the middle of the rubber edge),
//        headlight (lens mesh), headlightTarget (empty 8 m down the beam), tailLight, exhaust (empty at the pipe's end),
//        rearContact (empty at the origin), chassis, steer, pelvis, chest, head, leftHand, rightHand,
//        hair (one mesh of fine strands; the wind bends them in its vertex shader)
// size:  { length, wheelbase, wheelRadius, frontWheelRadius, seatHeight, height }
//
// Everything but the two lamps shares one toon material with vertex colours. The dark line round the figure is an
// inverted hull kept inside the same meshes, so it costs no draw calls. The group holds no lights.

import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';

const COL = {
  orange: 0xFF8C28, deep: 0xF57518, gray: 0x84868c, light: 0xb9bbc0, metal: 0xd2d4d8,
  frame: 0x17171a, engine: 0x303136, black: 0x0c0c0e, rubber: 0x121214, seat: 0x0e0e10,
  scrub: 0x7a1f2e, scrubDark: 0x561420, skin: 0xf0c6a2, skinDark: 0xd9a680, hair: 0x4a2d1f, brow: 0x321d13,
  shoe: 0xf4f3ef, sole: 0xdcdad4, white: 0xffffff, eye: 0x0b0b0d, line: 0x180c0e,
  lamp: 0xfff0d2, tail: 0xff2a12,
};

export const SWING_TIP = Object.freeze({ x: 1.0, y: 0.68, z: -1.05 });

// ---------------------------------------------------------------- measurements (chassis frame, at rest)
const RR = 0.325, RF = 0.35, WB = 1.45;                 // wheel radii, wheelbase
const RAKE = 27 * Math.PI / 180, SRK = Math.sin(RAKE), CRK = Math.cos(RAKE);
const HX = 1.03, HY = 1.08;                             // a point on the steering axis
const PIVX = 0.53, PIVY = 0.43;                         // swingarm pivot
const ARM0 = Math.hypot(PIVX, PIVY - RR), ARM_ANGLE0 = Math.atan2(RR - PIVY, -PIVX);
const AXLE_LX = (WB - HX) * CRK + (RF - HY) * SRK, AXLE_LY = -(WB - HX) * SRK + (RF - HY) * CRK; // front axle in the fork's frame
const TRAVEL = 0.045, DROOP = 0.06;
const GRIP = [0.93, 1.18, 0.36];                        // right grip centre; the left is its mirror
const PEG = [0.50, 0.39, 0.235];                        // top of the right foot peg
const ANKLE = [0.45, 0.485, 0.235];
const UPPER = 0.29, FORE = 0.25, HAND = 0.075, THIGH = 0.42, SHIN = 0.41;
const HIP_HALF = 0.09, CHEST_Y = 0.26, SHOULDER = [0, 0.205, 0.185], NECK = [0.005, 0.285, 0];
const HEAD_SCALE = 1.16;                               // a slightly large head, as in the drawing
const HANDLE = 0.5, EDGE = 0.11;                        // grip to the head's pivot, pivot to the rubber edge
const EDGE_DIR = [0.342, -0.94, 0];                     // which way the rubber edge points at swing 1: into the screen and down, so the blade's face shows from behind

// ---------------------------------------------------------------- geometry helpers (build time only)
const V3 = (a) => new THREE.Vector3(a[0], a[1], a[2]);
const _col = new THREE.Color(), _q = new THREE.Quaternion(), UP = new THREE.Vector3(0, 1, 0);

function colour(g, hex, gain = 1) {
  const n = g.attributes.position.count, a = new Float32Array(n * 3); _col.set(hex).multiplyScalar(gain);
  for (let i = 0; i < n; i++) { a[i * 3] = _col.r; a[i * 3 + 1] = _col.g; a[i * 3 + 2] = _col.b; }
  g.setAttribute('color', new THREE.BufferAttribute(a, 3)); return g;
}
// one finished piece: no index, position + normal + colour
function finish(g, hex, o) {
  if (g.attributes.uv) g.deleteAttribute('uv');
  if (o.smooth) { if (g.attributes.normal) g.deleteAttribute('normal'); g = mergeVertices(g, 1e-5); g.computeVertexNormals(); g = g.toNonIndexed(); }
  else { if (g.index) g = g.toNonIndexed(); if (o.flat || !g.attributes.normal) g.computeVertexNormals(); }
  return colour(g, hex, o.gain);
}
function flip(g) { // swap two corners of every triangle
  for (const k of ['position', 'normal', 'color']) {
    const a = g.attributes[k] && g.attributes[k].array; if (!a) continue;
    for (let i = 0; i < a.length; i += 9) for (let j = 0; j < 3; j++) { const t = a[i + 3 + j]; a[i + 3 + j] = a[i + 6 + j]; a[i + 6 + j] = t; }
  }
  return g;
}
function mirrorZ(g) {
  const m = g.clone(), p = m.attributes.position.array, n = m.attributes.normal.array;
  for (let i = 2; i < p.length; i += 3) { p[i] = -p[i]; n[i] = -n[i]; }
  return flip(m);
}
// the dark line: the same shape blown up along smoothed normals and turned inside out
function hull(g, t) {
  let h = new THREE.BufferGeometry(); h.setAttribute('position', g.attributes.position.clone());
  h = mergeVertices(h, 1e-4); h.computeVertexNormals();
  const p = h.attributes.position, n = h.attributes.normal;
  for (let i = 0; i < p.count; i++) p.setXYZ(i, p.getX(i) + n.getX(i) * t, p.getY(i) + n.getY(i) * t, p.getZ(i) + n.getZ(i) * t);
  h = h.toNonIndexed(); const na = h.attributes.normal.array; for (let i = 0; i < na.length; i++) na[i] = -na[i];
  return colour(flip(h), COL.line);
}
// a bag of pieces that become one mesh
function bag() {
  const list = [];
  return {
    list,
    add(g, hex, o = {}) {
      if (Array.isArray(g)) { for (const x of g) this.add(x, hex, o); return this; }
      g = finish(g, hex, o);
      const all = o.mirror ? [g, mirrorZ(g)] : [g];
      for (let x of all) { if (o.line) list.push(o.m ? hull(x, o.line).applyMatrix4(o.m) : hull(x, o.line)); if (o.m) x.applyMatrix4(o.m); list.push(x); }
      return this;
    },
    geometry() { return mergeGeometries(list, false); },
  };
}

function box(w, h, d, x = 0, y = 0, z = 0, rz = 0, ry = 0, rx = 0) {
  const g = new THREE.BoxGeometry(w, h, d); if (rx) g.rotateX(rx); if (ry) g.rotateY(ry); if (rz) g.rotateZ(rz); g.translate(x, y, z); return g;
}
function tube(a, b, ra, rb = ra, seg = 8, open = false) {
  const d = V3(b).sub(V3(a)), L = d.length(), g = new THREE.CylinderGeometry(rb, ra, L, seg, 1, open);
  g.applyQuaternion(_q.setFromUnitVectors(UP, d.normalize())); g.translate((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2); return g;
}
function ball(rx, ry, rz, x = 0, y = 0, z = 0, ws = 10, hs = 7) { const g = new THREE.SphereGeometry(1, ws, hs); g.scale(rx, ry, rz); g.translate(x, y, z); return g; }
function pipe(pts, r, seg = 6) { // straight runs with a ball at each bend
  const out = []; for (let i = 0; i + 1 < pts.length; i++) out.push(tube(pts[i], pts[i + 1], r, r, seg));
  for (let i = 1; i + 1 < pts.length; i++) out.push(ball(r, r, r, pts[i][0], pts[i][1], pts[i][2], seg, 4)); return out;
}
function bend(pts, r, seg = 16, radial = 6) { return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map(V3), false, 'centripetal'), seg, r, radial, false); }
function ringZ(rIn, rOut, z0, z1, seg = 28) { // a washer about the Z axis
  const P = [[rIn, z0], [rOut, z0], [rOut, z1], [rIn, z1], [rIn, z0]].map((p) => new THREE.Vector2(p[0], p[1]));
  const g = new THREE.LatheGeometry(P, seg); g.rotateX(Math.PI / 2); g.deleteAttribute('normal'); return g;
}

// skin a row of closed loops (each a list of [x,y,z], all the same length); caps at both ends
function loft(secs, o = {}) {
  const n = secs[0].length, pos = [], idx = [];
  for (const s of secs) for (const p of s) pos.push(p[0], p[1], p[2]);
  const cen = secs.map((s) => { const c = new THREE.Vector3(); for (const p of s) c.add(V3(p)); return c.multiplyScalar(1 / n); });
  const nrm = secs.map((s) => { const N = new THREE.Vector3(); for (let j = 0; j < n; j++) { const a = s[j], b = s[(j + 1) % n]; N.x += (a[1] - b[1]) * (a[2] + b[2]); N.y += (a[2] - b[2]) * (a[0] + b[0]); N.z += (a[0] - b[0]) * (a[1] + b[1]); } return N.normalize(); });
  for (let i = 0; i + 1 < secs.length; i++) {
    const D = cen[i + 1].clone().sub(cen[i]), N = nrm[i].lengthSq() ? nrm[i] : nrm[i + 1], f = N.dot(D) < 0;
    for (let j = 0; j < n; j++) {
      const a = i * n + j, b = i * n + (j + 1) % n, c = (i + 1) * n + (j + 1) % n, d = (i + 1) * n + j;
      if (f) idx.push(a, c, b, a, d, c); else idx.push(a, b, c, a, c, d);
    }
  }
  const cap = (i, dir) => {
    const s = secs[i], N = nrm[i], u = new THREE.Vector3(1, 0, 0); if (Math.abs(N.x) > 0.9) u.set(0, 1, 0);
    u.addScaledVector(N, -u.dot(N)).normalize(); const v = new THREE.Vector3().crossVectors(N, u);
    const flat = s.map((p) => new THREE.Vector2(V3(p).dot(u), V3(p).dot(v)));
    for (const t of THREE.ShapeUtils.triangulateShape(flat, [])) {
      const A = V3(s[t[0]]), B = V3(s[t[1]]), C = V3(s[t[2]]), tn = B.sub(A).cross(C.sub(A));
      if (tn.dot(dir) < 0) idx.push(i * n + t[0], i * n + t[2], i * n + t[1]); else idx.push(i * n + t[0], i * n + t[1], i * n + t[2]);
    }
  };
  const L = secs.length - 1;
  if (!o.open) { cap(0, cen[0].clone().sub(cen[1])); cap(L, cen[L].clone().sub(cen[L - 1])); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); return g;
}
// a limb or trunk: loops stacked along Y. levels: [y, rx, rz, cx = 0, cz = 0]
function stack(levels, n = 10, o) {
  return loft(levels.map(([y, rx, rz = rx, cx = 0, cz = 0]) => { const s = []; for (let j = 0; j < n; j++) { const a = j / n * Math.PI * 2; s.push([cx + rx * Math.cos(a), y, cz + rz * Math.sin(a)]); } return s; }), o);
}
// loops standing across the bike at a given x: flat-bottomed, bevelled top (seat, tank)
const slab = (x, top, hw, bot, bev = 0.025) => [[x, bot, -hw * 0.85], [x, top - bev, -hw], [x, top, -hw * 0.55], [x, top, hw * 0.55], [x, top - bev, hw], [x, bot, hw * 0.85]];
// a thin arched shell at a given x (mudguards)
const arch = (x, top, hw, droop = 0.03, th = 0.012) => [[x, top - droop, -hw], [x, top - droop * 0.25, -hw * 0.6], [x, top, 0], [x, top - droop * 0.25, hw * 0.6], [x, top - droop, hw],
  [x, top - droop - th * 0.3, hw * 0.9], [x, top - droop * 0.25 - th, hw * 0.55], [x, top - th, 0], [x, top - droop * 0.25 - th, -hw * 0.55], [x, top - droop - th * 0.3, -hw * 0.9]];
// a side panel: an outline of [x,y,z] on the outside, with a thickness toward the bike's middle
const panel = (pts, th = 0.016) => loft([pts, pts.map((p) => [p[0], p[1], p[2] - Math.sign(p[2]) * th])]);

// ---------------------------------------------------------------- wheels (axle along Z, centre at the origin)
function wheelGeometry(R, rt, width, rimR, spokes, disc) {
  const B = bag(), Rt = R - 0.008 - rt, n = Math.round(R * 86);
  const tyre = new THREE.TorusGeometry(Rt, rt, 8, 30); tyre.scale(1, 1, width / 2 / rt); B.add(tyre, COL.rubber);
  for (let i = 0; i < n; i++) { // knobs: a middle row and two shoulder rows
    const a = i / n * Math.PI * 2, b = a + Math.PI / n;
    const k = new THREE.BoxGeometry(0.03, 0.018, width * 0.36); k.rotateZ(a - Math.PI / 2); k.translate(Math.cos(a) * (R - 0.009), Math.sin(a) * (R - 0.009), 0); B.add(k, COL.rubber);
    for (const s of [-1, 1]) { const e = new THREE.BoxGeometry(0.028, 0.018, width * 0.24); e.rotateX(s * 0.7); e.rotateZ(b - Math.PI / 2); const r = Rt + rt * 0.72; e.translate(Math.cos(b) * r, Math.sin(b) * r, s * width * 0.36); B.add(e, COL.rubber); }
  }
  B.add(ringZ(rimR - 0.013, rimR + 0.011, -width * 0.33, width * 0.33, 30), COL.light, { flat: true });
  B.add(tube([0, 0, -0.07], [0, 0, 0.07], 0.026, 0.026, 10), COL.frame);
  for (const s of [-1, 1]) B.add(tube([0, 0, s * 0.04], [0, 0, s * 0.052], 0.046, 0.046, 12), COL.frame);
  for (let k = 0; k < spokes; k++) {
    const s = k % 2 ? 1 : -1, a = k / spokes * Math.PI * 2, b = a + (k % 4 < 2 ? 0.5 : -0.5);
    B.add(tube([Math.cos(a) * 0.044, Math.sin(a) * 0.044, s * 0.047], [Math.cos(b) * (rimR - 0.012), Math.sin(b) * (rimR - 0.012), s * 0.012], 0.0042, 0.0042, 4, true), COL.metal);
  }
  for (const d of disc) { // brake disc or sprocket: a ring on arms
    B.add(ringZ(d.r - d.w, d.r, d.z - 0.003, d.z + 0.003, d.seg || 24), d.col, { flat: true });
    for (let k = 0; k < 5; k++) { const a = k / 5 * Math.PI * 2 + 0.3, g = box(d.r - d.w - 0.02, 0.016, 0.005, (d.r - d.w + 0.03) / 2, 0, d.z); g.rotateZ(a); B.add(g, d.col); }
  }
  return B.geometry();
}

// ---------------------------------------------------------------- the head: one squarish egg, features laid on it
const HA = 0.118, HB = 0.15, HC = 0.108, HP = 2.5, HEAD_C = [0.015, 0.175, 0];
const egg = (dx, dy, dz, k = 1) => { const s = Math.pow(Math.pow(Math.abs(dx / HA), HP) + Math.pow(Math.abs(dy / HB), HP) + Math.pow(Math.abs(dz / HC), HP), -1 / HP) * k; return [dx * s, dy * s, dz * s]; };
const faceX = (y, z) => HA * Math.pow(Math.max(0.001, 1 - Math.pow(Math.abs(y / HB), HP) - Math.pow(Math.abs(z / HC), HP)), 1 / HP);
function eggGeometry(k, shape) { // shape(p, dir) may move a point
  const g = new THREE.SphereGeometry(1, 24, 16), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) { const d = [p.getX(i), p.getY(i), p.getZ(i)]; let q = egg(d[0], d[1], d[2], k); if (shape) q = shape(q, d); p.setXYZ(i, q[0] + HEAD_C[0], q[1] + HEAD_C[1], q[2] + HEAD_C[2]); }
  g.deleteAttribute('normal'); return g;
}
// a flat outline [u, v] laid on a curved surface: cut into small triangles, each corner put on the surface
function drape(pts, surf, depth = 2) {
  let tris = THREE.ShapeUtils.triangulateShape(pts.map((p) => new THREE.Vector2(p[0], p[1])), []).map((t) => t.map((i) => pts[i]));
  const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  for (let k = 0; k < depth; k++) { const n = []; for (const [a, b, c] of tris) { const ab = mid(a, b), bc = mid(b, c), ca = mid(c, a); n.push([a, ab, ca], [ab, b, bc], [ca, bc, c], [ab, bc, ca]); } tris = n; }
  const pos = []; for (const t of tris) for (const p of t) pos.push(...surf(p[0], p[1]));
  let g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.computeVertexNormals();
  let nx = 0; const na = g.attributes.normal.array; for (let i = 0; i < na.length; i += 3) nx += na[i];
  return nx < 0 ? flip(g) : g;
}
const decal = (pts, eps) => drape(pts, (z, y) => [faceX(y, z) + eps + HEAD_C[0], y + HEAD_C[1], z + HEAD_C[2]], 2);
// a lock of hair: rings along a path, [x, y, z, r]
function sweep(path, n = 8, flat = 1) {
  const P = path.map(V3), secs = [];
  for (let i = 0; i < P.length; i++) {
    const t = P[Math.min(P.length - 1, i + 1)].clone().sub(P[Math.max(0, i - 1)]).normalize(), u = new THREE.Vector3(1, 0, 0); if (Math.abs(t.x) > 0.9) u.set(0, 1, 0);
    u.addScaledVector(t, -u.dot(t)).normalize(); const w = new THREE.Vector3().crossVectors(t, u), r = path[i][3], ring = [];
    for (let j = 0; j < n; j++) { const a = j / n * Math.PI * 2, q = P[i].clone().addScaledVector(u, Math.cos(a) * r).addScaledVector(w, Math.sin(a) * r * flat); ring.push([q.x, q.y, q.z]); }
    secs.push(ring);
  }
  return loft(secs);
}
const oval = (cz, cy, rz, ry, n = 14, rot = 0) => { const o = []; for (let j = 0; j < n; j++) { const a = j / n * Math.PI * 2, x = Math.cos(a) * rz, y = Math.sin(a) * ry; o.push([cz + x * Math.cos(rot) - y * Math.sin(rot), cy + x * Math.sin(rot) + y * Math.cos(rot)]); } return o; };

function headGeometry() {
  const B = bag(), L = { line: 0.009, smooth: true }, WH = { gain: 2.2, smooth: true };
  B.add(eggGeometry(1), COL.skin, L);
  B.add(stack([[-0.05, 0.052, 0.055], [0.06, 0.05, 0.052]], 10), COL.skin, { smooth: true, line: 0.008 }); // neck
  // hair: a cap that stops at a hairline, lower at the back and in front of the ears
  const table = [[0, 0.086], [35, 0.078], [58, 0.0], [72, -0.012], [92, 0.034], [118, 0.0], [150, -0.075], [180, -0.085]];
  const hairline = (deg) => { for (let i = 0; i + 1 < table.length; i++) if (deg <= table[i + 1][0]) { const t = (deg - table[i][0]) / (table[i + 1][0] - table[i][0]); return table[i][1] + (table[i + 1][1] - table[i][1]) * t; } return -0.085; };
  B.add(eggGeometry(1.085, (q, d) => {
    const lim = hairline(Math.abs(Math.atan2(d[2], d[0])) * 180 / Math.PI); if (q[1] >= lim) return [q[0] - 0.006, q[1] + 0.004, q[2]];
    const k = Math.min(1, (lim - q[1]) / 0.03), s = 1 - 0.16 * k; return [(q[0] - 0.006) * s, lim - 0.004 * k, q[2] * s];
  }), COL.hair, L);
  B.add(ball(0.098, 0.09, 0.113, HEAD_C[0] - 0.048, HEAD_C[1] + 0.058, 0, 14, 9), COL.hair, L);  // a fuller back
  { // the centre parting: a dark line over the top, front to crown
    const pos = [], idx = [], n = 12;
    for (let i = 0; i <= n; i++) { const a = (40 + 100 * i / n) * Math.PI / 180, q = egg(Math.cos(a), Math.sin(a), 0, 1.1); for (const z of [-0.0045, 0.0045]) pos.push(q[0] - 0.006 + HEAD_C[0], q[1] + 0.004 + HEAD_C[1], z); }
    for (let i = 0; i < n; i++) { const k = i * 2; idx.push(k, k + 1, k + 3, k, k + 3, k + 2); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); B.add(g, COL.brow, { smooth: true });
  }
  // ears
  for (const s of [-1, 1]) { const e = ball(0.02, 0.036, 0.017, 0, 0, 0, 10, 7); e.rotateY(-s * 0.35); e.translate(HEAD_C[0] - 0.012, HEAD_C[1] - 0.012, s * 0.116); B.add(e, COL.skin, L); B.add(ball(0.008, 0.02, 0.006, HEAD_C[0] - 0.004, HEAD_C[1] - 0.012, s * 0.131, 8, 5), COL.skinDark, { smooth: true }); }
  // face
  for (const s of [-1, 1]) {
    B.add(decal(oval(s * 0.047, 0.012, 0.0235, 0.0205), 0.002), COL.line);
    B.add(decal(oval(s * 0.047, 0.012, 0.0200, 0.0170), 0.0035), COL.white, WH);
    B.add(decal(oval(s * 0.045, 0.011, 0.0100, 0.0140), 0.005), COL.eye);
    B.add(decal(oval(s * 0.045 - 0.004, 0.017, 0.0034, 0.0034, 8), 0.0065), COL.white, WH);
    B.add(decal(oval(s * 0.049, 0.05, 0.027, 0.0075, 12, -s * 0.13), 0.004), COL.brow);
  }
  const mouth = (w, d, lift) => { const o = [], n = 9; for (let j = 0; j <= n; j++) { const u = -1 + 2 * j / n; o.push([u * w, lift + 0.009 * u * u]); } for (let j = n; j >= 0; j--) { const u = -1 + 2 * j / n; if (Math.abs(u) < 0.999) o.push([u * w, lift + 0.009 * u * u - d * Math.sqrt(1 - u * u)]); } return o; };
  B.add(decal(mouth(0.049, 0.039, -0.060), 0.002), COL.line);
  B.add(decal(mouth(0.044, 0.032, -0.0635), 0.0036), COL.white, WH);
  B.add(decal(oval(0, -0.032, 0.011, 0.0028, 8), 0.003), COL.skinDark); // nose
  return B.geometry();
}

// ---------------------------------------------------------------- fine hair
// About 140 thin ribbons with pointed tips, in one mesh. At rest each lies on the hair cap: the top ones fall to
// each side of the centre parting, the back ones hang to the nape. The wind bends them in the vertex shader (HAIR_GLSL).
function hairGeometry() {
  const pos = [], nor = [], col = [], root = [], wide = [], info = [], index = [];
  let seedN = 7; const rnd = () => { seedN = (seedN + 0x6D2B79F5) | 0; let t = Math.imul(seedN ^ (seedN >>> 15), 1 | seedN); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const RI = [1 / (HA * HA), 1 / (HB * HB), 1 / (HC * HC)], BC = [-0.048, 0.058, 0], BR = [0.098, 0.09, 0.113];
  const unit = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
  const nrm = (q) => unit([q[0] * RI[0], q[1] * RI[1], q[2] * RI[2]]);
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  // where a ray from the middle of the head leaves the hair cap (and its fuller back), `lift` further out
  const surf = (d, lift) => {
    const u = unit(d), e = egg(u[0], u[1], u[2], 1.085); let r = Math.hypot(e[0], e[1], e[2]) - 0.006 * u[0] + 0.004 * u[1];
    let a = 0, b = 0, c = -1; for (let i = 0; i < 3; i++) { const k = 1 / (BR[i] * BR[i]); a += u[i] * u[i] * k; b -= 2 * u[i] * BC[i] * k; c += BC[i] * BC[i] * k; }
    const D = b * b - 4 * a * c; if (D > 0) r = Math.max(r, (-b + Math.sqrt(D)) / (2 * a));
    return [u[0] * (r + lift), u[1] * (r + lift), u[2] * (r + lift)];
  };
  const base = new THREE.Color(COL.hair), streak = new THREE.Color(0x623e29), N = 6;
  // one strand: walk from d0 over the cap along flow() until it is as low as yEnd; below yFree it leaves the skull and hangs
  function strand(d0, flow, yEnd, yFree, maxLen, lift, w0, skip, sheen) {
    let q = surf(d0, lift), last = null, len = 0; const path = [q], h = 0.004;
    while (len < maxLen && q[1] > yEnd) {
      let dir;
      if (q[1] > yFree) { const n = nrm(q), g = flow(q), k = g[0] * n[0] + g[1] * n[1] + g[2] * n[2]; dir = unit([g[0] - n[0] * k, g[1] - n[1] * k, g[2] - n[2] * k]); }
      else { const r = Math.hypot(q[0], q[2]) || 1; dir = unit([last[0] * 0.5 - 0.1 * q[0] / r, last[1] * 0.5 - 0.6, last[2] * 0.5 - 0.1 * q[2] / r]); }
      let nx = [q[0] + dir[0] * h, q[1] + dir[1] * h, q[2] + dir[2] * h]; if (q[1] > yFree) nx = surf(nx, lift);
      last = unit([nx[0] - q[0], nx[1] - q[1], nx[2] - q[2]]); q = nx; path.push(q); len += h;
    }
    const first = Math.round(skip * (path.length - 1)), n = path.length - 1 - first; if (n < 4) return;
    const L = n * h, seed = rnd(), tint = rnd() < 0.15 ? streak.clone() : base.clone().multiplyScalar(0.86 + 0.34 * rnd()), v0 = pos.length / 3, r0 = path[first];
    for (let j = 0; j <= N; j++) {
      const t = j / N, f = first + t * n, i0 = Math.min(path.length - 2, Math.floor(f)), u = f - i0, a = path[i0], b = path[i0 + 1];
      const c = [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u], tan = unit([b[0] - a[0], b[1] - a[1], b[2] - a[2]]), nn = nrm(c);
      const wd = unit(cross(nn, tan)), hw = w0 * (1 - Math.pow(t, 1.7)), shine = 1 + sheen * Math.exp(-Math.pow((t - 0.36) / 0.13, 2));
      for (const sgn of [-1, 1]) {
        pos.push(c[0] + HEAD_C[0], c[1] + HEAD_C[1], c[2] + HEAD_C[2]); nor.push(nn[0], nn[1], nn[2]); col.push(tint.r * shine, tint.g * shine, tint.b * shine);
        root.push(r0[0] + HEAD_C[0], r0[1] + HEAD_C[1], r0[2] + HEAD_C[2]); wide.push(wd[0] * hw * sgn, wd[1] * hw * sgn, wd[2] * hw * sgn); info.push(t * L, t, seed, hw * sgn);
      }
      if (j < N) { const k = v0 + j * 2; index.push(k, k + 3, k + 1, k, k + 2, k + 3); }
    }
  }
  const rad = Math.PI / 180;
  for (const side of [1, -1]) {
    // the top: from the parting down each side; the front ones clear of the forehead, the rear ones swept back
    for (let i = 0; i < 24; i++) {
      const u = i / 23, a = (37 + 104 * u) * rad, bs = -0.12 - 0.7 * u, d0 = [Math.cos(a), Math.sin(a), side * 0.07];
      strand(d0, () => [bs, -0.45 - 0.55 * Math.min(1, u * 3), side * 0.9], 0.088 - 0.078 * Math.min(1, u * 2.2) + 0.014 * rnd(), 0.012, 0.2, 0.009, 0.0075, 0, 0.3);
    }
    for (let i = 0; i < 22; i++) { // a second layer under it, starting part way down and reaching a little lower
      const u = (i + 0.5) / 22, a = (37 + 104 * u) * rad, bs = -0.16 - 0.66 * u, d0 = [Math.cos(a), Math.sin(a), side * 0.07];
      strand(d0, () => [bs, -0.45 - 0.55 * Math.min(1, u * 3), side * 0.9], 0.078 - 0.082 * Math.min(1, u * 2.2) + 0.014 * rnd(), 0.012, 0.22, 0.005, 0.0065, 0.38, 0);
    }
  }
  // the back: two rows round the back of the skull, hanging to the nape
  for (let i = 0; i < 24; i++) { const az = (-74 + 148 * i / 23) * rad, el = 50 * rad, c = Math.cos(az); strand([-c * Math.cos(el), Math.sin(el), Math.sin(az) * Math.cos(el)], () => [-0.1, -1, 0], -0.085 - 0.03 * c + 0.014 * rnd(), 0.035, 0.26, 0.009, 0.0075, 0, 0.3); }
  for (let i = 0; i < 22; i++) { const az = (-68 + 136 * i / 21) * rad, el = 20 * rad, c = Math.cos(az); strand([-c * Math.cos(el), Math.sin(el), Math.sin(az) * Math.cos(el)], () => [-0.1, -1, 0], -0.1 - 0.03 * c + 0.014 * rnd(), 0.035, 0.2, 0.005, 0.0065, 0, 0); }
  const g = new THREE.BufferGeometry(), put = (n, a, k) => g.setAttribute(n, new THREE.Float32BufferAttribute(a, k));
  put('position', pos, 3); put('normal', nor, 3); put('color', col, 3); put('aRoot', root, 3); put('aWide', wide, 3); put('aInfo', info, 4); g.setIndex(index);
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(HEAD_C[0] - 0.1, HEAD_C[1], 0), 0.5); // room for it to stream
  return g;
}
// position = the strand's middle line at rest, aRoot = its root, aWide = half its width across, aInfo = (metres along, 0..1 along, seed, half width)
const HAIR_GLSL = `
attribute vec3 aRoot; attribute vec3 aWide; attribute vec4 aInfo;
uniform float uWind; uniform float uPhase; uniform vec3 uDir; uniform vec3 uDown;
vec3 hairPos; vec3 hairNormal;
const vec3 HEAD_MID = vec3(${HEAD_C[0].toFixed(4)}, ${HEAD_C[1].toFixed(4)}, 0.0);
void hairBend() {
  float s = aInfo.x, t = aInfo.y, seed = aInfo.z;
  float k = smoothstep(0.0, 1.0, uWind * (1.35 + 0.7 * seed) - 0.1 * seed);            // each strand lets go at its own moment
  float kv = k * smoothstep(0.0, 0.22 + 0.3 * (1.0 - k), t);                           // the root end stays by the scalp
  vec3 r0 = aRoot - HEAD_MID, out0 = normalize(r0 - uDir * dot(r0, uDir) + vec3(0.0, 1e-4, 0.0));   // outward from the line the wind takes through his head
  vec3 d = normalize(uDir + uDown * 0.2 + (fract(seed * vec3(7.31, 13.73, 23.17)) - 0.5) * 0.12);   // back and a little down, fanned a little
  vec3 rr = normalize(out0 - d * dot(out0, d)), tt = cross(rr, d);
  float ph = uPhase * (0.8 + 0.5 * seed) + seed * 40.0 - s * 26.0, amp = uWind * t * t * (0.004 + 0.07 * s);
  vec3 b = d * s + uDown * (0.6 * s * s * (1.0 - 0.5 * uWind)) + rr * (sin(ph) * amp) + tt * (sin(ph * 1.31 + 1.7) * amp * 0.7);
  vec3 a = position - aRoot;
  vec3 m = mix(a, b, kv);
  m *= mix(length(a), length(b), kv) / max(length(m), 1e-5);                           // bend, do not shrink
  vec3 c = aRoot + m - HEAD_MID;                                                       // slide over the skull, never through it
  vec3 q = abs(c / (vec3(c.x < 0.0 ? ${(HA * 1.2).toFixed(4)} : ${(HA * 1.11).toFixed(4)}, ${(HB * 1.11).toFixed(4)}, ${(HC * 1.11).toFixed(4)}) * (1.0 + 0.05 * seed)));
  float f = pow(pow(q.x, 2.5) + pow(q.y, 2.5) + pow(q.z, 2.5), 0.4);
  c *= mix(1.0, max(1.0, 1.0 / max(f, 0.2)), kv);
  hairPos = HEAD_MID + c + mix(aWide, tt * aInfo.w, kv);                               // the ribbon stays flat to the head, as a sheet does
  hairNormal = normalize(mix(normal, rr, kv));
}
`;

// ---------------------------------------------------------------- build
export function buildRider(opts = {}) {
  const shadows = opts.shadows !== false;
  const grad = new THREE.DataTexture(new Uint8Array([150, 150, 150, 255, 255, 255, 255, 255]), 2, 1); grad.minFilter = grad.magFilter = THREE.NearestFilter; grad.needsUpdate = true;
  const toon = new THREE.MeshToonMaterial({ vertexColors: true, gradientMap: grad });
  const lampMat = new THREE.MeshBasicMaterial({ color: COL.lamp }), tailMat = new THREE.MeshBasicMaterial({ color: COL.tail });
  const lampBase = new THREE.Color(COL.lamp), tailBase = new THREE.Color(COL.tail);
  const mesh = (geo, name, mat = toon, cast = true) => { const m = new THREE.Mesh(geo, mat); m.name = name; m.castShadow = shadows && cast; m.receiveShadow = shadows && mat === toon; return m; };
  const node = (name, parent) => { const o = new THREE.Object3D(); o.name = name; if (parent) parent.add(o); return o; };

  const group = new THREE.Group(); group.name = 'rider';
  const lean = node('lean', group), pitch = node('pitch', lean), chassis = node('chassis', pitch);
  const rearContact = node('rearContact', group);
  const O = { line: 0.007, flat: true }, OD = { line: 0.007, flat: true, mirror: true }; // outlined bodywork

  // ----- wheels
  const rearWheel = mesh(wheelGeometry(RR, 0.048, 0.115, 0.232, 24, [{ r: 0.108, w: 0.022, z: -0.072, col: COL.light, seg: 18 }, { r: 0.105, w: 0.03, z: 0.07, col: COL.metal }]), 'rearWheel');
  rearWheel.position.set(0, RR, 0); pitch.add(rearWheel);
  const frontWheel = mesh(wheelGeometry(RF, 0.037, 0.085, 0.27, 28, [{ r: 0.125, w: 0.032, z: -0.06, col: COL.metal }]), 'frontWheel');

  // ----- chassis: frame, engine, bodywork, and the feet that never leave the pegs
  {
    const C = bag(), fr = COL.frame;
    C.add(tube([1.089, 0.964, 0], [1.021, 1.098, 0], 0.034, 0.034, 10), fr);
    C.add(pipe([[1.04, 1.03, 0.04], [0.86, 0.90, 0.095], [0.60, 0.78, 0.105], [0.52, 0.60, 0.10], [0.53, 0.43, 0.09], [0.60, 0.30, 0.07]], 0.021), fr, { mirror: true });
    C.add(tube([1.075, 0.975, 0], [0.985, 0.62, 0], 0.023), fr);
    C.add(pipe([[0.985, 0.62, 0], [0.93, 0.33, 0.07], [0.60, 0.29, 0.07]], 0.017), fr, { mirror: true });
    C.add(pipe([[0.58, 0.83, 0.09], [-0.06, 0.885, 0.075]], 0.013), fr, { mirror: true });
    C.add(pipe([[0.50, 0.58, 0.10], [0.02, 0.87, 0.08]], 0.013), fr, { mirror: true });
    C.add(box(0.36, 0.014, 0.18, 0.76, 0.272, 0), COL.gray);                                   // skid plate
    // engine
    const side = [[0.55, 0.33], [0.62, 0.30], [0.86, 0.30], [0.92, 0.36], [0.92, 0.50], [0.80, 0.54], [0.58, 0.52]];
    C.add(loft([side.map((p) => [p[0], p[1], -0.1]), side.map((p) => [p[0], p[1], 0.1])]), COL.engine, { flat: true });
    C.add(box(0.13, 0.20, 0.14, 0.815, 0.63, 0, -0.2), COL.engine);
    for (let i = 0; i < 4; i++) C.add(box(0.15, 0.012, 0.165, 0.80 + i * 0.011, 0.565 + i * 0.045, 0, -0.2), COL.frame);
    C.add(box(0.16, 0.07, 0.155, 0.84, 0.755, 0, -0.2), COL.gray);
    C.add(tube([0.70, 0.42, 0.095], [0.70, 0.42, 0.128], 0.088, 0.08, 14), COL.light);         // clutch cover, right
    C.add(tube([0.76, 0.42, -0.095], [0.76, 0.42, -0.128], 0.072, 0.064, 14), COL.light);      // ignition cover, left
    C.add(tube([0.575, 0.445, -0.07], [0.575, 0.445, -0.115], 0.05, 0.045, 10), COL.gray);     // sprocket cover
    C.add(box(0.14, 0.13, 0.13, 0.60, 0.68, 0), COL.frame);                                    // airbox
    C.add(box(0.035, 0.23, 0.07, 0.975, 0.85, 0.115, -0.2), COL.engine, { mirror: true });     // radiators
    C.add(tube([0.52, 0.82, 0], [0.45, 0.47, 0], 0.022, 0.022, 8), COL.gray);                  // shock
    C.add(tube([0.51, 0.77, 0], [0.465, 0.545, 0], 0.04, 0.04, 8), COL.deep);
    // pegs, pedals, stand
    C.add(box(0.07, 0.016, 0.1, PEG[0], PEG[1] - 0.009, 0.2), COL.light, { mirror: true });
    C.add(tube([0.52, 0.40, 0.1], [0.5, 0.385, 0.16], 0.012), fr, { mirror: true });
    C.add(pipe([[0.50, 0.36, 0.13], [0.64, 0.375, 0.15], [0.66, 0.38, 0.19]], 0.009, 5), COL.light);   // brake pedal
    C.add(pipe([[0.62, 0.41, -0.13], [0.68, 0.405, -0.15], [0.68, 0.405, -0.2]], 0.009, 5), COL.light); // gear lever
    C.add(tube([0.53, 0.35, -0.13], [0.27, 0.30, -0.165], 0.011), fr);                           // side stand, folded
    // exhaust, up the right side
    C.add(bend([[0.905, 0.73, 0.02], [0.985, 0.68, 0.07], [0.985, 0.57, 0.11], [0.86, 0.555, 0.118], [0.62, 0.58, 0.118], [0.46, 0.615, 0.132], [0.36, 0.64, 0.15]], 0.021, 22, 7), COL.light, { smooth: true });
    C.add(tube([0.37, 0.637, 0.15], [-0.17, 0.772, 0.15], 0.046, 0.05, 10), COL.metal, { line: 0.006 });
    C.add(tube([-0.17, 0.772, 0.15], [-0.2, 0.78, 0.15], 0.042, 0.03, 10), fr);
    // seat and tank
    C.add(loft([slab(0.0, 0.945, 0.065, 0.90), slab(0.2, 0.93, 0.085, 0.87), slab(0.42, 0.92, 0.085, 0.86), slab(0.62, 0.945, 0.075, 0.88), slab(0.76, 0.99, 0.06, 0.93), slab(0.84, 1.02, 0.045, 0.98)]), COL.seat, O);
    C.add(loft([slab(0.58, 0.935, 0.098, 0.80), slab(0.78, 0.985, 0.115, 0.82), slab(0.92, 1.045, 0.11, 0.86), slab(1.0, 1.045, 0.08, 0.92)]), COL.orange, O);
    C.add(tube([0.93, 1.04, 0], [0.93, 1.062, 0], 0.028, 0.028, 10), fr);                      // filler cap
    // shrouds
    C.add(panel([[0.70, 1.0, 0.105], [0.97, 1.035, 0.128], [1.02, 0.93, 0.165], [1.0, 0.74, 0.178], [0.93, 0.70, 0.165], [0.86, 0.80, 0.14], [0.72, 0.87, 0.11]], 0.02), COL.orange, OD);
    C.add(panel([[0.90, 0.89, 0.165], [0.99, 0.90, 0.181], [0.985, 0.78, 0.186], [0.94, 0.76, 0.178]], 0.004), COL.deep, { flat: true, mirror: true });
    // side panels (the right one is cut away above the silencer)
    const pl = [[0.50, 0.90, -0.115], [0.10, 0.915, -0.115], [-0.14, 0.93, -0.10], [-0.05, 0.80, -0.125], [0.16, 0.70, -0.135], [0.40, 0.72, -0.13], [0.52, 0.80, -0.12]];
    const pr = [[0.50, 0.90, 0.115], [0.10, 0.915, 0.115], [-0.14, 0.93, 0.10], [-0.08, 0.85, 0.118], [0.14, 0.80, 0.128], [0.40, 0.77, 0.128], [0.52, 0.80, 0.12]];
    C.add(panel(pl), COL.orange, O); C.add(panel(pr), COL.orange, O);
    C.add(panel([[0.37, 0.87, -0.127], [0.07, 0.885, -0.124], [0.0, 0.82, -0.131], [0.17, 0.745, -0.138], [0.37, 0.76, -0.136]], 0.005), COL.deep, { flat: true });
    C.add(panel([[0.37, 0.87, 0.125], [0.07, 0.885, 0.123], [0.02, 0.85, 0.125], [0.17, 0.82, 0.131], [0.37, 0.80, 0.132]], 0.005), COL.deep, { flat: true });
    // rear mudguard and the block under its tip that carries the tail light
    C.add(loft([arch(0.12, 0.895, 0.085, 0.035), arch(0.0, 0.925, 0.09, 0.035), arch(-0.15, 0.95, 0.085, 0.035), arch(-0.28, 0.975, 0.075, 0.03), arch(-0.37, 0.99, 0.055, 0.022)]), COL.orange, O);
    C.add(box(0.07, 0.035, 0.085, -0.325, 0.945, 0, 0.12), fr);
    C.add(box(0.30, 0.02, 0.15, 0.1, 0.86, 0, -0.12), fr);                                     // inner guard under the seat
    // his shoes, on the pegs
    for (const s of [-1, 1]) {
      const F = bag(), sx = (x, top, hw, bot) => [[x, bot, -hw], [x, top - 0.012, -hw], [x, top, -hw * 0.6], [x, top, hw * 0.6], [x, top - 0.012, hw], [x, bot, hw]];
      F.add(loft([sx(-0.085, -0.066, 0.036, -0.098), sx(-0.07, -0.064, 0.046, -0.098), sx(0.0, -0.064, 0.052, -0.098), sx(0.13, -0.064, 0.056, -0.098), sx(0.2, -0.066, 0.046, -0.098), sx(0.222, -0.07, 0.03, -0.096)]), COL.sole, { smooth: true, line: 0.008 });
      F.add(loft([sx(-0.078, 0.035, 0.036, -0.07), sx(-0.03, 0.05, 0.047, -0.07), sx(0.03, 0.04, 0.05, -0.07), sx(0.085, -0.002, 0.052, -0.07), sx(0.15, -0.026, 0.052, -0.07), sx(0.2, -0.036, 0.042, -0.07), sx(0.218, -0.05, 0.028, -0.07)]), COL.shoe, { smooth: true, line: 0.008 });
      const m = new THREE.Matrix4().makeRotationY(-s * 0.1).setPosition(ANKLE[0], PEG[1] + 0.098, s * ANKLE[2]);
      for (const g of F.list) C.list.push(g.applyMatrix4(m));
    }
    chassis.add(mesh(C.geometry(), 'chassisBody'));
  }
  const tailLight = mesh(box(0.014, 0.03, 0.075), 'tailLight', tailMat, false); tailLight.position.set(-0.364, 0.94, 0); tailLight.rotation.z = 0.12; chassis.add(tailLight);
  const exhaust = node('exhaust', chassis); exhaust.position.set(-0.205, 0.782, 0.15);

  // ----- swingarm and chain
  const swingarm = node('swingarm', chassis); swingarm.position.set(PIVX, PIVY, 0);
  {
    const S = bag(), back = new THREE.Matrix4().makeTranslation(-PIVX, -PIVY, 0), o = { m: back, flat: true };
    for (const s of [-1, 1]) S.add(loft([[[0.55, 0.465, s * 0.085], [0.55, 0.395, s * 0.085], [0.55, 0.395, s * 0.12], [0.55, 0.465, s * 0.12]], [[0.3, 0.42, s * 0.098], [0.3, 0.355, s * 0.098], [0.3, 0.355, s * 0.128], [0.3, 0.42, s * 0.128]], [[-0.04, 0.35, s * 0.098], [-0.04, 0.3, s * 0.098], [-0.04, 0.3, s * 0.126], [-0.04, 0.35, s * 0.126]]]), COL.light, o);
    S.add(box(0.07, 0.05, 0.2, 0.43, 0.41, 0, 0.19), COL.light, o);
    S.add(tube([0, RR, -0.135], [0, RR, 0.135], 0.014, 0.014, 8), COL.frame, { m: back });
    S.add(box(0.06, 0.045, 0.03, 0.065, 0.415, 0.075), COL.frame, o);                            // rear caliper
    // chain, on the left
    const top = [[0.575, 0.48, -0.072], [0.0, RR + 0.105, -0.072]], bot = [[0.575, 0.41, -0.072], [0.0, RR - 0.105, -0.072]];
    for (const r of [top, bot]) S.add(tube(r[0], r[1], 0.009, 0.009, 4), COL.gray, { m: back });
    S.add(box(0.26, 0.022, 0.03, 0.36, 0.45, -0.072, 0.115), COL.frame, o);                      // chain guard
    S.add(box(0.07, 0.06, 0.035, 0.1, 0.25, -0.072, 0.19), COL.deep, o);                         // chain guide
    swingarm.add(mesh(S.geometry(), 'swingarmBody'));
  }

  // ----- front end: everything that turns with the bars
  const steerBase = node('steerBase', chassis); steerBase.position.set(HX, HY, 0); steerBase.rotation.z = RAKE;
  const steer = node('steer', steerBase), forkLower = node('forkLower', steer);
  const toFork = new THREE.Matrix4().makeRotationZ(RAKE).setPosition(HX, HY, 0).invert(); // chassis coordinates -> fork frame
  const inFork = (x, y) => [(x - HX) * CRK + (y - HY) * SRK, -(x - HX) * SRK + (y - HY) * CRK];
  let headlight, headlightTarget;
  {
    const F = bag(), fr = COL.frame, tx = AXLE_LX;
    for (const s of [-1, 1]) F.add(tube([tx, -0.44, s * 0.1], [tx, 0.04, s * 0.1], 0.03, 0.03, 10), COL.engine);    // upper tubes
    F.add(box(0.12, 0.032, 0.27, 0.022, 0.012, 0), fr); F.add(box(0.12, 0.036, 0.27, 0.022, -0.165, 0), fr);        // triple clamps
    for (const s of [-1, 1]) F.add(box(0.03, 0.045, 0.035, -0.012, 0.05, s * 0.06), COL.light);                     // bar mounts
    // bars, grips, levers (designed in chassis coordinates)
    const bar = [[GRIP[0] - 0.006, GRIP[1] + 0.004, -0.415], [GRIP[0] + 0.004, GRIP[1] - 0.002, -0.3], [0.96, 1.172, -0.2], [0.988, 1.152, -0.1], [0.992, 1.15, 0], [0.988, 1.152, 0.1], [0.96, 1.172, 0.2], [GRIP[0] + 0.004, GRIP[1] - 0.002, 0.3], [GRIP[0] - 0.006, GRIP[1] + 0.004, 0.415]];
    F.add(pipe(bar, 0.012, 7), COL.light, { m: toFork });
    F.add(tube([0.968, 1.188, -0.17], [0.968, 1.188, 0.17], 0.009, 0.009, 6), COL.light, { m: toFork });
    F.add(box(0.05, 0.05, 0.2, 0.968, 1.19, 0), COL.deep, { m: toFork, line: 0.005 });                                // bar pad
    for (const s of [-1, 1]) {
      F.add(tube([bar[7][0], bar[7][1], s * 0.295], [bar[8][0], bar[8][1], s * 0.418], 0.0185, 0.0185, 8), COL.black, { m: toFork });
      F.add(box(0.03, 0.028, 0.03, 0.952, 1.176, s * 0.265), fr, { m: toFork });
      F.add(pipe([[0.962, 1.172, s * 0.268], [0.994, 1.166, s * 0.285], [0.985, 1.168, s * 0.405]], 0.006, 5), COL.metal, { m: toFork });
    }
    // number plate with the lamp in it (fork frame: x out of the plate, y up the fork)
    const plate = [[0.1, -0.1], [0.1, 0.1], [0.02, 0.142], [-0.1, 0.136], [-0.2, 0.092], [-0.2, -0.092], [-0.1, -0.136], [0.02, -0.142]];
    F.add(loft([plate.map((p) => [0.07, p[0], p[1]]), plate.map((p) => [0.124, p[0], p[1]]), plate.map((p) => [0.138, p[0] * 0.86 - 0.004, p[1] * 0.86])]), COL.orange, O);
    F.add(box(0.008, 0.112, 0.165, 0.139, -0.085, 0), COL.black);
    // high front mudguard
    F.add(loft([arch(1.0, 0.80, 0.055, 0.02), arch(1.07, 0.895, 0.064, 0.022), arch(1.14, 0.925, 0.07, 0.025), arch(1.25, 0.932, 0.096, 0.032), arch(1.42, 0.917, 0.102, 0.034), arch(1.6, 0.878, 0.09, 0.03), arch(1.75, 0.825, 0.058, 0.02)]), COL.orange, { ...O, m: toFork });
    steer.add(mesh(F.geometry(), 'forkBody'));
    headlight = mesh(box(0.012, 0.088, 0.14), 'headlight', lampMat, false); headlight.position.set(0.142, -0.085, 0); steer.add(headlight);
    headlightTarget = node('headlightTarget', headlight); headlightTarget.position.set(Math.cos(-RAKE - 0.1) * 8, Math.sin(-RAKE - 0.1) * 8, 0);
    // the part that slides: lower tubes, guards, axle, caliper, wheel
    const Lw = bag();
    for (const s of [-1, 1]) {
      Lw.add(tube([tx, AXLE_LY + 0.04, s * 0.1], [tx, -0.27, s * 0.1], 0.023, 0.023, 8), COL.metal);
      Lw.add(box(0.06, 0.1, 0.05, tx + 0.004, AXLE_LY + 0.015, s * 0.1), COL.gray);
      Lw.add(loft([[[tx + 0.03, AXLE_LY + 0.03, s * 0.068], [tx + 0.045, AXLE_LY + 0.03, s * 0.1], [tx + 0.03, AXLE_LY + 0.03, s * 0.132], [tx + 0.022, AXLE_LY + 0.03, s * 0.1]], [[tx + 0.03, AXLE_LY + 0.4, s * 0.068], [tx + 0.045, AXLE_LY + 0.4, s * 0.1], [tx + 0.03, AXLE_LY + 0.4, s * 0.132], [tx + 0.022, AXLE_LY + 0.4, s * 0.1]]]), COL.deep, { flat: true, line: 0.005 });
    }
    Lw.add(tube([tx, AXLE_LY, -0.125], [tx, AXLE_LY, 0.125], 0.013, 0.013, 8), COL.frame);
    Lw.add(box(0.05, 0.075, 0.03, tx - 0.045, AXLE_LY + 0.1, -0.07), COL.frame);
    forkLower.add(mesh(Lw.geometry(), 'forkLowerBody'));
    frontWheel.position.set(AXLE_LX, AXLE_LY, 0); forkLower.add(frontWheel);
  }
  const gripL = inFork(GRIP[0], GRIP[1]);                       // grip centre in the fork frame (x, y); z is +-GRIP[2]
  const barAxis = (() => { const a = inFork(HX - 0.136, HY + 0.073); return new THREE.Vector3(a[0], a[1], 1).normalize(); })(); // right grip, pointing out

  // ----- the rider (children of the chassis; every joint is worked out in the chassis frame)
  const LN = { smooth: true, line: 0.011 };
  const pelvis = node('pelvis', chassis), chest = node('chest', pelvis), head = node('head', chest);
  chest.position.set(0, CHEST_Y, 0); head.position.set(NECK[0], NECK[1], NECK[2]); head.scale.setScalar(HEAD_SCALE);
  pelvis.rotation.order = chest.rotation.order = head.rotation.order = 'YXZ';
  {
    const P = bag();
    P.add(stack([[-0.105, 0.08, 0.125, -0.012], [-0.06, 0.108, 0.162, -0.012], [0.0, 0.112, 0.168, -0.006], [0.08, 0.104, 0.158]], 12), COL.scrub, LN);            // trousers seat
    P.add(stack([[-0.06, 0.134, 0.196, -0.004], [-0.04, 0.138, 0.2, -0.004], [0.08, 0.116, 0.172], [0.19, 0.108, 0.162], [0.3, 0.108, 0.162]], 12), COL.scrub, LN); // scrub top, hem to waist
    pelvis.add(mesh(P.geometry(), 'pelvisBody'));
    const Cb = bag(), lv = [[-0.05, 0.108, 0.16], [0.06, 0.118, 0.178], [0.15, 0.116, 0.19], [0.215, 0.1, 0.176], [0.262, 0.07, 0.11], [0.285, 0.055, 0.075]];
    Cb.add(stack(lv, 14), COL.scrub, LN);
    Cb.add(stack([[0.262, 0.07, 0.085, 0.004], [0.292, 0.058, 0.066, 0.004]], 12), COL.scrubDark, { smooth: true });   // neck band, seen from behind
    // V neck, its trim and the pocket: laid on the chest's front
    const at = (y, z) => { let i = 0; while (i + 2 < lv.length && y > lv[i + 1][0]) i++; const a = lv[i], b = lv[i + 1], t = (y - a[0]) / (b[0] - a[0]), rx = a[1] + (b[1] - a[1]) * t, rz = a[2] + (b[2] - a[2]) * t; return rx * Math.sqrt(Math.max(0.01, 1 - (z / rz) * (z / rz))); };
    const lay = (pts, eps) => drape(pts, (z, y) => [at(y, z) + eps, y, z], 3);
    Cb.add(lay([[0, 0.135], [0.07, 0.262], [0.035, 0.27], [0, 0.272], [-0.035, 0.27], [-0.07, 0.262]], 0.004), COL.scrubDark, { smooth: true });
    Cb.add(lay([[0, 0.162], [0.05, 0.264], [0, 0.272], [-0.05, 0.264]], 0.007), COL.skin, { smooth: true });
    const bar = (z0, y0, z1, y1, w) => { const dz = z1 - z0, dy = y1 - y0, l = Math.hypot(dz, dy), nz = -dy / l * w, ny = dz / l * w; return lay([[z0 - nz, y0 - ny], [z1 - nz, y1 - ny], [z1 + nz, y1 + ny], [z0 + nz, y0 + ny]], 0.004); };
    for (const b of [[-0.125, 0.14, -0.06, 0.14], [-0.06, 0.14, -0.06, 0.118], [-0.06, 0.118, -0.125, 0.118], [-0.125, 0.118, -0.125, 0.14]]) Cb.add(bar(b[0], b[1], b[2], b[3], 0.0028), COL.scrubDark); // pocket, on his left
    chest.add(mesh(Cb.geometry(), 'chestBody'));
    head.add(mesh(headGeometry(), 'headBody'));
  }
  // his hair: the cap on the head mesh, and over it one mesh of fine strands that the wind bends (see hairGeometry)
  const hairU = { uWind: { value: 0 }, uPhase: { value: 0 }, uDir: { value: new THREE.Vector3(-1, 0, 0) }, uDown: { value: new THREE.Vector3(0, -1, 0) } };
  const hairMat = toon.clone(); hairMat.side = THREE.DoubleSide;
  hairMat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, hairU);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\n' + HAIR_GLSL)
      .replace('#include <beginnormal_vertex>', 'hairBend();\nvec3 objectNormal = hairNormal;')
      .replace('#include <begin_vertex>', 'vec3 transformed = hairPos;');
  };
  hairMat.customProgramCacheKey = () => 'rider-hair';
  const hair = mesh(hairGeometry(), 'hair', hairMat, false); hair.receiveShadow = shadows; head.add(hair);
  const limb = (name, build) => { const B = bag(); build(B); const m = mesh(B.geometry(), name); chassis.add(m); return m; };
  const upperArm = (name) => limb(name, (B) => {
    B.add(stack([[-0.1, 0.045, 0.045], [-0.2, 0.043, 0.043], [-UPPER, 0.04, 0.04]], 9), COL.skin, LN);
    B.add(ball(0.043, 0.043, 0.043, 0, -UPPER, 0, 9, 6), COL.skin, LN);
    B.add(stack([[0.05, 0.03, 0.034], [0.03, 0.052, 0.054], [-0.03, 0.062, 0.063], [-0.165, 0.064, 0.064], [-0.172, 0.054, 0.054]], 10), COL.scrub, LN); // short sleeve
  });
  const foreArm = (name) => limb(name, (B) => B.add(stack([[0.01, 0.041, 0.041], [-0.09, 0.041, 0.039], [-0.21, 0.032, 0.03], [-FORE - 0.012, 0.029, 0.027]], 9), COL.skin, LN));
  const hand = (name, s) => limb(name, (B) => { // s = +1 right, -1 left; the bar or the handle runs along local Z through (-0.015, -0.075)
    const fist = []; for (const z of [-0.047, -0.03, 0.03, 0.047]) { const k = Math.abs(z) > 0.04 ? 0.8 : 1, r = []; for (let j = 0; j < 9; j++) { const a = j / 9 * Math.PI * 2; r.push([-0.013 + Math.cos(a) * 0.036 * k, -0.072 + Math.sin(a) * 0.043 * k, z]); } fist.push(r); }
    B.add(loft(fist), COL.skin, LN);
    B.add(stack([[0.0, 0.03, 0.03], [-0.045, 0.03, 0.038, -0.004]], 8), COL.skin, { smooth: true, line: 0.009 });
    B.add(ball(0.016, 0.03, 0.016, -0.04, -0.062, -s * 0.05, 7, 5), COL.skin, LN);              // thumb
  });
  const thigh = (name) => limb(name, (B) => { B.add(stack([[0.03, 0.085, 0.085], [-0.06, 0.092, 0.09], [-0.26, 0.08, 0.078], [-THIGH, 0.07, 0.068]], 10), COL.scrub, LN); B.add(ball(0.07, 0.07, 0.068, 0, -THIGH, 0, 10, 7), COL.scrub, LN); });
  const shin = (name) => limb(name, (B) => B.add(stack([[0.01, 0.068, 0.066], [-0.16, 0.066, 0.064], [-0.36, 0.064, 0.062], [-0.395, 0.066, 0.064]], 10), COL.scrub, LN));
  const R = { upper: upperArm('rightUpperArm'), fore: foreArm('rightForearm'), hand: hand('rightHand', 1), thigh: thigh('rightThigh'), shin: shin('rightShin') };
  const Lf = { upper: upperArm('leftUpperArm'), fore: foreArm('leftForearm'), hand: hand('leftHand', -1), thigh: thigh('leftThigh'), shin: shin('leftShin') };

  // ----- the squeegee: handle along local +Z from the grip, a head that swivels at the handle's end
  const squeegee = node('squeegee', chassis), squeegeeHead = node('squeegeeHead', squeegee), squeegeeTip = node('squeegeeTip', squeegeeHead);
  squeegeeHead.position.set(0, 0, HANDLE); squeegeeTip.position.set(0, 0, EDGE);
  {
    const H = bag(), o = { line: 0.007 };                                                        // bold and dark, to show on a white screen
    H.add(tube([0, 0, 0.06], [0, 0, HANDLE - 0.02], 0.015, 0.015, 8), COL.deep, o);
    H.add(tube([0, 0, -0.125], [0, 0, 0.075], 0.02, 0.02, 8), COL.black, o);
    H.add(tube([0, 0, HANDLE - 0.07], [0, 0, HANDLE], 0.018, 0.024, 8), COL.black, o);
    squeegee.add(mesh(H.geometry(), 'squeegeeHandle'));
    const T = bag();
    T.add(box(0.11, 0.044, 0.04, 0, 0, 0.0), COL.black, { line: 0.006 });                        // yoke
    T.add(box(0.45, 0.04, 0.038, 0, 0, 0.028), COL.orange, { line: 0.008 });                     // channel
    T.add(box(0.46, 0.03, 0.07, 0, 0, EDGE - 0.035), COL.black, { line: 0.006 });                // rubber: a thick black blade
    squeegeeHead.add(mesh(T.geometry(), 'squeegeeBlade'));
  }

  // ---------------------------------------------------------------- pose
  const S = { spin: 0, wheelie: 0, lean: 0, steer: 0, suspension: 0, swing: 0, look: 0, throttle: 0, stow: 0, wind: 0, time: 0, stand: 0 };
  const KEYS = Object.keys(S);
  const v = () => new THREE.Vector3();
  const mP = new THREE.Matrix4(), mC = new THREE.Matrix4(), mB = new THREE.Matrix4();
  const sR = v(), sL = v(), hR = v(), hL = v(), kn = v(), an = v(), el = v(), wr = v(), end = v(), pole = v(), hint = v();
  const gR = v(), gL = v(), bR = v(), bL = v(), wB = v(), wF = v(), dF = v(), d0 = v(), d1 = v(), pv = v(), fa = v(), gp = v();
  const tx = v(), ty = v(), tz = v(), t1 = v(), t2 = v(), anR = new THREE.Vector3(ANKLE[0], ANKLE[1], ANKLE[2]), anL = new THREE.Vector3(ANKLE[0], ANKLE[1], -ANKLE[2]);
  const ARM_MAX = (UPPER + FORE) * 0.998 + 0.045, LEG_MAX = (THIGH + SHIN) * 0.99; // how far a grip may be from a shoulder, an ankle from a hip
  const qA = new THREE.Quaternion(), qB = new THREE.Quaternion(), qS = new THREE.Quaternion(), qT = new THREE.Quaternion();
  { tz.set(EDGE_DIR[0], EDGE_DIR[1], EDGE_DIR[2]).normalize(); tx.set(0, 0, 1); ty.crossVectors(tz, tx); qT.setFromRotationMatrix(mB.makeBasis(tx, ty, tz)); }
  const TIP_PIVOT = new THREE.Vector3(SWING_TIP.x, SWING_TIP.y, SWING_TIP.z).addScaledVector(tz.set(EDGE_DIR[0], EDGE_DIR[1], EDGE_DIR[2]).normalize(), -EDGE);
  const FWD = new THREE.Vector3(1, 0, 0), UPV = new THREE.Vector3(0, 1, 0), ZR = new THREE.Vector3(0, 0, 1), THIGH_HINT = new THREE.Vector3(0.3, 1, 0);
  const clamp = (x, a, b) => (x < a ? a : x > b ? b : x), smooth = (x) => { x = clamp(x, 0, 1); return x * x * (3 - 2 * x); };

  const setBasis = (q, X, Y, Z) => q.setFromRotationMatrix(mB.makeBasis(X, Y, Z));
  // local -Y runs a -> b; local +X as near to h as it can be
  function aim(o, a, b, h) {
    ty.subVectors(a, b).normalize(); tx.copy(h).addScaledVector(ty, -h.dot(ty)); if (tx.lengthSq() < 1e-8) tx.set(ty.y, -ty.x, 0); tx.normalize();
    tz.crossVectors(tx, ty); setBasis(o.quaternion, tx, ty, tz); o.position.copy(a);
  }
  // two bones from a toward t, bending toward p; writes the middle joint and where the end got to. With pull, a is dragged after a target out of reach
  function reach(a, t, l1, l2, p, mid, out, pull) {
    t1.subVectors(t, a); let d = t1.length(); if (d < 1e-6) { t1.set(1, 0, 0); d = 1e-6; } t1.multiplyScalar(1 / d);
    const max = (l1 + l2) * 0.998; if (d > max && pull) { a.addScaledVector(t1, d - max); d = max; }
    d = clamp(d, Math.abs(l1 - l2) + 1e-3, max); const x = (l1 * l1 - l2 * l2 + d * d) / (2 * d), h = Math.sqrt(Math.max(0, l1 * l1 - x * x));
    t2.copy(p).addScaledVector(t1, -p.dot(t1)); if (t2.lengthSq() < 1e-8) t2.set(0, -1, 0); t2.normalize();
    mid.copy(a).addScaledVector(t1, x).addScaledVector(t2, h); out.copy(a).addScaledVector(t1, d);
  }
  const turnZ = (a, r) => { const c = Math.cos(r), s = Math.sin(r), x = a.x * c - a.y * s; a.y = a.x * s + a.y * c; a.x = x; return a; };
  // a point or a direction in the fork frame -> chassis frame, with the bars turned
  function fromFork(out, x, y, z, point) {
    const c = Math.cos(S.steer), s = Math.sin(S.steer), x2 = x * c + z * s, z2 = -x * s + z * c;
    out.set(x2 * CRK - y * SRK, x2 * SRK + y * CRK, z2); if (point) { out.x += HX; out.y += HY; } return out;
  }
  // a hand on a grip: g grip centre, b the bar's direction toward his right, s the shoulder; writes the wrist and the hand's turn
  function onBar(g, b, s, side, roll, W, q) {
    t1.set(g.x - s.x + 0.02, g.y - s.y + 0.24, g.z - s.z - side * 0.1); t1.addScaledVector(b, -t1.dot(b)).normalize(); // hand points from a guessed elbow to the grip
    if (roll) { t2.crossVectors(b, t1); t1.multiplyScalar(Math.cos(roll)).addScaledVector(t2, Math.sin(roll)); }
    ty.copy(t1).negate(); tz.copy(b); tx.crossVectors(ty, tz); setBasis(q, tx, ty, tz);
    W.copy(g).addScaledVector(tx, 0.015).addScaledVector(t1, -HAND);
  }

  function pose(p) {
    if (p) for (let i = 0; i < KEYS.length; i++) { const k = KEYS[i], x = p[k]; if (x !== undefined && x === x) S[k] = x; }
    const w = S.wheelie, e = clamp(w, 0, 1.2), sw = clamp(S.swing, 0, 1), st = smooth(S.stow), free = 1 - st, thr = clamp(S.throttle, 0, 1);

    // --- the bike
    lean.rotation.x = S.lean; pitch.rotation.z = w;
    const d = clamp(S.suspension, -1.5, 1.5) * TRAVEL, rise = PIVY - RR - d, dx = Math.sqrt(ARM0 * ARM0 - rise * rise) - PIVX;
    chassis.position.set(dx, -d, 0);
    swingarm.rotation.z = Math.atan2(-rise, -(PIVX + dx)) - ARM_ANGLE0;
    forkLower.position.y = (d - DROOP * smooth((w - 0.02) / 0.3)) / CRK;
    steer.rotation.y = S.steer;
    rearWheel.rotation.z = -S.spin; frontWheel.rotation.z = -S.spin * RR / RF;
    lampMat.color.copy(lampBase).multiplyScalar(0.82 + 0.3 * thr); tailMat.color.copy(tailBase).multiplyScalar(0.7 + 0.5 * thr);

    // --- grips, wherever the bars are
    fromFork(gR, gripL[0], gripL[1], GRIP[2], true); fromFork(gL, gripL[0], gripL[1], -GRIP[2], true);
    fromFork(bR, barAxis.x, barAxis.y, barAxis.z, false); fromFork(bL, -barAxis.x, -barAxis.y, barAxis.z, false);

    // --- the riding cycle: sums of sines of the clock at rates that never fall in step. All are nought at time 0, and the
    //     same whether the clock runs forward or back. It grows with the throttle and is damped while the blade is on the screen
    const T = S.time, A = (0.35 + 0.65 * thr) * (1 - 0.85 * free * smooth((sw - 0.6) / 0.3));
    const cBob = 0.55 * Math.sin(9.4 * T) + 0.3 * Math.sin(15.7 * T) + 0.15 * Math.sin(4.3 * T), up = cBob > 0 ? cBob : 0, down = cBob < 0 ? -cBob : 0;
    const cRock = 0.6 * Math.sin(6.1 * T) + 0.4 * Math.sin(10.9 * T), cSway = 0.65 * Math.sin(3.7 * T) + 0.35 * Math.sin(7.9 * T);
    const cTwist = 0.6 * Math.sin(4.9 * T) + 0.4 * Math.sin(2.3 * T), cArm = 0.6 * Math.sin(10.3 * T) + 0.4 * Math.sin(15.1 * T);
    const cKnee = 0.6 * Math.sin(5.3 * T) + 0.4 * Math.sin(8.3 * T), cLook = 0.6 * Math.sin(1.7 * T) + 0.4 * Math.sin(3.1 * T), cNod = 0.6 * Math.sin(7.1 * T) + 0.4 * Math.sin(13.3 * T);

    // --- trunk: slides back and folds forward as the front comes up; turns and leans with the swing; leans against the
    //     bike's lean; tucks with the throttle; soaks up the suspension; stands on the pegs
    const sd = smooth(S.stand), sp = clamp(S.suspension, -1, 1), sq = sp > 0 ? sp : 0, ex = sp < 0 ? -sp : 0;
    const k0 = 2 * (sw - 0.5) * (sw - 1), k5 = -4 * sw * (sw - 1), k1 = 2 * sw * (sw - 0.5);
    const yaw = S.steer * 0.25 + free * (k5 * 0.32 - k1 * 0.1) + A * 0.06 * cTwist, swRoll = free * k1 * -0.2;
    const roll = swRoll - 0.5 * S.lean - 0.12 * S.steer + A * 0.1 * cSway, fold = free * (k5 * -0.05 + k1 * 0.13);
    const lift = Math.min(0.26, 0.2 * sd + 0.05 * smooth((e - 0.5) / 0.4) + 0.07 * smooth((sq - 0.5) / 0.5) + 0.05 * ex + A * 0.06 * up); // bottom off the seat
    const hx = 0.44 - 0.2 * e + 0.06 * sd + A * 0.02 * cRock, hy = 1.0 + 0.012 * e + lift, hz = -0.08 * S.lean + A * 0.02 * cSway;
    const leanP0 = 0.1 + 0.07 * e + fold * 0.4, leanC0 = 0.16 + 0.1 * e + fold * 0.6;                       // as he sits at rest
    let leanPx = 0.03 * thr + 0.2 * sd + 0.05 * sq + A * (0.035 * cRock + 0.03 * down), leanCx = 0.07 * thr + 0.14 * sd + 0.1 * sq - 0.04 * ex + A * (0.06 * cRock + 0.08 * down);
    let py = hy;
    for (let i = 0; i < 3; i++) { // keep the grip within the arm's reach and the peg within the leg's: lean further forward, sit lower
      pelvis.position.set(hx, py, hz); pelvis.rotation.set(roll * 0.35, yaw * 0.3, -(leanP0 + leanPx));
      chest.rotation.set(roll * 0.65, yaw * 0.7, -(leanC0 + leanCx));
      pelvis.updateMatrix(); chest.updateMatrix(); mP.copy(pelvis.matrix); mC.multiplyMatrices(mP, chest.matrix);
      sR.set(SHOULDER[0], SHOULDER[1], SHOULDER[2]).applyMatrix4(mC); sL.set(SHOULDER[0], SHOULDER[1], -SHOULDER[2]).applyMatrix4(mC);
      hR.set(0, 0, HIP_HALF).applyMatrix4(mP); hL.set(0, 0, -HIP_HALF).applyMatrix4(mP);
      const far = Math.max(sR.distanceTo(gR) - ARM_MAX, st * (sL.distanceTo(gL) - ARM_MAX)), tall = Math.max(hR.distanceTo(anR), hL.distanceTo(anL)) - LEG_MAX;
      if (far <= 0.002 && tall <= 0.002) break;
      if (far > 0) { leanPx += 0.4 * far / 0.27; leanCx += far / 0.27; } if (tall > 0) py -= tall * 1.15;
    }
    const leanP = leanP0 + leanPx, leanC = leanC0 + leanCx;
    head.rotation.set(-S.lean * 0.35 - roll * 0.4, S.look + free * (k5 * 0.12 + k1 * 0.22) + A * (0.15 * cLook - 0.04 * cTwist), 0.55 * (leanP0 + leanC0) + 0.85 * (leanPx + leanCx) - 0.72 * w - 0.06 + A * 0.06 * cNod);
    // --- hair: the shader bends it; it needs the wind's strength, a clock, and which way is back and down for his head
    hairU.uWind.value = clamp(S.wind, 0, 1); hairU.uPhase.value = S.spin * 0.6 + T * 13;
    qA.copy(lean.quaternion).multiply(pitch.quaternion).multiply(pelvis.quaternion).multiply(chest.quaternion).multiply(head.quaternion).invert();
    hairU.uDir.value.set(-1, 0, 0).applyQuaternion(qA); hairU.uDown.value.set(0, -1, 0).applyQuaternion(qA);

    // --- legs: feet stay on the pegs
    const kz = 0.16 + 0.12 * sq + A * (cKnee > 0 ? 0.26 * cKnee : 0.1 * cKnee);                           // knees flap out and grip in
    reach(hR, anR, THIGH, SHIN, pole.set(1, 0.1, kz + 0.05 * S.lean), kn, end); aim(R.thigh, hR, kn, THIGH_HINT); aim(R.shin, kn, end, FWD);
    reach(hL, anL, THIGH, SHIN, pole.set(1, 0.1, -kz + 0.05 * S.lean), kn, end); aim(Lf.thigh, hL, kn, THIGH_HINT); aim(Lf.shin, kn, end, FWD);

    // --- right arm: always on the throttle
    onBar(gR, bR, sR, 1, thr * 0.4, wB, qA);
    const elb = -0.5 + 0.35 * sq + 0.3 * sd + A * 0.4 * cArm;                                              // elbows up and out as he pumps the bars
    reach(sR, wB, UPPER, FORE, pole.set(-0.25, elb, 0.8), el, end, true);
    aim(R.upper, sR, el, FWD); aim(R.fore, el, end, UPV); R.hand.position.copy(end); R.hand.quaternion.copy(qA);

    // --- left arm: the squeegee, or the bar when stowed
    d0.set(-0.3, 0.93, -0.25); { const c = Math.cos(0.5 * e), s = Math.sin(0.5 * e), x = d0.x * c + d0.y * s; d0.y = -d0.x * s + d0.y * c; d0.x = x; }
    d1.subVectors(TIP_PIVOT, sL).normalize();
    wF.set((hx + 0.1) * k0, (py + 0.17 + A * 0.025 * cArm) * k0, (hz - 0.41) * k0)                                      // 0: by the thigh
      .addScaledVector(sL, k5).addScaledVector(turnZ(t1.set(-0.2, 0.1, -0.26), -0.8 * e), k5)  // 0.5: cocked back and up (held up, whatever the wheelie)
      .addScaledVector(TIP_PIVOT, k1).addScaledVector(d1, -k1 * (HANDLE + HAND));              // 1: on the screen
    d0.x += A * 0.07 * cNod; d0.z += A * 0.06 * cSway;                                           // held loosely: it wags a little
    dF.set(0, 0, 0).addScaledVector(d0, k0).addScaledVector(turnZ(t1.set(-0.55 + 0.33 * e, 0.78 + 0.14 * e, -0.3 + 0.06 * e), -e), k5).addScaledVector(d1, k1).normalize();
    pole.set(-0.8 * k0 - 0.4 * k5 - 0.2 * k1, -0.1 * k0 - 0.3 * k5 - 0.6 * k1, -0.5 * k0 - 0.85 * k5 - 0.7 * k1);
    if (st > 0) { onBar(gL, bL, sL, -1, 0, wB, qB); wF.lerp(wB, st); pole.lerp(t1.set(-0.25, elb, -0.8), st); dF.lerp(t1.set(0.8, 0.56, -0.14), st).normalize(); }
    reach(sL, wF, UPPER, FORE, pole, el, end, st > 0.99);
    aim(Lf.upper, sL, el, FWD);
    fa.subVectors(end, el).normalize();                                                         // free hand: in line with the forearm, closed round the handle
    ty.copy(fa).negate(); tz.copy(dF).addScaledVector(fa, -dF.dot(fa)); if (tz.lengthSq() < 1e-6) tz.set(0, 0, 1).addScaledVector(fa, -fa.z); tz.normalize(); tx.crossVectors(ty, tz); setBasis(qA, tx, ty, tz);
    if (st > 0) qA.slerp(qB, st);
    aim(Lf.fore, el, end, t1.set(1, 0, 0).applyQuaternion(qA)); Lf.hand.position.copy(end); Lf.hand.quaternion.copy(qA);
    gp.set(-0.015, -HAND, 0).applyQuaternion(qA).add(end);                                      // the middle of the closed hand
    tz.copy(dF); tx.copy(ZR).addScaledVector(tz, -tz.z); if (tx.lengthSq() < 1e-6) tx.set(1, 0, 0); tx.normalize(); ty.crossVectors(tz, tx); setBasis(qS, tx, ty, tz);
    squeegee.quaternion.copy(qS); squeegee.position.copy(gp);
    const hit = free * smooth((sw - 0.55) / 0.45);
    if (hit > 0) { // lay the blade square on the screen and take up the last few millimetres
      pv.copy(gp).addScaledVector(dF, HANDLE); t1.subVectors(TIP_PIVOT, pv); const l = t1.length(); if (l > 0.08) t1.multiplyScalar(0.08 / l);
      squeegee.position.addScaledVector(t1, free * clamp(k1, 0, 1));
      squeegeeHead.quaternion.copy(qS).invert().multiply(qT); squeegeeHead.quaternion.slerp(qB.identity(), 1 - hit);
    } else squeegeeHead.quaternion.identity();
  }

  pose();
  group.updateMatrixWorld(true);
  const bb = new THREE.Box3().setFromObject(pitch, true), top = new THREE.Box3().setFromObject(head, true); // length of the bike, height to the top of his hair
  const size = { length: +(bb.max.x - bb.min.x).toFixed(3), wheelbase: WB, wheelRadius: RR, frontWheelRadius: RF, seatHeight: 0.92, height: +top.max.y.toFixed(3) };
  const parts = { frontWheel, rearWheel, squeegee, squeegeeHead, squeegeeTip, headlight, headlightTarget, tailLight, exhaust, rearContact, chassis, steer, head, chest, pelvis, leftHand: Lf.hand, rightHand: R.hand, hair };
  return { group, pose, parts, size, state: S };
}
