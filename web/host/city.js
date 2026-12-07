// web/host/city.js
// A stylised but map-true model of a few blocks of downtown Baltimore: the walk from the
// University of Maryland School of Dentistry to the Bromo Seltzer Arts Tower.
//
// Map data © OpenStreetMap contributors (ODbL, https://www.openstreetmap.org/copyright).
// Footprints, street centre lines and the park come from OpenStreetMap by way of
// tools/city-fetch.mjs, which writes city-data.json. Most heights are estimates.
//
// Units are metres. Y is up, +X is east, +Z is south. The origin is the W Baltimore St
// kerb in front of the dental school's entrance, at street level.
//
//   const city = await buildCity({ shadows: true, windows: true });
//   scene.add(city.group);
//
// To keep a lane free of street furniture, pass clear: (x, z, radius) => boolean. Where it answers
// true the tree, car, lamp post (with its lamp and its pool of light) or traffic signal at x, z is
// left out. That touches the meshes named trees, cars, poles, glow and pools, and nothing else.
//
// Nothing here adds a light. Lamps, windows and clock faces glow by emissive colour only.

import * as THREE from 'three';

const KERB = 0.15;          // pavement height above the road
const FLOOR = 3.5;          // one storey
const BAY = 3.2;            // one window bay along a wall
const COLS = 32, ROWS = 64; // cells in the window texture: one cell is one bay of one storey
const ROW_FIRST = 1, ROW_LAST = 55, ROW_GARAGE = 56, ROW_BLANK = 61;
const BLANK = [0.5 / COLS, (ROW_BLANK + 0.5) / ROWS];

const C = {
  far: 0x151517, road: 0x1b1b1f, pave: 0x29292d, kerb: 0x3d3d42, park: 0x1b2620, path: 0x38383d, ped: 0x303035,
  lot: 0x202024, vacant: 0x25231f, mark: 0x6f6f73, bar: 0x8a8a8e,
  walls: [0x34353a, 0x3c3d42, 0x45464b, 0x4d4e53, 0x2e2f34, 0x56565a, 0x4a4642, 0x3f4247],
  stone: 0xb9b3a5, stoneDark: 0x9d978a, dark: 0x1a1b1f, roofDark: 0x2a2a2e, metal: 0x7d7e82,
  trunk: 0x2a2622, leaf: 0x2b3a2f, pole: 0x2c2c30,
  cars: [0x3a3a3e, 0x505055, 0x6a6a70, 0x25252a, 0x8a8a8e, 0x44403c],
  warm: 0xffa64d,
};

// ------------------------------------------------------------------ helpers
function rng(seed) { let a = seed >>> 0; return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
function hash(str) { let h = 2166136261; for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
const _col = new THREE.Color();
function rgb(hex, k = 1) { _col.setHex(hex); return [_col.r * k, _col.g * k, _col.b * k]; } // linear, for vertex colours
function mix(a, b, t) { return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]; }
function pairs(flat, ox = 0, oz = 0) { const o = []; for (let i = 0; i < flat.length; i += 2) o.push([flat[i] - ox, flat[i + 1] - oz]); return o; }
function area(r) { let s = 0; for (let i = 0, j = r.length - 1; i < r.length; j = i++) s += r[j][0] * r[i][1] - r[i][0] * r[j][1]; return s / 2; }
function positive(r) { return area(r) < 0 ? r.slice().reverse() : r; }
function centroid(r) { let x = 0, z = 0; for (const p of r) { x += p[0]; z += p[1]; } return [x / r.length, z / r.length]; }
function inPoly(x, z, poly) { let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const a = poly[i], b = poly[j]; if ((a[1] > z) !== (b[1] > z) && x < (b[0] - a[0]) * (z - a[1]) / (b[1] - a[1]) + a[0]) c = !c; } return c; }
function segDist(px, pz, a, b) { const dx = b[0] - a[0], dz = b[1] - a[1], l2 = dx * dx + dz * dz; let t = l2 ? ((px - a[0]) * dx + (pz - a[1]) * dz) / l2 : 0; t = Math.max(0, Math.min(1, t)); return Math.hypot(px - a[0] - dx * t, pz - a[1] - dz * t); }
function edgeDist(x, z, ring) { let d = 1e9; for (let i = 0; i < ring.length; i++) d = Math.min(d, segDist(x, z, ring[i], ring[(i + 1) % ring.length])); return d; }
function lineDist(x, z, line) { let d = 1e9; for (let i = 0; i + 1 < line.length; i++) d = Math.min(d, segDist(x, z, line[i], line[i + 1])); return d; }

