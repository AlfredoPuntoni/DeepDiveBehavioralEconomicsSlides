#!/usr/bin/env node
// tools/city-fetch.mjs
// Fetches a few blocks of downtown Baltimore from OpenStreetMap and reduces them
// to web/host/city-data.json, the small file web/host/city.js builds its model from.
//
//   node tools/city-fetch.mjs                 fetch, reduce, write web/host/city-data.json
//   node tools/city-fetch.mjs --raw file.json reduce a raw download kept from an earlier run
//   node tools/city-fetch.mjs --save-raw f    also keep the raw download
//   node tools/city-fetch.mjs --out f         write somewhere else
//
// Map data © OpenStreetMap contributors (ODbL, https://www.openstreetmap.org/copyright).
//
// Privacy: the only thing sent to a map service is the bounding box below.
// Every building, the landmark ones included, is picked out of the download locally.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const arg = (k) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : null; };
const OUT = arg('--out') || path.join(HERE, '../web/host/city-data.json');

// south, west, north, east
const BBOX = { s: 39.2850, w: -76.6295, n: 39.2915, e: -76.6175 };

// ---------------------------------------------------------------- fetch
async function fetchRaw() {
  const { s, w, n, e } = BBOX;
  const q = `[out:json][timeout:60];(way(${s},${w},${n},${e});relation(${s},${w},${n},${e});node(${s},${w},${n},${e}););out body;>;out skel qt;`;
  const tries = [
    { name: 'openstreetmap.org map call', url: `https://api.openstreetmap.org/api/0.6/map.json?bbox=${w},${s},${e},${n}` },
    ...['overpass-api.de', 'overpass.kumi.systems', 'overpass.private.coffee'].map((h) => ({
      name: h, url: `https://${h}/api/interpreter`, body: 'data=' + encodeURIComponent(q),
    })),
  ];
  for (const t of tries) {
    try {
      const ctl = new AbortController();
      const timer = setTimeout(() => ctl.abort(), 90000);
      const res = await fetch(t.url, {
        method: t.body ? 'POST' : 'GET', body: t.body, signal: ctl.signal,
        headers: { 'User-Agent': 'city-model-builder/1.0', ...(t.body ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}) },
      });
      clearTimeout(timer);
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const j = await res.json();
      if (!j.elements || j.elements.length < 100) throw new Error('too few elements');
      console.log(`fetched ${j.elements.length} elements from ${t.name}`);
      return { data: j, source: t.name };
    } catch (err) { console.log(`  ${t.name} failed: ${err.message}`); }
  }
  throw new Error('every map server refused; nothing fetched');
}

let raw, source;
if (arg('--raw')) { raw = JSON.parse(fs.readFileSync(arg('--raw'), 'utf8')); source = 'openstreetmap.org map call (cached)'; }
else { const r = await fetchRaw(); raw = r.data; source = r.source; if (arg('--save-raw')) fs.writeFileSync(arg('--save-raw'), JSON.stringify(raw)); }

// ---------------------------------------------------------------- survey frame
// Work in a "survey" frame first (metres, +x east, +z south, about a fixed point),
// then shift everything so the origin lands on the kerb in front of the school door.
const LAT0 = 39.28905, LON0 = -76.6252, RAD = Math.PI / 180, R = 6378137;
const KX = RAD * R * Math.cos(LAT0 * RAD), KZ = RAD * R;
const proj = (n) => [(n.lon - LON0) * KX, -(n.lat - LAT0) * KZ];
const B = { minX: (BBOX.w - LON0) * KX, maxX: (BBOX.e - LON0) * KX, minZ: -(BBOX.n - LAT0) * KZ, maxZ: -(BBOX.s - LAT0) * KZ };

const nodes = new Map(), ways = new Map(), rels = [];
for (const e of raw.elements) {
  if (e.type === 'node') nodes.set(e.id, e); else if (e.type === 'way') ways.set(e.id, e); else rels.push(e);
}
const wpts = (w) => w.nodes.map((id) => nodes.get(id)).filter(Boolean).map(proj);

