import * as THREE from 'three';
// Downtown Baltimore as the place the dominoes stand in, true to scale.
// The row starts at the kerb in front of the dental school door, runs east along West Baltimore Street, cuts through
// University Square Park, follows West Redwood Street to South Eutaw Street, and turns south. There it grows fast:
// past the fire station, to a giant that stands across West Lombard Street beside the Bromo Seltzer Tower.
// The map and the model come from city.js (map data © OpenStreetMap contributors).
import { SHAPE, runIn } from './dominoes.js';
import { buildCity } from './city.js';

const UNIT = 1.5; // metres to one row unit: the first named domino is 1.5 m tall, about a person
const m = (v) => v / UNIT;

// The middle line of the row, in the city's metres (+x east, +z south, the school door's kerb at 0, 0).
const ROUTE = [
  { x: 0, z: 1.05 },                // off the kerb at the school door (far enough that the slab, 0.8 m to each side, stands clear of the pavement: its raised edge showed as a gray corner on the slide)
  { x: 150, z: 1.0, r: 40 },        // drifting out to the middle of West Baltimore Street
  { x: 203, z: -1.2, r: 14 },       // South Greene Street: into the park
  { x: 258, z: 69.7, r: 14 },       // out of the park onto West Redwood Street
  { x: 430.2, z: 58.3, r: 13 },     // South Eutaw Street: turn south
  { x: 436.2, z: 199.3 },           // West Lombard Street, by the tower: the giant's front face
];
// The last five, in metres tall: the one at the Eutaw corner, then each 1.6 times the one before.
const LAST = [19.1, 30.5, 48.8, 78.1, 125];
// The two biggest stand west of the street's middle line (metres), so they clear the buildings on its east side:
// the fire station and the tower.
const ASIDE = [6.2, 18.2];
// Where the named ones in the middle stand, in metres along the route (used when the slide has nine).
const NAMED_AT = [110, 205, 292, 365];
// Footbridges over the street, by map id, and how high their undersides are (metres). The row runs under the first.
const BRIDGE = { 507830901: 7, 507861386: 7, 124207965: 5, 124212540: 5 };