// Collects quads and triangles with flat normals, UVs and vertex colours, in material groups.
class Builder {
  constructor() { this.p = []; this.n = []; this.uv = []; this.c = []; this.idx = []; }
  _v(P, N, U, col) { this.p.push(P[0], P[1], P[2]); this.n.push(N[0], N[1], N[2]); this.uv.push(U[0], U[1]); this.c.push(col[0], col[1], col[2]); return this.p.length / 3 - 1; }
  // a, b, c, d go round the quad; the face is turned to look along `hint`.
  quad(g, a, b, c, d, hint, col, uv) {
    const e1x = c[0] - a[0], e1y = c[1] - a[1], e1z = c[2] - a[2], e2x = d[0] - b[0], e2y = d[1] - b[1], e2z = d[2] - b[2];
    let nx = e1y * e2z - e1z * e2y, ny = e1z * e2x - e1x * e2z, nz = e1x * e2y - e1y * e2x;
    const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
    const u = uv || [BLANK, BLANK, BLANK, BLANK];
    let V = [a, b, c, d], U = u;
    if (nx * hint[0] + ny * hint[1] + nz * hint[2] < 0) { V = [a, d, c, b]; U = [u[0], u[3], u[2], u[1]]; nx = -nx; ny = -ny; nz = -nz; }
    const N = [nx, ny, nz], i0 = this._v(V[0], N, U[0], col), i1 = this._v(V[1], N, U[1], col), i2 = this._v(V[2], N, U[2], col), i3 = this._v(V[3], N, U[3], col);
    (this.idx[g] || (this.idx[g] = [])).push(i0, i1, i2, i0, i2, i3);
  }
  tri(g, a, b, c, col, hint) {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx; const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
    let V = [a, b, c];
    if (hint && nx * hint[0] + ny * hint[1] + nz * hint[2] < 0) { V = [a, c, b]; nx = -nx; ny = -ny; nz = -nz; }
    const N = [nx, ny, nz], k = typeof col === 'function' ? col(N) : col;
    const i0 = this._v(V[0], N, BLANK, k), i1 = this._v(V[1], N, BLANK, k), i2 = this._v(V[2], N, BLANK, k);
    (this.idx[g] || (this.idx[g] = [])).push(i0, i1, i2);
  }
  // Upright wall on the edge a -> b of a ring wound "positive" (see positive()); faces out, or in when flipped.
  wall(g, a, b, y0, y1, col, flip, uv) {
    const dx = b[0] - a[0], dz = b[1] - a[1], s = flip ? -1 : 1;
    this.quad(g, [a[0], y0, a[1]], [b[0], y0, b[1]], [b[0], y1, b[1]], [a[0], y1, a[1]], [dz * s, 0, -dx * s], col,
      uv ? [[uv[0], uv[2]], [uv[1], uv[2]], [uv[1], uv[3]], [uv[0], uv[3]]] : null);
  }
  // Flat cap over a ring, with holes, facing up.
  cap(g, ring, holes, y, col) {
    const tris = THREE.ShapeUtils.triangulateShape(ring.map((p) => new THREE.Vector2(p[0], p[1])), (holes || []).map((h) => h.map((p) => new THREE.Vector2(p[0], p[1]))));
    const all = holes && holes.length ? ring.concat(...holes) : ring, N = [0, 1, 0];
    const base = all.map((p) => this._v([p[0], y, p[1]], N, BLANK, col));
    const out = this.idx[g] || (this.idx[g] = []);
    for (const [i, j, k] of tris) {
      const a = all[i], b = all[j], c = all[k];
      if ((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]) > 0) out.push(base[i], base[k], base[j]); else out.push(base[i], base[j], base[k]);
    }
  }
  // Flat four-cornered patch at height y, facing up.
  flat(g, a, b, c, d, y, col, uv) { this.quad(g, [a[0], y, a[1]], [b[0], y, b[1]], [c[0], y, c[1]], [d[0], y, d[1]], [0, 1, 0], col, uv); }
  // Box standing on y0, turned by `rot` in the ground plane (the angle of its local x axis, atan2(dz, dx)).
  box(g, cx, y0, cz, sx, sy, sz, rot, col, bottom) {
    const c = Math.cos(rot), s = Math.sin(rot), hx = sx / 2, hz = sz / 2, y1 = y0 + sy;
    const P = (lx, y, lz) => [cx + lx * c - lz * s, y, cz + lx * s + lz * c];
    const X = [c, 0, s], Z = [-s, 0, c], neg = (v) => [-v[0], -v[1], -v[2]];
    this.quad(g, P(-hx, y1, -hz), P(hx, y1, -hz), P(hx, y1, hz), P(-hx, y1, hz), [0, 1, 0], col);
    if (bottom) this.quad(g, P(-hx, y0, -hz), P(hx, y0, -hz), P(hx, y0, hz), P(-hx, y0, hz), [0, -1, 0], col);
    this.quad(g, P(hx, y0, -hz), P(hx, y0, hz), P(hx, y1, hz), P(hx, y1, -hz), X, col);
    this.quad(g, P(-hx, y0, -hz), P(-hx, y0, hz), P(-hx, y1, hz), P(-hx, y1, -hz), neg(X), col);
    this.quad(g, P(-hx, y0, hz), P(hx, y0, hz), P(hx, y1, hz), P(-hx, y1, hz), Z, col);
    this.quad(g, P(-hx, y0, -hz), P(hx, y0, -hz), P(hx, y1, -hz), P(-hx, y1, -hz), neg(Z), col);
  }
  // Ribbon of the given width along a line, facing up.
  ribbon(g, line, width, y, col) {
    const n = line.length, L = [], Rr = [], hw = width / 2;
    for (let i = 0; i < n; i++) {
      const a = line[Math.max(0, i - 1)], b = line[Math.min(n - 1, i + 1)], p = line[i];
      let d0 = [p[0] - a[0], p[1] - a[1]], d1 = [b[0] - p[0], b[1] - p[1]];
      const l0 = Math.hypot(d0[0], d0[1]), l1 = Math.hypot(d1[0], d1[1]);
      if (l0 < 1e-6) d0 = d1; else { d0[0] /= l0; d0[1] /= l0; }
      if (l1 < 1e-6) d1 = d0; else { d1[0] /= l1; d1[1] /= l1; }
      let mx = -(d0[1] + d1[1]), mz = d0[0] + d1[0]; const ml = Math.hypot(mx, mz) || 1; mx /= ml; mz /= ml;
      const k = hw / Math.max(0.5, mx * -d0[1] + mz * d0[0]);
      L.push([p[0] + mx * k, p[1] + mz * k]); Rr.push([p[0] - mx * k, p[1] - mz * k]);
    }
    for (let i = 0; i + 1 < n; i++) this.flat(g, L[i], L[i + 1], Rr[i + 1], Rr[i], y, col);
  }
  get triangles() { return this.idx.reduce((s, a) => s + (a ? a.length / 3 : 0), 0); }
  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    const index = []; let groups = 0;
    this.idx.forEach((a, gi) => { if (!a || !a.length) return; g.addGroup(index.length, a.length, gi); for (let i = 0; i < a.length; i++) index.push(a[i]); groups++; });
    g.setIndex(this.p.length / 3 > 65535 ? new THREE.Uint32BufferAttribute(index, 1) : new THREE.Uint16BufferAttribute(index, 1));
    if (groups <= 1) { g.userData.only = g.groups.length ? g.groups[0].materialIndex : 0; g.clearGroups(); }
    g.computeBoundingSphere(); g.computeBoundingBox();
    return g;
  }
}