// ---------------------------------------------------------------- small geometry kit
const sub = (a, b) => [a[0] - b[0], a[1] - b[1]];
const len = (a) => Math.hypot(a[0], a[1]);
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const lerp2 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
function areaOf(p) { let s = 0; for (let i = 0, j = p.length - 1; i < p.length; j = i++) s += (p[j][0] * p[i][1] - p[i][0] * p[j][1]); return s / 2; }
function centroid(p) {
  let a = 0, x = 0, z = 0;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) { const c = p[j][0] * p[i][1] - p[i][0] * p[j][1]; a += c; x += (p[j][0] + p[i][0]) * c; z += (p[j][1] + p[i][1]) * c; }
  if (Math.abs(a) < 1e-9) return p[0];
  return [x / (3 * a), z / (3 * a)];
}
function inPoly(pt, poly) {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if ((a[1] > pt[1]) !== (b[1] > pt[1]) && pt[0] < (b[0] - a[0]) * (pt[1] - a[1]) / (b[1] - a[1]) + a[0]) c = !c;
  }
  return c;
}
function segDist(p, a, b) {
  const dx = b[0] - a[0], dz = b[1] - a[1]; const l2 = dx * dx + dz * dz;
  let t = l2 ? ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / l2 : 0; t = Math.max(0, Math.min(1, t));
  return { d: Math.hypot(p[0] - a[0] - dx * t, p[1] - a[1] - dz * t), t, pt: [a[0] + dx * t, a[1] + dz * t] };
}
function polyDist(p, line) { let best = { d: 1e9 }; for (let i = 0; i + 1 < line.length; i++) { const r = segDist(p, line[i], line[i + 1]); if (r.d < best.d) best = { ...r, i }; } return best; }
function dp(points, tol) { // Douglas-Peucker, open line
  if (points.length < 3) return points.slice();
  const keep = new Uint8Array(points.length); keep[0] = keep[points.length - 1] = 1;
  const stack = [[0, points.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop(); let md = 0, mi = -1;
    for (let i = a + 1; i < b; i++) { const d = segDist(points[i], points[a], points[b]).d; if (d > md) { md = d; mi = i; } }
    if (md > tol) { keep[mi] = 1; stack.push([a, mi], [mi, b]); }
  }
  return points.filter((_, i) => keep[i]);
}
function dpRing(ring, tol) { // closed ring without a repeated end point
  if (ring.length < 5) return ring.slice();
  const c = centroid(ring); let far = 0, fd = -1;
  ring.forEach((p, i) => { const d = dist(p, c); if (d > fd) { fd = d; far = i; } });
  const rot = ring.slice(far).concat(ring.slice(0, far)); rot.push(rot[0]);
  const out = dp(rot, tol); out.pop(); return out;
}
function clipPoly(poly, b) { // Sutherland-Hodgman against the bounds box
  const edges = [
    [(p) => p[0] >= b.minX, (p, q) => lerp2(p, q, (b.minX - p[0]) / (q[0] - p[0]))],
    [(p) => p[0] <= b.maxX, (p, q) => lerp2(p, q, (b.maxX - p[0]) / (q[0] - p[0]))],
    [(p) => p[1] >= b.minZ, (p, q) => lerp2(p, q, (b.minZ - p[1]) / (q[1] - p[1]))],
    [(p) => p[1] <= b.maxZ, (p, q) => lerp2(p, q, (b.maxZ - p[1]) / (q[1] - p[1]))],
  ];
  let out = poly;
  for (const [inside, cut] of edges) {
    const src = out; out = [];
    for (let i = 0; i < src.length; i++) {
      const p = src[i], q = src[(i + 1) % src.length];
      if (inside(p)) { out.push(p); if (!inside(q)) out.push(cut(p, q)); } else if (inside(q)) out.push(cut(p, q));
    }
    if (!out.length) break;
  }
  return out;
}
function clipLine(line, b) { // returns pieces of the line inside the bounds
  const inside = (p) => p[0] >= b.minX && p[0] <= b.maxX && p[1] >= b.minZ && p[1] <= b.maxZ;
  const pieces = []; let cur = [];
  for (let i = 0; i < line.length; i++) {
    const p = line[i];
    if (inside(p)) cur.push(p); else { if (cur.length > 1) pieces.push(cur); cur = []; }
  }
  if (cur.length > 1) pieces.push(cur);
  return pieces;
}
function mulberry(seed) { let a = seed >>> 0; return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
const rnd = mulberry(20261202);
const closedRing = (p) => { const r = p.slice(); if (r.length > 1 && dist(r[0], r[r.length - 1]) < 0.01) r.pop(); return r; };

// ---------------------------------------------------------------- buildings
// Heights nobody has tagged, from what is known of the place. Metres.
const KNOWN_HEIGHTS = {
  338036904: 50, 338036901: 28, 507830904: 52, 507861380: 58, 338084058: 24, 338084053: 30, 338084070: 26,
  338084052: 40, 132349874: 45, 338084056: 30, 338084057: 27, 1198336336: 36, 1198336337: 30, 507861372: 36,
  338029325: 25, 394932667: 24, 338029316: 58, 336382840: 66, 1013904592: 45, 124214574: 36, 124214571: 18,
  70990345: 42, 337088565: 30, 337088569: 15, 338029318: 26, 338029389: 32, 338029418: 24, 338029398: 16,
  1014124382: 68, 336377028: 40, 336376982: 15, 70990301: 45, 337088563: 25, 338084060: 26, 338084081: 24,
  132349897: 36, 338029332: 30, 336375214: 75, 507846171: 40, 338084074: 30, 1113151676: 12, 338029320: 18,
  338084069: 22, 338084054: 30, 338084063: 30, 338084071: 22, 338029357: 30,
};
const KNOWN_REL_HEIGHTS = { 4780208: 34, 4757464: 22, 7397641: 22, 7397642: 24, 4757437: 22, 4757502: 16, 14138636: 30 };
const HERO = { 338029366: 'tower', 338036910: 'school', 338029317: 'station' };

function ringsFromMembers(members, role) {
  const segs = members.filter((m) => m.type === 'way' && (m.role || 'outer') === role).map((m) => ways.get(m.ref)).filter(Boolean).map((w) => w.nodes.slice());
  const rings = [];
  while (segs.length) {
    let cur = segs.pop();
    let grew = true;
    while (cur[0] !== cur[cur.length - 1] && grew) {
      grew = false;
      for (let i = 0; i < segs.length; i++) {
        const s = segs[i];
        if (s[0] === cur[cur.length - 1]) cur = cur.concat(s.slice(1));
        else if (s[s.length - 1] === cur[cur.length - 1]) cur = cur.concat(s.slice(0, -1).reverse());
        else if (s[s.length - 1] === cur[0]) cur = s.slice(0, -1).concat(cur);
        else if (s[0] === cur[0]) cur = s.slice(1).reverse().concat(cur);
        else continue;
        segs.splice(i, 1); grew = true; break;
      }
    }
    if (cur.length > 3 && cur[0] === cur[cur.length - 1]) rings.push(cur.map((id) => nodes.get(id)).filter(Boolean).map(proj));
  }
  return rings;
}

function heightFor(tags, id, area, known) {
  let est = false, h = parseFloat(tags.height);
  if (!(h > 0)) {
    if (known) { h = known; est = true; }
    else if (parseFloat(tags['building:levels']) > 0) {
      const lv = parseFloat(tags['building:levels']);
      const garage = tags.building === 'parking' || tags.parking === 'multi-storey';
      h = lv * (garage ? 3.1 : 3.5) + (garage ? 1 : 1.2);
    } else {
      est = true;
      const j = ((id * 2654435761) >>> 0) / 4294967296; // steady per-building jitter
      const base = area < 30 ? 3.2 : area < 55 ? 5 : area < 100 ? 10 : area < 300 ? 12 : area < 1000 ? 15 : area < 3000 ? 20 : 24; // sheds and kiosks, row houses, then larger blocks
      h = base * (0.86 + 0.3 * j);
    }
  }
  return { h, est };
}

const buildings = [];
let hEst = 0, hTagged = 0;
function addBuilding(id, tags, outer, holes, knownH) {
  let ring = closedRing(outer);
  if (ring.length < 3) return;
  const c = centroid(ring);
  if (c[0] < B.minX - 5 || c[0] > B.maxX + 5 || c[1] < B.minZ - 5 || c[1] > B.maxZ + 5) return;
  if (tags.location === 'underground' || parseFloat(tags.layer) < 0) return;
  ring = dpRing(ring, 0.25);
  if (areaOf(ring) < 0) ring.reverse(); // one winding for all
  const area = Math.abs(areaOf(ring));
  if (area < 12 || ring.length < 3) return;
  const { h, est } = heightFor(tags, id, area, knownH);
  if (est) hEst++; else hTagged++;
  const b = { id: String(id), name: tags.name || '', h: +h.toFixed(1), p: ring, c };
  if (holes && holes.length) b.holes = holes.map((r) => dpRing(closedRing(r), 0.25)).filter((r) => r.length >= 3 && Math.abs(areaOf(r)) > 15);
  if (tags.building === 'parking' || tags.parking === 'multi-storey') b.k = 'g';
  if (HERO[id]) b.hero = HERO[id];
  if (est) b.e = 1;
  buildings.push(b);
}
for (const w of ways.values()) {
  const t = w.tags; if (!t || !t.building || t.building === 'no') continue;
  if (w.nodes[0] !== w.nodes[w.nodes.length - 1]) continue;
  addBuilding(w.id, t, wpts(w), null, KNOWN_HEIGHTS[w.id]);
}
for (const r of rels) {
  const t = r.tags; if (!t || !t.building || t.type !== 'multipolygon') continue;
  const outers = ringsFromMembers(r.members, 'outer'), inners = ringsFromMembers(r.members, 'inner');
  outers.forEach((o, i) => addBuilding('r' + r.id + (i ? '_' + i : ''), t, o, inners.filter((h) => inPoly(h[0], o)), KNOWN_REL_HEIGHTS[r.id]));
}
const bEdges = [];
for (const b of buildings) for (let i = 0; i < b.p.length; i++) bEdges.push([b.p[i], b.p[(i + 1) % b.p.length]]);
for (const b of buildings) {
  let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
  for (const p of b.p) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); z0 = Math.min(z0, p[1]); z1 = Math.max(z1, p[1]); }
  b.bb = [x0, x1, z0, z1];
}
const inAnyBuilding = (p, pad = 0) => buildings.some((b) => p[0] > b.bb[0] - pad && p[0] < b.bb[1] + pad && p[1] > b.bb[2] - pad && p[1] < b.bb[3] + pad && (inPoly(p, b.p) || (pad > 0 && polyDist(p, b.p.concat([b.p[0]])).d < pad)));

