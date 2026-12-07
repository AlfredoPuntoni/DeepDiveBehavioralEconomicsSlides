// Lumps of a building that is being knocked down: thrown, tumbling, landing on whatever is under them and lying there.
// Sizes and speeds are in the caller's own units. `ground(x, z)` says how high the floor is at a spot (a roof, or the street).
import * as THREE from 'three';

const rnd = (a, b) => (b === undefined ? Math.random() * a : a + Math.random() * (b - a));

// A box with its corners knocked about, so no two faces line up like a brick's.
function lump(seed) {
  const g = new THREE.BoxGeometry(1, 1, 1, 2, 1, 2).toNonIndexed(), p = g.attributes.position;
  let s = seed; const r = () => { s = (s * 16807) % 2147483647; return s / 2147483647 - 0.5; };
  const moved = new Map();
  for (let i = 0; i < p.count; i++) {
    const k = p.getX(i).toFixed(2) + ',' + p.getY(i).toFixed(2) + ',' + p.getZ(i).toFixed(2);
    if (!moved.has(k)) moved.set(k, [r() * 0.3, r() * 0.3, r() * 0.3]);
    const m = moved.get(k); p.setXYZ(i, p.getX(i) + m[0], p.getY(i) + m[1], p.getZ(i) + m[2]);
  }
  g.computeVertexNormals();
  return g;
}

export class Rubble {
  constructor(max = 600) {
    this.max = max; this.items = []; this.cursor = 0; this.live = 0;
    this.mat = new THREE.MeshStandardMaterial({ roughness: 0.92, metalness: 0, flatShading: true });
    this.mesh = new THREE.Group(); this.mesh.visible = false; this.parts = [];
    const per = Math.ceil(max / 3);
    for (let v = 0; v < 3; v++) {
      const m = new THREE.InstancedMesh(lump(31 + v * 211), this.mat, per);
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); m.frustumCulled = false; m.castShadow = true; m.receiveShadow = true;
      this.mesh.add(m); this.parts.push(m);
    }
    this.m = new THREE.Matrix4(); this.dq = new THREE.Quaternion(); this.col = new THREE.Color(); this.zero = new THREE.Matrix4().makeScale(0, 0, 0); this.sv = new THREE.Vector3();
    for (let i = 0; i < max; i++) {
      this.items.push({ life: 0, p: new THREE.Vector3(), v: new THREE.Vector3(), q: new THREE.Quaternion(), axis: new THREE.Vector3(1, 0, 0), rate: 0, sc: new THREE.Vector3(1, 1, 1), g: 1, down: false });
      this.parts[i % 3].setMatrixAt(Math.floor(i / 3), this.zero); this.parts[i % 3].setColorAt(Math.floor(i / 3), this.col.set(0x555555));
    }
  }
  // p, v: [x, y, z]. size: [long, thick, wide]. color: a THREE.Color or [r, g, b].
  emit(p, v, { size = [1, 0.4, 0.8], life = 4, color = [0.4, 0.4, 0.4], grav = 6, spin = 3 } = {}) {
    const i = this.cursor, c = this.items[i]; this.cursor = (i + 1) % this.max;
    c.p.fromArray(p); c.v.fromArray(v); c.axis.set(rnd(-1, 1), rnd(-1, 1), rnd(-1, 1)).normalize(); c.rate = rnd(0.3, 1) * spin;
    c.q.setFromAxisAngle(c.axis, rnd(6.3)); c.sc.fromArray(size); c.life = life; c.g = grav; c.down = false;
    const part = this.parts[i % 3]; if (color.isColor) this.col.copy(color); else this.col.setRGB(color[0], color[1], color[2]);
    part.setColorAt(Math.floor(i / 3), this.col); part.instanceColor.needsUpdate = true;
    this.mesh.visible = true;
  }
  // Everything in the air or lying about goes, quickly (used when the fall is undone).
  fade(t = 0.25) { for (const c of this.items) if (c.life > t) c.life = t; }
  clear() { this.items.forEach((c, i) => { c.life = 0; this.parts[i % 3].setMatrixAt(Math.floor(i / 3), this.zero); }); for (const m of this.parts) m.instanceMatrix.needsUpdate = true; this.mesh.visible = false; this.live = 0; }
  update(dt, ground) {
    if (!this.mesh.visible) return;
    let alive = 0;
    for (let i = 0; i < this.max; i++) {
      const c = this.items[i]; if (c.life <= 0) continue;
      c.life -= dt;
      const part = this.parts[i % 3], n = Math.floor(i / 3);
      if (c.life <= 0) { part.setMatrixAt(n, this.zero); continue; }
      alive++;
      if (!c.down) {
        c.v.y -= c.g * dt; c.p.addScaledVector(c.v, dt);
        c.q.premultiply(this.dq.setFromAxisAngle(c.axis, c.rate * dt));
        const half = 0.5 * Math.min(c.sc.x, c.sc.y, c.sc.z), floor = c.v.y < 0 && ground ? ground(c.p.x, c.p.z, c.p.y) : -1e9;
        if (c.p.y - half < floor) { // it lands: a short skip or two, then it lies where it stops
          c.p.y = floor + half;
          if (c.v.y < -1.2 * Math.sqrt(c.g * half)) { c.v.y *= -rnd(0.15, 0.3); c.v.x *= 0.55; c.v.z *= 0.55; c.rate *= 0.5; }
          else { c.down = true; c.v.set(0, 0, 0); }
        }
      }
      const k = Math.min(1, c.life / 0.35); // it shrinks away at the end
      this.m.compose(c.p, c.q, this.sv.copy(c.sc).multiplyScalar(k)); part.setMatrixAt(n, this.m);
    }
    for (const m of this.parts) m.instanceMatrix.needsUpdate = true;
    this.live = alive; if (!alive) this.mesh.visible = false;
  }
}