export default async function baltimore(dom) {
  const { THICK, GAP } = SHAPE, step = THICK + GAP;
  dom.setRoute(ROUTE.map((p) => ({ x: m(p.x), z: m(p.z), r: p.r && m(p.r) })));
  const R = dom.route;

  // Sizes and places for the named part of the row: [{ h, gap, name }], in row units.
  const lay = (N, x0) => {
    if (N < 6) return null;
    const last = LAST.map(m), n5 = last.length;
    const back = [R.len - THICK * last[n5 - 1]]; for (let i = n5 - 2; i >= 0; i--) back.unshift(back[0] - step * last[i]); // where the backs of the last five stand
    // Before them, a long run that grows a little with every domino, from one unit at the door to the one at the corner.
    const D = back[0] - x0, top = last[0], n = Math.max(8, Math.round(Math.log(top) / Math.log(1 + (step * (top - 1)) / D))), q = Math.pow(top, 1 / n);
    let sum = 0; for (let j = 0; j < n; j++) sum += Math.pow(q, j);
    const gap = D / sum - THICK, out = [];
    for (let j = 0; j < n; j++) out.push({ h: Math.pow(q, j), gap });
    for (const h of last) out.push({ h });
    let x = x0; for (const z of out) { z.x = x; x += z.h * (THICK + (z.gap === undefined ? GAP : z.gap)); }
    // Names: the first at the door; the last four on the corner, up the street, by the fire station and at the tower.
    out[0].name = 0; out[n].name = N - 4; out[n + 2].name = N - 3; out[n + 3].name = N - 2; out[n + 4].name = N - 1;
    const mid = N - 5;
    for (let k = 1; k <= mid; k++) { // the rest stand along the way
      const want = mid === NAMED_AT.length ? m(NAMED_AT[k - 1]) : x0 + (D * k) / (mid + 1);
      let best = -1; for (let j = 1; j < n; j++) if (out[j].name === undefined && (best < 0 || Math.abs(out[j].x - want) < Math.abs(out[best].x - want))) best = j;
      out[best].name = k;
    }
    const front = (j) => out[j].x + THICK * out[j].h;
    R.off = [[front(n + 2), 0], [front(n + 3), m(ASIDE[0])], [front(n + 4), m(ASIDE[1])]];
    return out;
  };
  dom.layout = lay;

  // The lane the row takes up, standing and fallen. Trees, lamps and parked cars are left out of it.
  const lane = lay(9, runIn());
  const where = (x, z) => { // how far along the route a point is, and how far to its side
    let best = 1e9, s = 0, side = 0; const L = R.line;
    for (let i = 0; i + 1 < L.length; i++) {
      const ax = L[i].x, az = L[i].y, dx = L[i + 1].x - ax, dz = L[i + 1].y - az, len = Math.hypot(dx, dz) || 1e-9;
      let t = ((x - ax) * dx + (z - az) * dz) / (len * len); if (i > 0) t = Math.max(0, t); if (i + 2 < L.length) t = Math.min(1, t);
      const px = ax + dx * t, pz = az + dz * t, d = Math.hypot(x - px, z - pz);
      if (d < best) { best = d; s = R.s[i] + len * t; side = (-(x - px) * dz + (z - pz) * dx) / len; }
    }
    return [s, side];
  };
  const clear = (xm, zm, radius = 0) => {
    const [s, side] = where(m(xm), m(zm)); if (s < -m(30) || s > R.len + m(LAST[4]) * 1.02) return false; // (from well behind the start, where the rider comes from)
    let half = 0.3, tall = 1; for (const z of lane) { if (z.x > s) break; half = (z.h * dom.wide) / 2; tall = z.h; }
    const O = R.off; let o = 0; for (let j = 0; j < O.length; j++) { if (s >= O[j][0]) o = O[j][1]; else { if (j > 0) o = O[j - 1][1] + ((O[j][1] - O[j - 1][1]) * (s - O[j - 1][0])) / (O[j][0] - O[j - 1][0]); break; } }
    const d = side - o; // (the camera stands on the side that counts up, so the ground between it and the row is kept clear too)
    return d > -(half + m(1.2 + radius)) && d < Math.max(half + m(1.2 + radius), Math.min(4.6 * tall, m(26)));
  };

  dom.wide = 0.4;   // slimmer than on the bare floor, so the big ones fit the streets
  const city = await buildCity({ shadows: true, clear });
  city.group.scale.setScalar(1 / UNIT);
  dom.floor.visible = false; // the city brings its own ground
  dom.city = city; dom.credit = city.credit || 'Map data © OpenStreetMap contributors';
  // A night sky that is not pure black: a little light low down, as over any city, so roofs and far blocks stand out against it.
  const sky = new THREE.Mesh(new THREE.SphereGeometry(m(2450), 32, 16), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    vertexShader: 'varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: 'varying vec3 vP; void main(){ float h = normalize(vP).y; float g = exp(-max(h, 0.0) * 7.0); vec3 top = vec3(0.047, 0.047, 0.055); vec3 low = vec3(0.21, 0.155, 0.12); gl_FragColor = vec4(mix(top, low, g * 0.9), 1.0); }',
  }));
  sky.renderOrder = -10; sky.frustumCulled = false; sky.position.set(m(200), 0, m(100));
  const whole = new THREE.Group(); whole.add(city.group, sky); dom.scenery = whole; dom.world.add(whole);
  dom.fast = 12;    // long runs of small ones may go faster
  dom.haze = 0.16;  // thin air: the street is seen to its far end, with the skyline beyond
  dom.deep = m(3200); // and nothing in the city is ever beyond the camera's reach
  dom.veer = 0.012; // the rider keeps to the street beside the row
  dom.setTown(city.buildings.filter((b) => b.mesh).map((b) => ({ mesh: b.mesh, name: b.name || b.id, h: m(b.height), y0: m(BRIDGE[b.id] || 0), pts: b.footprint.flatMap((p) => [m(p[0]), m(p[1])]), keep: !!(b.mesh.userData && b.mesh.userData.hero) })));
  // The fall is watched from the roof of the hotel the giant comes down on (36 m up), square in front of it and
  // 62 m from its foot, standing a little above the roof so the roof can be seen breaking up as the giant's face comes.
  dom.end = { r: 62 / LAST[4], az: 0, y: m(36 + 3.5), swing: 2.3, aim: 0.5 };
}