// ---------------------------------------------------------------- streets
const CARVED = new Set(['primary', 'secondary', 'tertiary', 'residential', 'unclassified', 'primary_link', 'secondary_link', 'tertiary_link']);
const CLASS_W = { primary: 15, secondary: 13, tertiary: 11.6, residential: 9, unclassified: 9, primary_link: 6.5, secondary_link: 6.5, tertiary_link: 6.5, service: 5 };
// Kerb to kerb, read off aerial photographs, for the streets of the walk. OSM carries no kerb lines here.
const STREET_W = { 'West Baltimore Street': 15.5, 'South Eutaw Street': 15.2, 'North Eutaw Street': 15.2 };
function rayClear(p, n, max = 45) { // distance from p along n to the first building wall
  let best = max;
  for (const [a, b] of bEdges) {
    const ex = b[0] - a[0], ez = b[1] - a[1]; const den = n[0] * ez - n[1] * ex; if (Math.abs(den) < 1e-9) continue;
    const ax = a[0] - p[0], az = a[1] - p[1];
    const t = (ax * ez - az * ex) / den, u = (ax * n[1] - az * n[0]) / den;
    if (t > 0 && t < best && u >= 0 && u <= 1) best = t;
  }
  return best;
}
function sampleLine(line, step, from = 0) { // [{p, dir, s}] along a polyline
  const out = []; let acc = 0, next = from;
  for (let i = 0; i + 1 < line.length; i++) {
    const a = line[i], b = line[i + 1], L = dist(a, b); if (L < 1e-6) continue;
    const dir = [(b[0] - a[0]) / L, (b[1] - a[1]) / L];
    while (next <= acc + L) { out.push({ p: lerp2(a, b, (next - acc) / L), dir, s: next }); next += step; }
    acc += L;
  }
  return out;
}
const lineLen = (l) => { let s = 0; for (let i = 0; i + 1 < l.length; i++) s += dist(l[i], l[i + 1]); return s; };

const roadWays = []; // carved roads and named alleys
for (const w of ways.values()) {
  const t = w.tags; if (!t || !t.highway) continue;
  const alley = t.highway === 'service' && !!t.name;
  if (!CARVED.has(t.highway) && !alley) continue;
  if (t.area === 'yes' || t.tunnel === 'yes') continue;
  const pts = wpts(w); if (pts.length < 2 || pts.length !== w.nodes.length) continue;
  if (!pts.some((p) => p[0] > B.minX && p[0] < B.maxX && p[1] > B.minZ && p[1] < B.maxZ)) continue;
  roadWays.push({ id: w.id, name: t.name || '', cls: alley ? 'alley' : t.highway, oneway: t.oneway === 'yes', lanes: parseFloat(t.lanes) || 0, nodes: w.nodes, pts, L: lineLen(pts) });
}
function measure(rw) { // how far the nearest walls stand from the centre line, each side
  const L = rw.L, sm = sampleLine(rw.pts, 5, Math.min(12, L / 2)).filter((s) => s.s < L - Math.min(12, L / 3));
  const clears = [], f2f = [], lean = [];
  for (const s of sm) {
    const n = [-s.dir[1], s.dir[0]];
    const l = rayClear(s.p, n), r = rayClear(s.p, [-n[0], -n[1]]);
    if (Math.min(l, r) < 45) clears.push(Math.min(l, r));
    if (l < 45 && r < 45) { f2f.push(l + r); lean.push((l - r) / 2); }
  }
  const med = (a, q = 0.5) => (a.length ? a.slice().sort((x, y) => x - y)[Math.floor(a.length * q)] : null);
  return { side: clears.length >= 2 ? med(clears, 0.25) : null, sideMid: clears.length >= 2 ? med(clears, 0.5) : null, f2f: med(f2f), lean: f2f.length >= 3 && med(f2f) <= 40 ? med(lean) : 0 };
}
// OSM centre lines sit a few metres off the middle of some streets. Where the walls on
// both sides say so clearly, slide the line toward the middle (never more than 4 m).
const nodeShift = new Map();
for (const rw of roadWays) {
  const m = rw.cls === 'alley' ? 0 : measure(rw).lean;
  rw.shift = Math.sign(m) * Math.min(4, Math.max(0, Math.abs(m) - 1.5));
  rw.known = m !== 0;
}
const endNormal = (rw, atStart) => { const a = atStart ? rw.pts[0] : rw.pts[rw.pts.length - 2], b = atStart ? rw.pts[1] : rw.pts[rw.pts.length - 1], d = sub(b, a), L = len(d) || 1; return [-d[1] / L, d[0] / L]; };
for (let pass = 0; pass < 3; pass++) { // a stretch with no walls to judge by follows its neighbours on the same street
  for (const rw of roadWays) {
    if (rw.known || rw.cls === 'alley' || !rw.name) continue;
    const got = [];
    for (const atStart of [true, false]) {
      const id = atStart ? rw.nodes[0] : rw.nodes[rw.nodes.length - 1], n = endNormal(rw, atStart);
      for (const o of roadWays) {
        if (o === rw || !o.known || o.name !== rw.name) continue;
        const oStart = o.nodes[0] === id, oEnd = o.nodes[o.nodes.length - 1] === id; if (!oStart && !oEnd) continue;
        const on = endNormal(o, oStart); got.push((on[0] * n[0] + on[1] * n[1]) * o.shift);
      }
    }
    if (got.length) { rw.shift = got.reduce((a, b) => a + b, 0) / got.length; rw.known = true; }
  }
}
for (const rw of roadWays) {
  rw.nodes.forEach((id, i) => {
    const a = rw.pts[Math.max(0, i - 1)], b = rw.pts[Math.min(rw.pts.length - 1, i + 1)], d = sub(b, a), L = len(d) || 1;
    const v = [-d[1] / L * rw.shift, d[0] / L * rw.shift];
    const byName = nodeShift.get(id) || nodeShift.set(id, new Map()).get(id);
    const k = rw.name || 'way' + rw.id, e = byName.get(k) || byName.set(k, [0, 0, 0]).get(k);
    e[0] += v[0]; e[1] += v[1]; e[2]++;
  });
}
const rpos = (id) => { // where a road node sits after the slide
  const p = proj(nodes.get(id)), m = nodeShift.get(id); if (!m) return p;
  let x = 0, z = 0; for (const e of m.values()) { x += e[0] / e[2]; z += e[1] / e[2]; }
  return [p[0] + x, p[1] + z];
};
for (const rw of roadWays) {
  rw.pts = rw.nodes.map(rpos); rw.L = lineLen(rw.pts);
  const { side, sideMid, f2f } = measure(rw);
  const est = rw.lanes > 0 ? rw.lanes * 3.3 + (rw.lanes <= 3 ? 4.8 : 2.4) : CLASS_W[rw.cls === 'alley' ? 'service' : rw.cls];
  let wdt;
  if (rw.cls === 'alley') wdt = Math.max(3, Math.min(5, side ? 2 * side - 0.8 : 5));
  else if (STREET_W[rw.name]) wdt = Math.max(6, Math.min(STREET_W[rw.name], sideMid ? 2 * sideMid - 5 : 99));
  else {
    wdt = est;
    if (side) { const F = 2 * side; wdt = Math.min(F <= 30 ? Math.max(est, F - 8) : est, est + 5, F - 5); }
    wdt = Math.max(4.5, wdt);
  }
  rw.w = wdt; rw.f2f = f2f;
}