// ------------------------------------------------------------------ textures
function canvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
function tex(c, repeat) {
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  t.wrapS = THREE.RepeatWrapping; t.wrapT = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping; return t;
}
// One cell is one window bay of one storey. Row 0 is a shop-front ground floor, rows 1 to 55
// are ordinary floors, rows 56 to 59 are open car-park decks, the top rows are bare wall.
function windowTextures() {
  const CW = 32, CH = 32, W = COLS * CW, H = ROWS * CH, r = rng(77);
  const a = canvas(W, H), e = canvas(W, H), A = a.getContext('2d'), E = e.getContext('2d');
  A.fillStyle = '#fff'; A.fillRect(0, 0, W, H); E.fillStyle = '#000'; E.fillRect(0, 0, W, H);
  const warm = (k) => `rgb(${Math.round(255 * k)},${Math.round(176 * k)},${Math.round(96 * k)})`;
  for (let row = 0; row < ROWS; row++) {
    const y = H - (row + 1) * CH;
    if (row >= 60) continue;
    A.fillStyle = '#e4e4e4'; A.fillRect(0, y + CH - 2, W, 2); // a faint line at each floor
    const floorLit = row > 0 && row <= ROW_LAST && r() < 0.07; // now and then a whole floor is at work
    for (let col = 0; col < COLS; col++) {
      const x = col * CW;
      if (row === 0) {
        A.fillStyle = '#3a3d44'; A.fillRect(x + 2, y + 6, CW - 4, CH - 10);
        if (r() < 0.34) { E.fillStyle = warm(0.35 + r() * 0.4); E.fillRect(x + 2, y + 6, CW - 4, CH - 10); }
      } else if (row <= ROW_LAST) {
        A.fillStyle = '#474a52'; A.fillRect(x + 8, y + 7, CW - 16, CH - 15);
        A.fillStyle = '#d6d6d6'; A.fillRect(x + 7, y + CH - 8, CW - 14, 2); // sill
        const lit = r() < (floorLit ? 0.6 : 0.11);
        if (lit) { E.fillStyle = warm(0.45 + r() * 0.55); E.fillRect(x + 8, y + 7, CW - 16, CH - 15 - (r() < 0.25 ? 6 : 0)); }
      } else {
        A.fillStyle = '#2c2d31'; A.fillRect(x, y + 10, CW - 2, CH - 20);
        E.fillStyle = warm(0.1 + (col % 4 === 1 ? 0.12 : 0)); E.fillRect(x, y + 10, CW - 2, CH - 20);
      }
    }
  }
  return { map: tex(a, false), emissive: tex(e, false) };
}
// Glass curtain wall for the hero fronts: one cell is 1.5 m by 1.75 m, two panes to a storey.
function curtainTextures() {
  const N = 16, S = 16, W = N * S, r = rng(5);
  const a = canvas(W, W), e = canvas(W, W), A = a.getContext('2d'), E = e.getContext('2d');
  A.fillStyle = '#8b8d92'; A.fillRect(0, 0, W, W); E.fillStyle = '#000'; E.fillRect(0, 0, W, W);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const g = 40 + Math.floor(r() * 22); A.fillStyle = `rgb(${g},${g + 4},${g + 12})`; A.fillRect(i * S + 1, j * S + 1, S - 2, S - (j % 2 ? 2 : 1));
    const k = r() < 0.3 ? 0.4 + r() * 0.6 : 0.06;
    E.fillStyle = `rgb(${Math.round(255 * k)},${Math.round(180 * k)},${Math.round(104 * k)})`; E.fillRect(i * S + 1, j * S + 1, S - 2, S - (j % 2 ? 2 : 1));
  }
  return { map: tex(a, true), emissive: tex(e, true) };
}
// The tower's dial: twelve letters stand where the hours would.
function clockTexture() {
  const S = 256, c = canvas(S, S), x = c.getContext('2d'), m = S / 2;
  x.fillStyle = '#6f6a60'; x.fillRect(0, 0, S, S);
  x.fillStyle = '#f6efdc'; x.beginPath(); x.arc(m, m, m - 4, 0, 7); x.fill();
  x.strokeStyle = '#2a2622'; x.lineWidth = 7; x.beginPath(); x.arc(m, m, m - 8, 0, 7); x.stroke();
  x.lineWidth = 2.5; x.beginPath(); x.arc(m, m, m - 46, 0, 7); x.stroke();
  x.fillStyle = '#2a2622'; x.font = 'bold 30px Georgia, serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
  const letters = { 10: 'B', 11: 'R', 12: 'O', 1: 'M', 2: 'O', 9: 'S', 8: 'E', 7: 'L', 6: 'T', 5: 'Z', 4: 'E', 3: 'R' };
  for (const h in letters) { const a = h / 12 * Math.PI * 2; x.fillText(letters[h], m + Math.sin(a) * (m - 28), m - Math.cos(a) * (m - 28) + 1); }
  for (let i = 0; i < 60; i++) { const a = i / 60 * Math.PI * 2, r0 = m - 46, r1 = r0 - (i % 5 ? 4 : 9); x.lineWidth = i % 5 ? 1.2 : 3; x.beginPath(); x.moveTo(m + Math.sin(a) * r0, m - Math.cos(a) * r0); x.lineTo(m + Math.sin(a) * r1, m - Math.cos(a) * r1); x.stroke(); }
  const hand = (a, len, w) => { x.lineWidth = w; x.lineCap = 'round'; x.beginPath(); x.moveTo(m - Math.sin(a) * 10, m + Math.cos(a) * 10); x.lineTo(m + Math.sin(a) * len, m - Math.cos(a) * len); x.stroke(); };
  hand(10.15 / 12 * Math.PI * 2, 46, 7); hand(9 / 60 * Math.PI * 2, 70, 4.5);
  x.beginPath(); x.arc(m, m, 6, 0, 7); x.fill();
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}
function poolTexture() {
  // Opaque white-to-black: it is added to the scene, so black adds nothing. (A gradient in alpha
  // comes back from the canvas as coloured speckle in WebKit.)
  const S = 64, c = canvas(S, S), x = c.getContext('2d'), g = x.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  x.fillStyle = '#000'; x.fillRect(0, 0, S, S);
  g.addColorStop(0, '#ffffff'); g.addColorStop(0.3, '#6e6e6e'); g.addColorStop(0.65, '#1c1c1c'); g.addColorStop(1, '#000000');
  x.fillStyle = g; x.fillRect(0, 0, S, S);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

// ------------------------------------------------------------------ one building
// Adds walls with windows, a parapet, a roof and some roof plant for one footprint.
// `ring` is in the builder's own frame; `o.y0` lifts the base (for set-back upper parts).
function addBuilding(B, g, ringIn, holesIn, h, r, o = {}) {
  const ring = positive(ringIn), holes = (holesIn || []).map(positive), y0 = o.y0 || 0, H = h - y0;
  const wallCol = o.wallCol, roofCol = o.roofCol || mix(wallCol, rgb(0x77777b), 0.3);
  const n = Math.max(1, Math.round(H / FLOOR)), fh = H / n, upper = n - 1;
  const span = Math.min(upper, ROW_LAST - ROW_FIRST + 1);
  const r0 = ROW_FIRST + Math.floor(r() * (ROW_LAST - ROW_FIRST + 2 - span));
  const para = o.parapet !== undefined ? o.parapet : (H > 7 ? 0.9 : 0.45), roofY = h - para;
  const doRing = (rg, flip) => {
    for (let i = 0; i < rg.length; i++) {
      const a = rg[i], b = rg[(i + 1) % rg.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (L < 0.05) continue;
      const bays = Math.round(L / BAY);
      if (o.blank || L < 2.4 || bays < 1) { B.wall(g, a, b, y0, h, wallCol, flip); }
      else {
        const u0 = Math.floor(r() * COLS) / COLS, u1 = u0 + bays / COLS;
        if (o.garage) {
          B.wall(g, a, b, y0, y0 + fh, wallCol, flip);
          for (let f = 1; f < n; f++) B.wall(g, a, b, y0 + f * fh, y0 + (f + 1) * fh, wallCol, flip, [u0, u1, ROW_GARAGE / ROWS, (ROW_GARAGE + 1) / ROWS]);
        } else {
          B.wall(g, a, b, y0, y0 + fh, wallCol, flip, o.noShop ? [u0, u1, r0 / ROWS, (r0 + 1) / ROWS] : [u0, u1, 0, 1 / ROWS]);
          if (upper > 0) B.wall(g, a, b, y0 + fh, h, wallCol, flip, [u0, u1, r0 / ROWS, (r0 + span) / ROWS]);
        }
      }
      if (para > 0) B.wall(g, a, b, roofY, h, mix(wallCol, [0, 0, 0], 0.18), !flip); // inner face of the parapet
    }
  };
  doRing(ring, false); holes.forEach((hr) => doRing(hr, true));
  B.cap(g, ring, holes, roofY, roofCol);
  // roof plant: a box or two, well back from the edge
  const A = Math.abs(area(ring));
  if (o.clutter !== false && A > 450 && H > 9) {
    let want = 1 + (A > 2200 ? 1 : 0) + (A > 6000 ? 1 : 0), tries = 0;
    let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9, best = 0, rot = 0;
    ring.forEach((p, i) => { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); z0 = Math.min(z0, p[1]); z1 = Math.max(z1, p[1]); const q = ring[(i + 1) % ring.length], l = Math.hypot(q[0] - p[0], q[1] - p[1]); if (l > best) { best = l; rot = Math.atan2(q[1] - p[1], q[0] - p[0]); } });
    while (want > 0 && tries++ < 40) {
      const x = x0 + r() * (x1 - x0), z = z0 + r() * (z1 - z0), sx = 4 + r() * 6, sz = 4 + r() * 5;
      const clear = Math.hypot(sx, sz) / 2 + 2;
      if (!inPoly(x, z, ring) || edgeDist(x, z, ring) < clear || holes.some((hr) => inPoly(x, z, hr) || edgeDist(x, z, hr) < clear)) continue;
      B.box(g, x, roofY, z, sx, 2.2 + r() * 2.2, sz, rot, mix(roofCol, [0, 0, 0], 0.15)); want--;
    }
  }
  return { roofY, floors: n };
}
// Plain extruded shape with a flat top, no windows.
function addSolid(B, g, ringIn, y0, y1, wallCol, roofCol) {
  const ring = positive(ringIn);
  for (let i = 0; i < ring.length; i++) B.wall(g, ring[i], ring[(i + 1) % ring.length], y0, y1, wallCol, false);
  B.cap(g, ring, null, y1, roofCol || wallCol);
}
// A walkway bridge between two buildings: a glazed box clear of the street, with an underside.
function addBridge(B, ringIn, y0, y1, col) {
  const ring = positive(ringIn), glass = mix(col, [0.1, 0.1, 0.12], 0.55);
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i], b = ring[(i + 1) % ring.length];
    B.wall(0, a, b, y0, y0 + 0.8, col, false); B.wall(0, a, b, y0 + 0.8, y1 - 0.6, glass, false); B.wall(0, a, b, y1 - 0.6, y1, col, false);
  }
  B.cap(0, ring, null, y1, mix(col, rgb(0x77777b), 0.3));
  const n = B.p.length / 3; B.cap(0, ring, null, y0, mix(col, [0, 0, 0], 0.4));
  // turn the second cap to face down
  const idx = B.idx[0]; for (let i = idx.length - 3; i >= 0 && idx[i] >= n; i -= 3) { const t = idx[i + 1]; idx[i + 1] = idx[i + 2]; idx[i + 2] = t; }
  for (let i = n; i < B.p.length / 3; i++) B.n[i * 3 + 1] = -1;
}
// A panel laid just off a wall: along the edge a -> b from t0 to t1 (metres from a), between y0 and y1.
function addPanel(B, g, a, b, t0, t1, y0, y1, out, col, uvScale) {
  const dx = b[0] - a[0], dz = b[1] - a[1], L = Math.hypot(dx, dz), ux = dx / L, uz = dz / L;
  let nx = uz, nz = -ux; // outward for a positive ring
  const p0 = [a[0] + ux * t0 + nx * out, a[1] + uz * t0 + nz * out], p1 = [a[0] + ux * t1 + nx * out, a[1] + uz * t1 + nz * out];
  const uv = uvScale ? [[t0 / uvScale[0], y0 / uvScale[1]], [t1 / uvScale[0], y0 / uvScale[1]], [t1 / uvScale[0], y1 / uvScale[1]], [t0 / uvScale[0], y1 / uvScale[1]]] : null;
  B.quad(g, [p0[0], y0, p0[1]], [p1[0], y0, p1[1]], [p1[0], y1, p1[1]], [p0[0], y1, p0[1]], [nx, 0, nz], col, uv);
}