// ---------------------------------------------------------------- road field and blocks
const CELL = 0.5;
const NX = Math.ceil((B.maxX - B.minX) / CELL) + 1, NZ = Math.ceil((B.maxZ - B.minZ) / CELL) + 1;
const field = new Float32Array(NX * NZ).fill(3); // > 0 pavement and blocks, < 0 road
for (const rw of roadWays) {
  const hw = rw.w / 2, pad = hw + 3.5;
  for (let s = 0; s + 1 < rw.pts.length; s++) {
    const a = rw.pts[s], b = rw.pts[s + 1];
    const i0 = Math.max(0, Math.floor((Math.min(a[0], b[0]) - pad - B.minX) / CELL)), i1 = Math.min(NX - 1, Math.ceil((Math.max(a[0], b[0]) + pad - B.minX) / CELL));
    const j0 = Math.max(0, Math.floor((Math.min(a[1], b[1]) - pad - B.minZ) / CELL)), j1 = Math.min(NZ - 1, Math.ceil((Math.max(a[1], b[1]) + pad - B.minZ) / CELL));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const d = segDist([B.minX + i * CELL, B.minZ + j * CELL], a, b).d - hw;
      if (d < field[j * NX + i]) field[j * NX + i] = d;
    }
  }
}
function sdf(p) { // bilinear read of the field; road outside the bounds
  const fx = (p[0] - B.minX) / CELL, fz = (p[1] - B.minZ) / CELL;
  const i = Math.floor(fx), j = Math.floor(fz);
  if (i < 0 || j < 0 || i >= NX - 1 || j >= NZ - 1) return -1;
  const tx = fx - i, tz = fz - j, k = j * NX + i;
  return (field[k] * (1 - tx) + field[k + 1] * tx) * (1 - tz) + (field[k + NX] * (1 - tx) + field[k + NX + 1] * tx) * tz;
}
function traceBlocks() {
  const f = field.slice();
  for (let i = 0; i < NX; i++) { f[i] = -1; f[(NZ - 1) * NX + i] = -1; }
  for (let j = 0; j < NZ; j++) { f[j * NX] = -1; f[j * NX + NX - 1] = -1; }
  const adj = new Map(); // edge id -> [edge ids]
  const H = (i, j) => (j * NX + i) * 2, V = (i, j) => (j * NX + i) * 2 + 1;
  const link = (a, b) => { (adj.get(a) || adj.set(a, []).get(a)).push(b); (adj.get(b) || adj.set(b, []).get(b)).push(a); };
  for (let j = 0; j < NZ - 1; j++) for (let i = 0; i < NX - 1; i++) {
    const a = f[j * NX + i] > 0, b = f[j * NX + i + 1] > 0, c = f[(j + 1) * NX + i + 1] > 0, d = f[(j + 1) * NX + i] > 0;
    const code = (a ? 1 : 0) | (b ? 2 : 0) | (c ? 4 : 0) | (d ? 8 : 0);
    if (code === 0 || code === 15) continue;
    const T = H(i, j), Rr = V(i + 1, j), Bm = H(i, j + 1), Lf = V(i, j);
    switch (code) {
      case 1: case 14: link(T, Lf); break;
      case 2: case 13: link(T, Rr); break;
      case 4: case 11: link(Rr, Bm); break;
      case 8: case 7: link(Bm, Lf); break;
      case 3: case 12: link(Lf, Rr); break;
      case 6: case 9: link(T, Bm); break;
      case 5: case 10: {
        const mid = (f[j * NX + i] + f[j * NX + i + 1] + f[(j + 1) * NX + i + 1] + f[(j + 1) * NX + i]) / 4 > 0;
        if ((code === 5) === mid) { link(T, Rr); link(Bm, Lf); } else { link(T, Lf); link(Rr, Bm); }
      }
    }
  }
  const pos = (id) => {
    const cell = id >> 1, i = cell % NX, j = (cell - i) / NX;
    if (id & 1) { const v0 = f[j * NX + i], v1 = f[(j + 1) * NX + i]; return [B.minX + i * CELL, B.minZ + (j + v0 / (v0 - v1)) * CELL]; }
    const v0 = f[j * NX + i], v1 = f[j * NX + i + 1]; return [B.minX + (i + v0 / (v0 - v1)) * CELL, B.minZ + j * CELL];
  };
  const seen = new Set(), loops = [];
  for (const start of adj.keys()) {
    if (seen.has(start)) continue;
    const loop = []; let prev = -1, cur = start;
    while (cur !== undefined && !seen.has(cur)) {
      seen.add(cur); loop.push(pos(cur));
      const nb = adj.get(cur); const nxt = nb[0] !== prev ? nb[0] : nb[1];
      prev = cur; cur = nxt;
    }
    if (loop.length > 8) loops.push(loop);
  }
  return loops;
}
function fillet(ring, r) { // round the corners that stick out into junctions
  const sign = Math.sign(areaOf(ring)), n = ring.length, out = [];
  for (let i = 0; i < n; i++) {
    const p = ring[(i + n - 1) % n], c = ring[i], q = ring[(i + 1) % n];
    const v1 = sub(p, c), v2 = sub(q, c), l1 = len(v1), l2 = len(v2);
    const cross = (c[0] - p[0]) * (q[1] - c[1]) - (c[1] - p[1]) * (q[0] - c[0]);
    const ang = Math.acos(Math.max(-1, Math.min(1, (v1[0] * v2[0] + v1[1] * v2[1]) / (l1 * l2))));
    const convex = Math.sign(cross) === sign;
    const t = r / Math.tan(ang / 2);
    if (!convex || ang < 0.9 || ang > 2.3 || l1 < t * 2.2 || l2 < t * 2.2) { out.push(c); continue; }
    const a = [c[0] + v1[0] / l1 * t, c[1] + v1[1] / l1 * t], b = [c[0] + v2[0] / l2 * t, c[1] + v2[1] / l2 * t];
    const bis = [v1[0] / l1 + v2[0] / l2, v1[1] / l1 + v2[1] / l2], bl = len(bis), cd = r / Math.sin(ang / 2);
    const o = [c[0] + bis[0] / bl * cd, c[1] + bis[1] / bl * cd];
    let a0 = Math.atan2(a[1] - o[1], a[0] - o[0]), a1 = Math.atan2(b[1] - o[1], b[0] - o[0]);
    let da = a1 - a0; while (da > Math.PI) da -= 2 * Math.PI; while (da < -Math.PI) da += 2 * Math.PI;
    for (let k = 0; k <= 4; k++) out.push([o[0] + Math.cos(a0 + da * k / 4) * r, o[1] + Math.sin(a0 + da * k / 4) * r]);
  }
  return out;
}
const rawLoops = traceBlocks().map((l) => dpRing(l, 0.12)).filter((l) => l.length >= 3 && Math.abs(areaOf(l)) > 6);
const outers = [], holeLoops = [];
for (const l of rawLoops) {
  // which side of the first edge is pavement tells an outline from a hole
  const a = l[0], b = l[1], m = lerp2(a, b, 0.5), d = sub(b, a), L = len(d) || 1, n = [-d[1] / L * 0.3, d[0] / L * 0.3];
  const side = [m[0] + n[0], m[1] + n[1]];
  const paveOnSide = sdf(side) > 0, sideInside = inPoly(side, l);
  (paveOnSide === sideInside ? outers : holeLoops).push(l);
}
const blocks = outers.map((o) => ({ o: fillet(o, 3), h: [] }));
for (const h of holeLoops) { const host = blocks.find((b) => inPoly(h[0], b.o)); if (host) host.h.push(h); }

// ---------------------------------------------------------------- buildings that stand in a road
// A footprint lying across a carved road is a walkway bridge between two buildings (or a mapping
// slip). Lift it clear of the street instead of walling the street off.
const tagsOf = (id) => (ways.get(+id) || {}).tags || {};
for (const b of buildings) {
  if (b.hero) continue;
  const pts = [b.c, ...b.p, ...b.p.map((p, i) => lerp2(p, b.p[(i + 1) % b.p.length], 0.5))];
  const onRoad = pts.filter((p) => sdf(p) < -0.5).length / pts.length;
  const t = tagsOf(b.id), saysBridge = t.building === 'bridge' || t.man_made === 'bridge' || t.bridge === 'yes';
  if (saysBridge || (sdf(b.c) < -1 && onRoad > 0.3)) {
    const minLevel = parseFloat(t['building:min_level']);
    b.y0 = minLevel > 0 ? Math.max(5, minLevel * 3.5) : 5.5; b.h = Math.min(Math.max(b.h, b.y0 + 4), b.y0 + 8);
    console.log(`  lifted as a bridge: ${b.id} ${b.name || ''} (${(onRoad * 100).toFixed(0)}% over road, tags ${JSON.stringify(t)})`);
  } else { b.deep = -Math.min(...pts.map(sdf)); b.onRoad = onRoad; }
}

// ---------------------------------------------------------------- junctions
const nodeUse = new Map();
for (const rw of roadWays) rw.nodes.forEach((id, i) => { (nodeUse.get(id) || nodeUse.set(id, []).get(id)).push({ rw, i }); });
const junctions = [];
for (const [id, uses] of nodeUse) {
  const n = nodes.get(id); if (!n) continue; const p = rpos(id);
  if (p[0] < B.minX || p[0] > B.maxX || p[1] < B.minZ || p[1] > B.maxZ) continue;
  const distinct = new Set(uses.map((u) => u.rw.name || u.rw.id));
  let degree = 0; for (const u of uses) degree += (u.i > 0 ? 1 : 0) + (u.i < u.rw.nodes.length - 1 ? 1 : 0);
  if (distinct.size < 2 || degree < 3) continue;
  const big = uses.filter((u) => ['primary', 'secondary', 'tertiary'].includes(u.rw.cls));
  const dirs = [];
  for (const u of uses) {
    const q = u.rw.pts[u.i + 1] || u.rw.pts[u.i - 1]; const d = sub(q, p), L = len(d); if (L < 0.1) continue;
    const dn = [d[0] / L, d[1] / L];
    if (!dirs.some((e) => Math.abs(e[0] * dn[0] + e[1] * dn[1]) > 0.8)) dirs.push(dn);
  }
  junctions.push({ p, r: Math.max(...uses.map((u) => u.rw.w / 2)) + 3.5, major: new Set(big.map((u) => u.rw.name)).size >= 2, dirs, names: [...distinct] });
}
const nearJunction = (p, extra = 0) => junctions.some((j) => dist(p, j.p) < j.r + extra);

// ---------------------------------------------------------------- areas, paths, crossings
const areas = [];
const GREEN = (t) => ['park', 'garden', 'playground', 'dog_park'].includes(t.leisure) || ['grass', 'village_green', 'cemetery'].includes(t.landuse);
for (const w of ways.values()) {
  const t = w.tags; if (!t || t.building || t.highway) continue;
  if (w.nodes[0] !== w.nodes[w.nodes.length - 1]) continue;
  let kind = null;
  if (GREEN(t)) kind = 'park';
  else if (t.amenity === 'parking' && t.parking !== 'multi-storey' && t.parking !== 'underground') kind = 'lot';
  else if (t.landuse === 'brownfield') kind = 'vacant';
  if (!kind) continue;
  let ring = clipPoly(closedRing(wpts(w)), B);
  if (ring.length < 3 || Math.abs(areaOf(ring)) < 40) continue;
  ring = dpRing(ring, 0.2);
  areas.push({ id: w.id, k: kind, name: t.name || '', p: ring, area: Math.abs(areaOf(ring)) });
}
const parks = areas.filter((a) => a.k === 'park');
for (const b of buildings) { // stair heads and kiosks standing in a park are low, whatever the default says
  if (b.e && !b.hero && Math.abs(areaOf(b.p)) < 200 && parks.some((a) => inPoly(b.c, a.p))) b.h = Math.min(b.h, 4.2);
}
const paths = [];
const parkPathWays = [];
for (const w of ways.values()) {
  const t = w.tags; if (!t || !t.highway) continue;
  if (!['footway', 'path', 'steps', 'pedestrian'].includes(t.highway)) continue;
  if (t.footway === 'crossing' || t.footway === 'sidewalk') continue;
  const pts = wpts(w); if (pts.length < 2) continue;
  if (t.highway === 'pedestrian') {
    if (t.area === 'yes') continue;
    for (const piece of clipLine(pts, B)) paths.push({ w: 6, p: dp(piece, 0.15), ped: 1 });
    continue;
  }
  const inside = pts.filter((p) => parks.some((a) => inPoly(p, a.p))).length;
  if (inside * 2 < pts.length) continue;
  parkPathWays.push(w);
  paths.push({ w: t.highway === 'steps' ? 2.6 : 2.2, p: dp(pts, 0.1) });
}
const crossings = [];
for (const w of ways.values()) {
  const t = w.tags; if (!t || t.footway !== 'crossing') continue;
  const pts = wpts(w); if (pts.length < 2) continue;
  const sm = sampleLine(pts, 0.25); let run = null;
  for (const s of sm) {
    if (sdf(s.p) < -0.25) { if (!run) run = [s.p, s.p]; else run[1] = s.p; }
    else { if (run && dist(run[0], run[1]) > 3.5) crossings.push(run); run = null; }
  }
  if (run && dist(run[0], run[1]) > 3.5) crossings.push(run);
}

// ---------------------------------------------------------------- landmarks and origin
const bById = (id) => buildings.find((b) => b.id === String(id));
const school = buildings.find((b) => b.hero === 'school'), tower = buildings.find((b) => b.hero === 'tower');
const station = buildings.find((b) => b.hero === 'station');
const park = areas.find((a) => a.name === 'University Square Park');
if (!school || !tower || !park) throw new Error('a landmark is missing from the download');

// The school: a tall slab along Arch St and a low glass pavilion along W Baltimore St (read off the footprint).
const schoolBB = school.bb;
const southEdgeZ = (x) => { // the long south wall of the school footprint
  let best = null;
  for (let i = 0; i < school.p.length; i++) {
    const a = school.p[i], b = school.p[(i + 1) % school.p.length];
    if (Math.abs(b[0] - a[0]) < 20) continue; const z = a[1] + (b[1] - a[1]) * (x - a[0]) / (b[0] - a[0]);
    if (x >= Math.min(a[0], b[0]) - 0.01 && x <= Math.max(a[0], b[0]) + 0.01 && (best === null || z > best)) best = z;
  }
  return best;
};
const DOOR_X = -58; // survey x of the entrance, on the pavilion front (estimate; no entrance is mapped)
const doorS = [DOOR_X, southEdgeZ(DOOR_X)];
const baltimore = roadWays.filter((r) => r.name === 'West Baltimore Street');
let foot = { d: 1e9 };
for (const r of baltimore) { const f = polyDist(doorS, r.pts); if (f.d < foot.d) foot = { ...f, rw: r }; }
const toDoor = sub(doorS, foot.pt), tdL = len(toDoor);
const ORIGIN = [foot.pt[0] + toDoor[0] / tdL * foot.rw.w / 2, foot.pt[1] + toDoor[1] / tdL * foot.rw.w / 2];