// ------------------------------------------------------------------ the city
export async function buildCity(opts = {}) {
  const shadows = opts.shadows !== false, windows = opts.windows !== false;
  const dataUrl = new URL(opts.dataUrl || './city-data.json', import.meta.url);
  const detailRadius = opts.detailRadius ?? 150; // buildings this near the walk get a mesh of their own
  const towerRadius = opts.towerRadius ?? 200;   // and so do those this near the tower
  // opts.clear(x, z, radius) -> true leaves out the prop that stands at x, z (metres, the city's own frame);
  // radius is the prop's rough half-width. It is asked once for each tree, car, lamp post and traffic signal.
  const gone = typeof opts.clear === 'function' ? (x, z, rad) => !!opts.clear(x, z, rad) : () => false;
  const res = await fetch(dataUrl); if (!res.ok) throw new Error('city data: HTTP ' + res.status);
  const D = await res.json();

  // ---- materials, all shared
  const wt = windows ? windowTextures() : null, ct = windows ? curtainTextures() : null;
  const M = {
    wall: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.93, metalness: 0, ...(wt ? { map: wt.map, emissiveMap: wt.emissive, emissive: 0xffffff, emissiveIntensity: 1 } : {}) }),
    curtain: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45, metalness: 0.1, ...(ct ? { map: ct.map, emissiveMap: ct.emissive, emissive: 0xffffff, emissiveIntensity: 0.9 } : { color: 0x55595f }) }),
    ground: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.96, metalness: 0 }),
    area: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -6 }),
    line: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -14 }),
    prop: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.88, metalness: 0 }),
    glow: new THREE.MeshStandardMaterial({ color: 0x000000, emissive: C.warm, emissiveIntensity: 1.7, roughness: 1 }),
    clock: (() => { const t = clockTexture(); return new THREE.MeshStandardMaterial({ map: t, emissiveMap: t, emissive: 0xffc487, emissiveIntensity: 1.0, roughness: 0.8 }); })(),
    pool: new THREE.MeshBasicMaterial({ map: poolTexture(), color: new THREE.Color(C.warm).multiplyScalar(0.12), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -20 }),
  };
  const group = new THREE.Group(); group.name = 'city';
  const meshes = {};
  const add = (name, geo, mat, cast, receive) => {
    const m = new THREE.Mesh(geo, mat); m.name = name; m.castShadow = shadows && !!cast; m.receiveShadow = shadows && !!receive;
    group.add(m); meshes[name] = m; return m;
  };

  const route = D.route.map((p) => ({ x: p.x, z: p.z, name: p.name }));
  const routeLine = route.map((p) => [p.x, p.z]);
  const bounds = { ...D.bounds };
  const LM = D.landmarks;

  // ---- ground: road surface with the blocks cut out of it, a dark apron beyond, then the pavements
  {
    // one metre wider than the mapped box, so every block outline lies well inside the road sheet
    const B = new Builder(), b = { minX: bounds.minX - 1, maxX: bounds.maxX + 1, minZ: bounds.minZ - 1, maxZ: bounds.maxZ + 1 }, road = rgb(C.road), far = rgb(C.far);
    const blocks = D.blocks.map((k) => ({ o: pairs(k.o), h: (k.h || []).map((x) => pairs(x)) }));
    const rect = [[b.minX, b.minZ], [b.maxX, b.minZ], [b.maxX, b.maxZ], [b.minX, b.maxZ]];
    B.cap(0, rect, blocks.map((k) => k.o), 0, road);
    for (const k of blocks) for (const hr of k.h) B.cap(0, hr, null, 0, road); // a road ringed by one block
    const F = 3000; // the apron shares its inner edge with the road rectangle, so the two never overlap
    B.flat(0, [-F, -F], [F, -F], [F, b.minZ], [-F, b.minZ], 0, far); B.flat(0, [-F, b.maxZ], [F, b.maxZ], [F, F], [-F, F], 0, far);
    B.flat(0, [-F, b.minZ], [b.minX, b.minZ], [b.minX, b.maxZ], [-F, b.maxZ], 0, far); B.flat(0, [b.maxX, b.minZ], [F, b.minZ], [F, b.maxZ], [b.maxX, b.maxZ], 0, far);
    if (opts.ground !== false) add('ground', B.build(), M.ground, false, true);
    const P = new Builder(), pave = rgb(C.pave), kerb = rgb(C.kerb);
    for (const k of blocks) {
      P.cap(0, k.o, k.h, KERB, pave);
      const o = positive(k.o); for (let i = 0; i < o.length; i++) P.wall(0, o[i], o[(i + 1) % o.length], 0, KERB, kerb, false);
      for (const hr of k.h) { const q = positive(hr); for (let i = 0; i < q.length; i++) P.wall(0, q[i], q[(i + 1) % q.length], 0, KERB, kerb, true); }
    }
    add('blocks', P.build(), M.ground, false, true);
  }

  // ---- park, car parks, paths; then the paint on the roads
  {
    const A = new Builder();
    for (const a of D.areas) A.cap(0, pairs(a.p), null, KERB + 0.03, rgb(a.k === 'park' ? C.park : a.k === 'lot' ? C.lot : C.vacant));
    add('areas', A.build(), M.area, false, true);
    const L = new Builder(), mark = rgb(C.mark), bar = rgb(C.bar);
    for (const p of D.paths) L.ribbon(0, pairs(p.p), p.w, KERB + 0.06, rgb(p.ped ? C.ped : C.path));
    const J = D.junctions, nearJ = (x, z, pad) => { for (const j of J) if (Math.hypot(x - j[0], z - j[1]) < j[2] + pad) return true; return false; };
    for (const s of D.streets) {
      if (s.k === 'alley' || s.k.endsWith('_link')) continue;
      const lanes = Math.max(1, Math.min(5, Math.round((s.w - 4.6) / 3.3))); if (lanes < 2) continue;
      const line = pairs(s.p), offs = []; for (let i = 1; i < lanes; i++) offs.push((i - lanes / 2) * 3.3);
      let acc = 0;
      for (let i = 0; i + 1 < line.length; i++) {
        const a = line[i], b2 = line[i + 1], len = Math.hypot(b2[0] - a[0], b2[1] - a[1]); if (len < 1e-6) continue;
        const dx = (b2[0] - a[0]) / len, dz = (b2[1] - a[1]) / len;
        for (let t = (9 - acc % 9) % 9; t + 3 <= len; t += 9) {
          const cx = a[0] + dx * (t + 1.5), cz = a[1] + dz * (t + 1.5); if (nearJ(cx, cz, 1.5)) continue;
          for (const off of offs) {
            const solid = !s.o && Math.abs(off) < 0.1, ex = solid ? 4.5 : 1.5, ox = cx - dz * off, oz = cz + dx * off, w = 0.08;
            L.flat(0, [ox - dx * ex - dz * w, oz - dz * ex + dx * w], [ox + dx * ex - dz * w, oz + dz * ex + dx * w], [ox + dx * ex + dz * w, oz + dz * ex - dx * w], [ox - dx * ex + dz * w, oz - dz * ex - dx * w], 0.03, mark);
          }
        }
        acc += len;
      }
    }
    for (const c of D.crossings) {
      const len = Math.hypot(c[2] - c[0], c[3] - c[1]), dx = (c[2] - c[0]) / len, dz = (c[3] - c[1]) / len, n = Math.floor(len / 1.2);
      for (let i = 0; i < n; i++) {
        const t = (len - n * 1.2) / 2 + (i + 0.5) * 1.2, cx = c[0] + dx * t, cz = c[1] + dz * t, e = 0.28, w = 1.5;
        L.flat(0, [cx - dx * e - dz * w, cz - dz * e + dx * w], [cx + dx * e - dz * w, cz + dz * e + dx * w], [cx + dx * e + dz * w, cz + dz * e - dx * w], [cx - dx * e + dz * w, cz - dz * e - dx * w], 0.03, bar);
      }
    }
    add('lines', L.build(), M.line, false, true);
  }

  // ---- buildings
  const buildings = [], context = [], heroMesh = {};
  const tower = D.hero.tower;
  const C3 = new Builder(); // every building too far from the walk to need its own mesh
  for (const b of D.buildings) {
    const ring = pairs(b.p), c = centroid(ring), r = rng(hash(b.id));
    let near = b.hero || lineDist(c[0], c[1], routeLine) < detailRadius || Math.hypot(c[0] - tower.x, c[1] - tower.z) < towerRadius;
    if (!near) for (const p of ring) if (lineDist(p[0], p[1], routeLine) < detailRadius) { near = true; break; }
    if (!near) for (const p of routeLine) if (inPoly(p[0], p[1], ring) || edgeDist(p[0], p[1], ring) < detailRadius) { near = true; break; }
    const wallCol = rgb(C.walls[Math.floor(r() * C.walls.length)], 0.9 + r() * 0.2);
    const entry = { id: b.id, name: b.n || '', x: +c[0].toFixed(2), z: +c[1].toFixed(2), height: b.h, footprint: ring, estimated: !!b.e, mesh: null };
    if (!near) {
      if (b.y0) addBridge(C3, ring, b.y0, b.h, wallCol);
      else addBuilding(C3, 0, ring, (b.holes || []).map((hh) => pairs(hh)), b.h, r, { wallCol, garage: b.k === 'g' });
      context.push(entry); continue;
    }
    const local = pairs(b.p, c[0], c[1]), holes = (b.holes || []).map((hh) => pairs(hh, c[0], c[1]));
    const B = new Builder(); let mat = M.wall, rotY = 0;
    if (b.hero === 'tower') { mat = buildTower(B, tower); rotY = -tower.rot; entry.x = tower.x; entry.z = tower.z; entry.height = 88; }
    else if (b.hero === 'school') mat = buildSchool(B, D.hero.school, c, r);
    else if (b.hero === 'station') mat = buildStation(B, local, b.h, r);
    else if (b.y0) addBridge(B, local, b.y0, b.h, wallCol);
    else addBuilding(B, 0, local, holes, b.h, r, { wallCol, garage: b.k === 'g' });
    const geo = B.build();
    const m = new THREE.Mesh(geo, Array.isArray(mat) && !geo.groups.length ? mat[geo.userData.only] : mat); m.name = 'building:' + b.id; m.position.set(entry.x, 0, entry.z); m.rotation.y = rotY;
    m.castShadow = shadows; m.receiveShadow = shadows; m.userData = { id: b.id, name: entry.name, height: entry.height, hero: b.hero || null };
    group.add(m); entry.mesh = m; buildings.push(entry);
    if (b.hero) heroMesh[b.hero] = m;
  }
  if (context.length) add('context', C3.build(), M.wall, true, true);

  function buildTower(B, t) {
    // Square shaft in pale stone, dials high on the shaft, a battlemented gallery on corbels,
    // then a set-back eight-sided top with its own battlements. 88 m to the tip.
    const S = 0, G = 1, K = 2, stone = rgb(C.stone), trim = rgb(C.stoneDark), dark = rgb(C.dark), roof = rgb(C.roofDark), lit = [1, 1, 1];
    const W = Math.min(11, t.width - 1.6), Cw = W + 2.0, r = rng(9);
    B.box(S, 0, 0, 0, W + 0.9, 5.2, W + 0.9, 0, trim);
    B.box(S, 0, 5.2, 0, W, 61.8, W, 0, stone);
    for (const y of [5.2, 20.4, 56.6]) B.box(S, 0, y, 0, W + 0.5, 0.5, W + 0.5, 0, trim);
    B.box(S, 0, 67, 0, W + 0.7, 1, W + 0.7, 0, trim); B.box(S, 0, 68, 0, W + 1.4, 1, W + 1.4, 0, stone); B.box(S, 0, 69, 0, Cw, 1, Cw, 0, trim);
    B.box(S, 0, 70, 0, Cw, 2.2, Cw, 0, stone);
    const faces = [[1, 0], [0, 1], [-1, 0], [0, -1]]; // outward directions in x, z
    for (const [nx, nz] of faces) {
      const tx = -nz, tz = nx, at = (s, y, out) => [nx * (W / 2 + out) + tx * s, y, nz * (W / 2 + out) + tz * s];
      const pane = (g, s, y0, w, h, out, col, uv) => B.quad(g, at(s - w / 2, y0, out), at(s + w / 2, y0, out), at(s + w / 2, y0 + h, out), at(s - w / 2, y0 + h, out), [nx, 0, nz], col, uv);
      for (let y = 8.2; y < 55; y += 4) for (const s of [-3.3, 0, 3.3]) { const on = r() < 0.12; pane(on ? G : S, s, y, 1.3, 2.3, 0.05, on ? lit : dark); }
      pane(S, 0, 0.2, 2.6, 4.2, 0.5, dark); // doorway
      if (nx === -1) pane(G, 0, 0.2, 1.8, 3.2, 0.54, lit); // the lit door on S Eutaw St
      // dial in a square stone frame
      B.box(S, nx * (W / 2 + 0.11), 57.6, nz * (W / 2 + 0.11), nx ? 0.22 : 8.8, 8.8, nx ? 8.8 : 0.22, 0, trim);
      const R0 = 3.7, cy = 62, seg = 40, ctr = at(0, cy, 0.3);
      for (let i = 0; i < seg; i++) {
        const a0 = i / seg * Math.PI * 2, a1 = (i + 1) / seg * Math.PI * 2;
        const p0 = at(Math.cos(a0) * R0, cy + Math.sin(a0) * R0, 0.3), p1 = at(Math.cos(a1) * R0, cy + Math.sin(a1) * R0, 0.3);
        const tri = [ctr, p0, p1], uvs = [[0.5, 0.5], [0.5 - Math.cos(a0) / 2, 0.5 + Math.sin(a0) / 2], [0.5 - Math.cos(a1) / 2, 0.5 + Math.sin(a1) / 2]];
        // a triangle as a quad with a doubled corner keeps the builder simple
        B.quad(K, tri[0], tri[1], tri[2], tri[2], [nx, 0, nz], [1, 1, 1], [uvs[0], uvs[1], uvs[2], uvs[2]]);
      }
      // battlements along this side of the gallery
      const mer = 1.5, count = 5, gap = (Cw - mer) / (count - 1);
      B.box(S, nx * (Cw / 2 - 0.3), 72.2, nz * (Cw / 2 - 0.3), nx ? 0.6 : Cw, 0.9, nx ? Cw : 0.6, 0, stone);
      for (let i = 0; i < count; i++) { const s = -Cw / 2 + mer / 2 + i * gap; B.box(S, nx * (Cw / 2 - 0.3) + tx * s, 72.2, nz * (Cw / 2 - 0.3) + tz * s, nx ? 0.6 : mer, 2.4, nx ? mer : 0.6, 0, stone); }
    }
    // the set-back top: an eight-sided drum, corbel ring, battlements, cap and pole
    const oct = (rad, rot = Math.PI / 8) => { const o = []; for (let i = 0; i < 8; i++) o.push([Math.cos(rot + i * Math.PI / 4) * rad, Math.sin(rot + i * Math.PI / 4) * rad]); return o; };
    addSolid(B, S, oct(4.4), 72.2, 80.6, stone, roof); addSolid(B, S, oct(4.8), 80.6, 81.4, trim, roof);
    const drum = positive(oct(4.4));
    for (let i = 0; i < 8; i++) { const a = drum[i], b = drum[(i + 1) % 8], L = Math.hypot(b[0] - a[0], b[1] - a[1]); addPanel(B, S, a, b, L / 2 - 0.7, L / 2 + 0.7, 74.2, 78.8, 0.05, dark); }
    const ring = positive(oct(4.8));
    for (let i = 0; i < 8; i++) { const a = ring[i], b = ring[(i + 1) % 8], mx = (a[0] + b[0]) / 2, mz = (a[1] + b[1]) / 2; B.box(S, mx * 0.94, 81.4, mz * 0.94, 1.5, 1.7, 0.6, Math.atan2(b[1] - a[1], b[0] - a[0]), stone); B.box(S, a[0] * 0.95, 81.4, a[1] * 0.95, 0.8, 1.7, 0.8, Math.atan2(a[1], a[0]), stone); }
    addSolid(B, S, oct(3.1), 81.4, 83.2, roof, roof);
    const tip = [0, 85.4, 0], cap = oct(3.1); for (let i = 0; i < 8; i++) B.tri(S, [cap[i][0], 83.2, cap[i][1]], [cap[(i + 1) % 8][0], 83.2, cap[(i + 1) % 8][1]], tip, roof, [cap[i][0], 1, cap[i][1]]);
    B.box(S, 0, 85.2, 0, 0.22, 2.8, 0.22, 0, trim);
    return [M.prop, M.glow, M.clock];
  }

  function buildSchool(B, h, c, r) {
    // A tall slab along Arch St, a low glass pavilion along W Baltimore St with the entrance,
    // a glass front with sun-shade bands on the slab's south end.
    const WALL = 0, GLASS = 1, GLOW = 2, P = (k) => positive(pairs(h.parts[k], c[0], c[1]));
    const brick = rgb(0x5d5852), metal = rgb(C.metal), white = [1, 1, 1], fin = rgb(0x8e8f93), HS = 48, lit = [1, 1, 1];
    const slab = P('slab');
    addBuilding(B, WALL, slab, null, HS, r, { wallCol: brick, clutter: false, noShop: true });
    addSolid(B, WALL, P('penthouse'), HS - 0.9, HS + 6, metal, rgb(0x5e5f63)); addSolid(B, WALL, P('penthouse2'), HS - 0.9, HS + 4.5, metal, rgb(0x5e5f63));
    for (let i = 0; i < slab.length; i++) { // glass over every long wall that faces the street
      const a = slab[i], b = slab[(i + 1) % slab.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]), nz = -(b[0] - a[0]) / L;
      if (nz < 0.9 || L < 6) continue;
      addPanel(B, GLASS, a, b, 0.8, L - 0.8, 4.4, HS - 2, 0.12, white, [24, 28]);
      for (let y = 4.4; y < HS - 1.5; y += HS / 14) { const mx = (a[0] + b[0]) / 2, mz = (a[1] + b[1]) / 2; B.box(WALL, mx, y, mz + 0.45, L - 0.6, 0.14, 0.9, Math.atan2(b[1] - a[1], b[0] - a[0]), fin, true); }
    }
    for (const [k, ht] of [['pavilion', 13], ['low', 8]]) {
      const ring = P(k); addSolid(B, WALL, ring, 0, ht, metal, rgb(0x8a8b8f));
      for (let i = 0; i < ring.length; i++) { const a = ring[i], b = ring[(i + 1) % ring.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]), nz = -(b[0] - a[0]) / L, nx = (b[1] - a[1]) / L; if ((nz > 0.9 || nx < -0.9) && L > 5) addPanel(B, GLASS, a, b, 0.5, L - 0.5, 0.5, ht - 1, 0.1, white, [24, 28]); }
    }
    // the entrance: lit doors under a canopy on two posts
    const dx = h.door[0] - c[0], dz = h.door[1] - c[1];
    B.quad(GLOW, [dx - 3.4, 0.15, dz + 0.22], [dx + 3.4, 0.15, dz + 0.22], [dx + 3.4, 3.3, dz + 0.22], [dx - 3.4, 3.3, dz + 0.22], [0, 0, 1], lit);
    B.box(WALL, dx, 3.7, dz + 1.9, 10, 0.35, 3.8, 0, rgb(0xa5a6aa), true);
    B.box(WALL, dx - 4.5, 0, dz + 3.4, 0.3, 3.7, 0.3, 0, fin); B.box(WALL, dx + 4.5, 0, dz + 3.4, 0.3, 3.7, 0.3, 0, fin);
    B.box(GLOW, dx, 3.6, dz + 1.9, 9.4, 0.08, 3.2, 0, lit, true); // light under the canopy
    return [M.wall, M.curtain, M.glow];
  }

  function buildStation(B, ring, H, r) {
    // The fire station that wraps the tower's foot: low, plain, a row of engine doors toward W Lombard St.
    const WALL = 0, GLOW = 1, wallCol = rgb(0x4b4b4f), dark = rgb(0x18181b), lit = [1, 1, 1], pr = positive(ring);
    addBuilding(B, WALL, pr, null, H, r, { wallCol, blank: true, roofCol: rgb(0x56565a) });
    for (let i = 0; i < pr.length; i++) {
      const a = pr[i], b = pr[(i + 1) % pr.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]), nz = -(b[0] - a[0]) / L;
      if (nz < 0.9 || L < 12) continue;
      const n = Math.floor((L - 2) / 5.6), start = (L - n * 5.6) / 2;
      for (let k = 0; k < n; k++) { const t = start + k * 5.6 + 0.6; addPanel(B, WALL, a, b, t, t + 4.4, 0.1, 4.7, 0.08, dark); addPanel(B, GLOW, a, b, t, t + 4.4, 4.8, 5.3, 0.1, lit); }
    }
    return [M.wall, M.glow];
  }

  // ---- trees, cars, lamps and signals, each kind merged into one mesh
  {
    const T = new Builder(), ico = new THREE.IcosahedronGeometry(1, 0).toNonIndexed().getAttribute('position'), r = rng(31);
    const trunk = rgb(C.trunk);
    for (const [x, z, h] of D.trees) {
      if (gone(x, z, h * 0.36)) { for (let i = 0; i < 11; i++) r(); continue; } // the same random draws, so the other trees keep their shapes
      const tr = 0.16 + h * 0.012, th = h * 0.42;
      for (let i = 0; i < 5; i++) { const a0 = i / 5 * 6.2832, a1 = (i + 1) / 5 * 6.2832; T.quad(0, [x + Math.cos(a0) * tr, 0, z + Math.sin(a0) * tr], [x + Math.cos(a1) * tr, 0, z + Math.sin(a1) * tr], [x + Math.cos(a1) * tr * 0.7, th, z + Math.sin(a1) * tr * 0.7], [x + Math.cos(a0) * tr * 0.7, th, z + Math.sin(a0) * tr * 0.7], [Math.cos((a0 + a1) / 2), 0, Math.sin((a0 + a1) / 2)], trunk); }
      const leaf = rgb(C.leaf, 0.8 + r() * 0.45);
      for (const [oy, rad, off] of [[0.66, 0.3, 0], [0.84, 0.2, 0.1]]) {
        const cr = h * rad * (0.9 + r() * 0.25), cy = h * oy, rot = r() * 6.28, cs = Math.cos(rot), sn = Math.sin(rot), ox = (r() - 0.5) * h * off, oz = (r() - 0.5) * h * off, sy = 0.8 + r() * 0.25;
        const V = (i) => { const px = ico.getX(i), py = ico.getY(i), pz = ico.getZ(i); return [x + ox + (px * cs - pz * sn) * cr, cy + py * cr * sy, z + oz + (px * sn + pz * cs) * cr]; };
        for (let i = 0; i < ico.count; i += 3) { const a = V(i), b = V(i + 1), c = V(i + 2); T.tri(0, a, b, c, (N) => mix(leaf, [0, 0, 0], 0.28 - 0.28 * Math.max(0, N[1])), [(a[0] + b[0] + c[0]) / 3 - x - ox, (a[1] + b[1] + c[1]) / 3 - cy, (a[2] + b[2] + c[2]) / 3 - z - oz]); }
      }
    }
    add('trees', T.build(), M.prop, true, false);

    const K = new Builder();
    for (const [x, z, a, ci] of D.cars) {
      if (gone(x, z, 2.4)) continue;
      const col = rgb(C.cars[ci % C.cars.length]);
      K.box(0, x, 0.28, z, 4.5, 0.82, 1.8, a, col); K.box(0, x - Math.cos(a) * 0.25, 1.1, z - Math.sin(a) * 0.25, 2.5, 0.55, 1.58, a, mix(col, [0, 0, 0], 0.45));
    }
    add('cars', K.build(), M.prop, true, false);

    const Pl = new Builder(), Gl = new Builder(), Po = new Builder(), pole = rgb(C.pole), on = [1, 1, 1];
    const uvq = [[0, 0], [1, 0], [1, 1], [0, 1]];
    for (const [x, z, a] of D.lamps) {
      if (gone(x, z, 2.2)) continue; // the post, its lamp and its pool of light go together
      const cx = Math.cos(a), cz = Math.sin(a);
      Pl.box(0, x, 0, z, 0.18, 8.4, 0.18, a, pole); Pl.box(0, x + cx * 0.9, 8.25, z + cz * 0.9, 1.9, 0.12, 0.12, a, pole);
      Gl.box(0, x + cx * 1.7, 8.05, z + cz * 1.7, 0.75, 0.16, 0.34, a, on, true);
      const px = x + cx * 1.9, pz = z + cz * 1.9, R = 6.5;
      Po.flat(0, [px - R, pz - R], [px + R, pz - R], [px + R, pz + R], [px - R, pz + R], KERB + 0.1, on, uvq);
    }
    for (const [x, z, a] of D.signals) {
      if (gone(x, z, 0.6)) continue;
      const cx = Math.cos(a), cz = Math.sin(a);
      Pl.box(0, x, 0, z, 0.16, 5.6, 0.16, a, pole); Pl.box(0, x + cx * 0.28, 4.4, z + cz * 0.28, 0.36, 1.15, 0.36, a, rgb(0x1c1c1f));
      Gl.box(0, x + cx * 0.5, 4.75, z + cz * 0.5, 0.1, 0.24, 0.24, a, on, true);
    }
    add('poles', Pl.build(), M.prop, false, false);
    add('glow', Gl.build(), M.glow, false, false);
    const pools = add('pools', Po.build(), M.pool, false, false); pools.renderOrder = 2;
  }

  // ---- plain far blocks so the horizon is never empty
  if (opts.skyline !== false) {
    const S = new Builder(), r = rng(1907), b = bounds, cx = (b.minX + b.maxX) / 2, cz = (b.minZ + b.maxZ) / 2;
    const hx = (b.maxX - b.minX) / 2, hz = (b.maxZ - b.minZ) / 2;
    for (let i = 0; i < 230; i++) {
      const a = r() * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a);
      const edge = Math.min(hx / Math.abs(ca || 1e-6), hz / Math.abs(sa || 1e-6)); // distance to the edge of the mapped box
      const sx = 26 + r() * 60, sz = 26 + r() * 60, d = edge + 60 + Math.pow(r(), 1.5) * 1100;
      const x = cx + ca * d, z = cz + sa * d;
      // the tall cluster of downtown lies to the east and north-east; the west is low
      const east = Math.max(0, ca * 0.85 - sa * 0.35), tall = east > 0.45 && r() < 0.5;
      const h = tall ? 60 + r() * 110 * east : 10 + r() * (16 + 30 * east);
      const col = rgb(C.walls[Math.floor(r() * 4)], 0.62 + r() * 0.2);
      addBuilding(S, 0, [[x - sx / 2, z - sz / 2], [x + sx / 2, z - sz / 2], [x + sx / 2, z + sz / 2], [x - sx / 2, z + sz / 2]], null, h, r, { wallCol: col, clutter: false, noShop: true });
    }
    add('skyline', S.build(), M.wall, false, false);
  }

  // ---- what the caller gets
  const byHero = (k) => buildings.find((e) => e.mesh === heroMesh[k]);
  const landmarks = {
    school: { x: byHero('school').x, z: byHero('school').z, height: LM.school.height, mesh: heroMesh.school, door: { x: LM.school.door[0], z: LM.school.door[1] }, building: byHero('school') },
    park: { x: LM.park.x, z: LM.park.z, radius: LM.park.radius, halfX: LM.park.halfX, halfZ: LM.park.halfZ, name: LM.park.name },
    tower: { x: LM.tower.x, z: LM.tower.z, height: LM.tower.height, mesh: heroMesh.tower, width: LM.tower.width, building: byHero('tower') },
  };
  const streets = D.streets.map((s) => ({ name: s.name, points: pairs(s.p), width: s.w, kind: s.k, oneway: !!s.o }));
  return {
    group, route, landmarks, buildings, streets, bounds, metres: true,
    // extras beyond the contract
    context: { mesh: meshes.context || null, buildings: context }, // far buildings, merged into one mesh
    areas: D.areas.map((a) => ({ kind: a.k, name: a.n, footprint: pairs(a.p) })),
    meshes, materials: M, kerb: KERB, credit: D.credit, approximate: !!D.approximate,
  };
}