// ---------------------------------------------------------------- the walk
function graphOf(wayList, pos) { // nodes -> neighbours, from OSM ways
  const g = new Map(); g.pos = pos;
  for (const w of wayList) for (let i = 0; i + 1 < w.nodes.length; i++) {
    const a = w.nodes[i], b = w.nodes[i + 1]; if (!nodes.get(a) || !nodes.get(b)) continue;
    const d = dist(pos(a), pos(b));
    (g.get(a) || g.set(a, []).get(a)).push([b, d]); (g.get(b) || g.set(b, []).get(b)).push([a, d]);
  }
  return g;
}
function nearestNode(g, p) { let best = null, bd = 1e9; for (const id of g.keys()) { const d = dist(g.pos(id), p); if (d < bd) { bd = d; best = id; } } return best; }
function shortest(g, from, to) {
  const D = new Map([[from, 0]]), prev = new Map(), done = new Set();
  while (true) {
    let u = null, ud = 1e18; for (const [k, v] of D) if (!done.has(k) && v < ud) { ud = v; u = k; }
    if (u === null) return null; if (u === to) break; done.add(u);
    for (const [v, d] of g.get(u) || []) if (!D.has(v) || ud + d < D.get(v)) { D.set(v, ud + d); prev.set(v, u); }
  }
  const out = [to]; while (out[0] !== from) out.unshift(prev.get(out[0])); return out.map((id) => g.pos(id));
}
function alongStreet(name, from, to) { // centre line of one street between the points nearest from and to
  const list = roadWays.filter((r) => r.name === name), g = graphOf(list, rpos);
  const line = shortest(g, nearestNode(g, from), nearestNode(g, to));
  if (!line) throw new Error('no way along ' + name);
  const footOn = (p) => { let best = { d: 1e9 }; for (const r of list) { const f = polyDist(p, r.pts); if (f.d < best.d) best = f; } return best.pt; };
  const fa = footOn(from), fb = footOn(to);
  if (polyDist(fa, line).d > 0.3) line.unshift(fa);
  if (polyDist(fb, line).d > 0.3) line.push(fb);
  const ia = polyDist(fa, line), ib = polyDist(fb, line);
  return [ia.pt, ...line.slice(ia.i + 1, ib.i + 1), ib.pt];
}
const pc = centroid(park.p);
const pg = graphOf(parkPathWays.filter((w) => wpts(w).some((p) => inPoly(p, park.p))), (id) => proj(nodes.get(id)));
// In by the north-west corner on W Baltimore St, out on the W Redwood St side.
const pbb = park.p.reduce((a, p) => [Math.min(a[0], p[0]), Math.max(a[1], p[0]), Math.min(a[2], p[1]), Math.max(a[3], p[1])], [1e9, -1e9, 1e9, -1e9]);
const parkIn = nearestNode(pg, [pbb[0] + 7, pbb[2]]);
let parkOut = null, pod = 1e9;
for (const id of pg.keys()) { const d = dist(proj(nodes.get(id)), [pc[0] + 5, pbb[3]]); if (d < pod) { pod = d; parkOut = id; } }
let parkWalk = shortest(pg, parkIn, parkOut);
if (!parkWalk) { console.log('  park paths do not join up; crossing the park in a straight line'); parkWalk = [proj(nodes.get(parkIn)), pc, proj(nodes.get(parkOut))]; }
parkWalk = dp(parkWalk, 1.6);

const eutawJ = junctions.find((j) => j.names.includes('West Redwood Street') && j.names.includes('South Eutaw Street'));
const greeneJ = junctions.find((j) => j.names.includes('West Baltimore Street') && (j.names.includes('South Greene Street') || j.names.includes('North Greene Street')));
const tc = centroid(tower.p);
const towerW = Math.sqrt(Math.abs(areaOf(tower.p)));
const route = [];
const push = (p, name) => { const last = route[route.length - 1]; if (last && dist(last.p, p) < 2.5) { last.name = name; return; } route.push({ p, name }); };
push(ORIGIN, 'School of Dentistry door, W Baltimore St kerb');
const bIn = proj(nodes.get(parkIn));
const balt = dp(alongStreet('West Baltimore Street', ORIGIN, bIn), 1.5);
balt.forEach((p, i) => push(p, i === balt.length - 1 ? 'W Baltimore St at S Greene St, park corner' : 'W Baltimore St'));
parkWalk.forEach((p, i) => push(p, i === 0 ? 'University Square Park, north-west gate' : i === parkWalk.length - 1 ? 'University Square Park, W Redwood St side' : 'University Square Park'));
const red = dp(alongStreet('West Redwood Street', parkWalk[parkWalk.length - 1], eutawJ.p), 1.5);
red.forEach((p, i) => push(p, i === red.length - 1 ? 'W Redwood St at S Eutaw St' : (i > 0 && junctions.some((j) => dist(j.p, p) < 2 && j.names.some((n) => /Paca/.test(n)))) ? 'W Redwood St at S Paca St' : 'W Redwood St'));
const eEnd = [tc[0] - 30, tc[1]];
const eutaw = alongStreet('South Eutaw Street', eutawJ.p, eEnd);
const eut = dp(eutaw, 1.2); eut.sort((a, b) => a[1] - b[1]);
eut.forEach((p, i) => push(p, i === eut.length - 1 ? 'S Eutaw St at the tower' : 'S Eutaw St'));
push([tc[0] - towerW / 2 - 1.2, tc[1]], 'Bromo Seltzer Tower, foot');

// ---------------------------------------------------------------- props
const routeLine = route.map((r) => r.p);
const routeDist = (p) => polyDist(p, routeLine).d;
const lamps = [], cars = [], trees = [], signals = [];
let flip = 0;
for (const rw of roadWays) {
  if (rw.cls === 'alley' || rw.cls.endsWith('_link')) continue;
  const hw = rw.w / 2;
  for (const s of sampleLine(rw.pts, 30, 15)) {
    if (nearJunction(s.p, 2)) continue;
    const n = [-s.dir[1], s.dir[0]]; flip ^= 1;
    for (const sg of flip ? [1, -1] : [-1, 1]) {
      const p = [s.p[0] + n[0] * sg * (hw + 0.8), s.p[1] + n[1] * sg * (hw + 0.8)];
      if (sdf(p) < 0.3 || inAnyBuilding(p, 0.4)) continue;
      lamps.push([p[0], p[1], Math.atan2(-n[1] * sg, -n[0] * sg)]); break;
    }
  }
}
for (const rw of roadWays) {
  const hw = rw.w / 2, parkable = ['secondary', 'tertiary', 'residential', 'unclassified'].includes(rw.cls) || (rw.cls === 'primary' && rw.lanes <= 3);
  if (parkable && hw >= 3.6) {
    for (const s of sampleLine(rw.pts, 6.2, 4)) {
      const rd = routeDist(s.p); if (rd > 300 || nearJunction(s.p, 7)) continue;
      const n = [-s.dir[1], s.dir[0]];
      for (const sg of hw >= 5.5 ? [1, -1] : [1]) {
        if (rnd() > (rd < 160 ? 0.45 : 0.22)) continue;
        const p = [s.p[0] + n[0] * sg * (hw - 1.2), s.p[1] + n[1] * sg * (hw - 1.2)];
        if (sdf(p) > -0.9 || crossings.some((c) => segDist(p, c[0], c[1]).d < 4)) continue;
        cars.push([p[0], p[1], Math.atan2(s.dir[1], s.dir[0]) + (rw.oneway || sg > 0 ? 0 : Math.PI), Math.floor(rnd() * 6)]);
      }
    }
  }
  if (['primary', 'secondary'].includes(rw.cls) && hw >= 5.5) {
    for (const s of sampleLine(rw.pts, 38, 20 * rnd())) {
      if (routeDist(s.p) > 330 || nearJunction(s.p, 4) || rnd() > 0.4) continue;
      const n = [-s.dir[1], s.dir[0]], off = (rnd() * 2 - 1) * (hw - 3.6);
      cars.push([s.p[0] + n[0] * off, s.p[1] + n[1] * off, Math.atan2(s.dir[1], s.dir[0]), Math.floor(rnd() * 6)]);
    }
  }
}
for (const j of junctions) {
  if (!j.major || j.dirs.length < 2) continue;
  const [d1, d2] = j.dirs;
  for (const [s1, s2] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
    const v = [d1[0] * s1 + d2[0] * s2, d1[1] * s1 + d2[1] * s2], L = len(v); if (L < 0.3) continue;
    for (let t = 3; t < 30; t += 0.25) {
      const p = [j.p[0] + v[0] / L * t, j.p[1] + v[1] / L * t];
      if (sdf(p) > 0.9) { if (!inAnyBuilding(p, 0.3)) signals.push([p[0], p[1], Math.atan2(-v[1], -v[0])]); break; }
    }
  }
}
const treeOk = (p, gap) => sdf(p) > 0.8 && !inAnyBuilding(p, 1.2) && !trees.some((t) => dist(t, p) < gap) && !lamps.some((l) => dist(l, p) < 2.5);
for (const n of nodes.values()) {
  if (!n.tags || n.tags.natural !== 'tree') continue; const p = proj(n);
  if (p[0] < B.minX + 2 || p[0] > B.maxX - 2 || p[1] < B.minZ + 2 || p[1] > B.maxZ - 2) continue;
  if (treeOk(p, 3)) trees.push([p[0], p[1], 8 + rnd() * 5]);
}
const osmTrees = trees.length;
for (const a of parks) {
  let want = Math.min(42, Math.round(a.area / 150)), tries = 0;
  const bb = a.p.reduce((m, p) => [Math.min(m[0], p[0]), Math.max(m[1], p[0]), Math.min(m[2], p[1]), Math.max(m[3], p[1])], [1e9, -1e9, 1e9, -1e9]);
  const ring = a.p.concat([a.p[0]]);
  while (want > 0 && tries++ < 900) {
    const p = [bb[0] + rnd() * (bb[1] - bb[0]), bb[2] + rnd() * (bb[3] - bb[2])];
    if (!inPoly(p, a.p) || polyDist(p, ring).d < 2.5) continue;
    if (paths.some((pa) => polyDist(p, pa.p).d < pa.w / 2 + 2.2)) continue;
    if (!treeOk(p, 6.5)) continue;
    trees.push([p[0], p[1], 8 + rnd() * 6]); want--;
  }
}
for (const rw of roadWays) { // a thin run of street trees near the walk
  if (!['secondary', 'tertiary', 'residential', 'unclassified'].includes(rw.cls)) continue;
  const hw = rw.w / 2;
  for (const s of sampleLine(rw.pts, 15, 9)) {
    if (routeDist(s.p) > 300 || nearJunction(s.p, 5)) continue;
    const n = [-s.dir[1], s.dir[0]];
    for (const sg of [1, -1]) {
      if (rnd() > 0.34) continue;
      const p = [s.p[0] + n[0] * sg * (hw + 1.4), s.p[1] + n[1] * sg * (hw + 1.4)];
      if (treeOk(p, 5)) trees.push([p[0], p[1], 7 + rnd() * 3.5]);
    }
  }
}

// ---------------------------------------------------------------- join street ways into named lines
const streets = [];
{
  const groups = new Map();
  for (const rw of roadWays) { const k = rw.name + '|' + rw.cls; (groups.get(k) || groups.set(k, []).get(k)).push(rw); }
  for (const list of groups.values()) {
    const left = list.map((rw) => ({ nodes: rw.nodes.slice(), w: rw.w * rw.L, L: rw.L, rw }));
    while (left.length) {
      let cur = left.pop(), grew = true;
      while (grew) {
        grew = false;
        for (let i = 0; i < left.length; i++) {
          const s = left[i]; let nn = null;
          if (Math.abs(s.rw.w - cur.rw.w) > 2.5) continue;
          if (s.nodes[0] === cur.nodes[cur.nodes.length - 1]) nn = cur.nodes.concat(s.nodes.slice(1));
          else if (s.nodes[s.nodes.length - 1] === cur.nodes[0]) nn = s.nodes.concat(cur.nodes.slice(1));
          else if (s.nodes[s.nodes.length - 1] === cur.nodes[cur.nodes.length - 1]) nn = cur.nodes.concat(s.nodes.slice(0, -1).reverse());
          else if (s.nodes[0] === cur.nodes[0]) nn = s.nodes.slice(1).reverse().concat(cur.nodes);
          if (!nn) continue;
          cur = { nodes: nn, w: cur.w + s.w, L: cur.L + s.L, rw: cur.rw }; left.splice(i, 1); grew = true; break;
        }
      }
      const line = cur.nodes.map((id) => nodes.get(id)).filter(Boolean).map(proj);
      for (const piece of clipLine(line, B)) {
        const p = dp(piece, 0.15); if (lineLen(p) < 4) continue;
        streets.push({ name: cur.rw.name, k: cur.rw.cls, w: +(cur.w / cur.L).toFixed(1), o: cur.rw.oneway ? 1 : 0, p });
      }
    }
  }
}

// ---------------------------------------------------------------- hero parts, in the survey frame
const splitX = -43.1, pavX = -72.6;
const sz = southEdgeZ;
const schoolParts = {
  low: [[schoolBB[0] + 0.3, sz(schoolBB[0] + 0.3)], [-86.6, -27.4], [-72.7, -28.0], [pavX, sz(pavX)]],
  pavilion: [[pavX, sz(pavX)], [-72.7, -28.0], [-73.1, -36.2], [-43.8, -37.5], [splitX, sz(splitX)]],
  slab: [[splitX, sz(splitX)], [-43.8, -37.5], [-44.2, -45.4], [-43.2, -45.4], [-43.4, -51.1], [-40.7, -51.2], [-40.9, -53.9], [-36.5, -54.1], [-39.1, -112.0], [-33.5, -112.3], [-33.8, -118.7], [-11.2, -120.1], [-6.6, -29.3], [-14.2, -28.9], [-13.9, -23.0], [-32.0, -22.1]],
  penthouse: [[-34, -104], [-13, -105], [-11.5, -62], [-32.5, -61]],
  penthouse2: [[-31, -50], [-13.5, -50.8], [-12.6, -33], [-30.2, -32.2]],
};
school.h = 48; school.e = 1;
if (station) { station.h = 11; station.e = 1; }

// ---------------------------------------------------------------- shift to the final frame and write
const r2 = (v) => Math.round(v * 100) / 100;
const S = (p) => [r2(p[0] - ORIGIN[0]), r2(p[1] - ORIGIN[1])];
const flat = (ring) => { const o = []; for (const p of ring) { const q = S(p); o.push(q[0], q[1]); } return o; };
const edgeAngle = (ring) => { let best = 0, bl = 0; for (let i = 0; i < ring.length; i++) { const a = ring[i], b = ring[(i + 1) % ring.length], l = dist(a, b); if (l > bl) { bl = l; best = Math.atan2(b[1] - a[1], b[0] - a[0]); } } let a = best % (Math.PI / 2); if (a > Math.PI / 4) a -= Math.PI / 2; if (a < -Math.PI / 4) a += Math.PI / 2; return a; };

const parkBB = park.p.reduce((a, p) => [Math.min(a[0], p[0]), Math.max(a[1], p[0]), Math.min(a[2], p[1]), Math.max(a[3], p[1])], [1e9, -1e9, 1e9, -1e9]);
const out = {
  credit: 'Map data © OpenStreetMap contributors (ODbL)',
  source, fetched: new Date().toISOString().slice(0, 10), approximate: false,
  note: 'Local metres. +x east, +z south, y up. Origin: W Baltimore St kerb in front of the School of Dentistry entrance. Flat arrays are x,z pairs.',
  origin: { lat: +(LAT0 - ORIGIN[1] / KZ).toFixed(6), lon: +(LON0 + ORIGIN[0] / KX).toFixed(6) },
  bbox: BBOX,
  bounds: { minX: r2(B.minX - ORIGIN[0]), maxX: r2(B.maxX - ORIGIN[0]), minZ: r2(B.minZ - ORIGIN[1]), maxZ: r2(B.maxZ - ORIGIN[1]) },
  route: route.map((r) => { const q = S(r.p); return { x: q[0], z: q[1], name: r.name }; }),
  landmarks: {
    school: { id: school.id, x: S(centroid(school.p))[0], z: S(centroid(school.p))[1], height: school.h, door: S(doorS) },
    park: { x: S(pc)[0], z: S(pc)[1], radius: r2(Math.min(parkBB[1] - parkBB[0], parkBB[3] - parkBB[2]) / 2), halfX: r2((parkBB[1] - parkBB[0]) / 2), halfZ: r2((parkBB[3] - parkBB[2]) / 2), name: park.name },
    tower: { id: tower.id, x: S(tc)[0], z: S(tc)[1], height: 88, width: r2(towerW) },
  },
  hero: {
    tower: { x: S(tc)[0], z: S(tc)[1], rot: r2(edgeAngle(tower.p) * 1000) / 1000, width: r2(towerW) },
    school: { parts: Object.fromEntries(Object.entries(schoolParts).map(([k, v]) => [k, flat(v)])), door: S(doorS) },
  },
  buildings: buildings.map((b) => { const o = { id: b.id, h: b.h, p: flat(b.p) }; if (b.name) o.n = b.name; if (b.holes && b.holes.length) o.holes = b.holes.map(flat); if (b.k) o.k = b.k; if (b.hero) o.hero = b.hero; if (b.e) o.e = 1; if (b.y0) o.y0 = b.y0; return o; }),
  streets: streets.map((s) => ({ name: s.name, k: s.k, w: s.w, o: s.o, p: flat(s.p) })),
  blocks: blocks.map((b) => (b.h.length ? { o: flat(b.o), h: b.h.map(flat) } : { o: flat(b.o) })),
  areas: areas.map((a) => ({ k: a.k, n: a.name, p: flat(a.p) })),
  paths: paths.map((p) => ({ w: p.w, p: flat(p.p), ...(p.ped ? { ped: 1 } : {}) })),
  crossings: crossings.map((c) => [...S(c[0]), ...S(c[1])]),
  junctions: junctions.map((j) => [...S(j.p), r2(j.r)]),
  lamps: lamps.map((l) => [...S(l), r2(l[2])]),
  signals: signals.map((l) => [...S(l), r2(l[2])]),
  cars: cars.map((c) => [...S(c), r2(c[2]), c[3]]),
  trees: trees.map((t) => [...S(t), Math.round(t[2] * 10) / 10]),
};
fs.writeFileSync(OUT, JSON.stringify(out));

// ---------------------------------------------------------------- report
const kb = (fs.statSync(OUT).size / 1024).toFixed(0);
console.log(`wrote ${OUT} (${kb} KB)`);
console.log(`buildings ${buildings.length} (height or levels tagged ${hTagged}, estimated ${hEst}); street lines ${streets.length} from ${roadWays.length} ways; blocks ${blocks.length}; areas ${areas.length}; paths ${paths.length}; crossings ${crossings.length}; junctions ${junctions.length}`);
console.log(`lamps ${lamps.length}, signals ${signals.length}, cars ${cars.length}, trees ${trees.length} (${osmTrees} mapped)`);
console.log(`origin ${out.origin.lat}, ${out.origin.lon}; survey ${ORIGIN.map(r2)}`);
let total = 0; out.route.forEach((r, i) => { if (i) total += Math.hypot(r.x - out.route[i - 1].x, r.z - out.route[i - 1].z); console.log(`  ${String(i).padStart(2)}  ${String(r.x).padStart(8)} ${String(r.z).padStart(8)}  ${r.name}`); });
console.log(`route ${out.route.length} points, ${total.toFixed(0)} m`);
console.log('landmarks', JSON.stringify(out.landmarks));
for (const nm of ['West Baltimore Street', 'West Redwood Street', 'South Eutaw Street', 'West Lombard Street', 'South Paca Street', 'South Greene Street']) {
  const near = roadWays.filter((r) => r.name === nm && r.cls !== 'alley' && r.pts.some((p) => routeDist(p) < 60));
  console.log(`  ${nm}: ` + near.map((r) => `kerb ${r.w.toFixed(1)} / faces ${r.f2f ? r.f2f.toFixed(1) : '?'} (${r.L.toFixed(0)} m, x ${(r.pts[0][0] - ORIGIN[0]).toFixed(0)}..${(r.pts[r.pts.length - 1][0] - ORIGIN[0]).toFixed(0)}, z ${(r.pts[0][1] - ORIGIN[1]).toFixed(0)}..${(r.pts[r.pts.length - 1][1] - ORIGIN[1]).toFixed(0)})`).join('; '));
}
for (const rad of [60, 80, 100, 120, 150]) console.log(`  buildings within ${rad} m of the walk: ${buildings.filter((b) => routeDist(b.c) < rad || polyDist(routeLine[0], b.p.concat([b.p[0]])).d < 0).length}`);
const inRoad = buildings.filter((b) => b.deep > 1);
console.log(`buildings reaching more than 1 m into a carved road: ${inRoad.length}` + inRoad.filter((b) => routeDist(b.c) < 250).map((b) => `\n  ${b.id} ${b.name} at ${S(b.c)}: ${b.deep.toFixed(1)} m in, ${(b.onRoad * 100).toFixed(0)}% of outline, ${routeDist(b.c).toFixed(0)} m from the walk`).join(''));
console.log('open ground within 260 m of the tower:');
for (const a of areas) { const c = centroid(a.p); const d = dist(c, tc); if (d < 260 && a.k !== 'park') { const bb = a.p.reduce((m, p) => [Math.min(m[0], p[0]), Math.max(m[1], p[0]), Math.min(m[2], p[1]), Math.max(m[3], p[1])], [1e9, -1e9, 1e9, -1e9]); console.log(`  ${a.k} ${a.name || ''} centre ${S(c)} about ${(bb[1] - bb[0]).toFixed(0)} x ${(bb[3] - bb[2]).toFixed(0)} m, ${a.area.toFixed(0)} m2, ${d.toFixed(0)} m from the tower`); } }
