// The 3D studio: set, characters, crowd, lights, cameras, steam.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

const CYAN = new THREE.Color('#2ee6ff'), AMBER = new THREE.Color('#ffb52e'), MAGENTA = new THREE.Color('#ff3f8e');
const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const fall = (t) => 1 - Math.pow(1 - Math.pow(t, 1.5), 3); // lets go, drops away fast, then settles
const lerp = (a, b, t) => a + (b - a) * t;
const rnd = (a = 1, b) => (b === undefined ? Math.random() * a : a + Math.random() * (b - a));
const b2t = (v) => new THREE.Vector3(v[0], v[2], -v[1]); // Blender (Z up) to three.js (Y up)

export const SHOTS = {
  wide: { p: [0, 3.4, 15.6], t: [0, 2.5, -1], fov: 33 },
  lobby: { p: [-1.2, 3.6, 16.5], t: [0, 2.5, -1], fov: 36 },
  game: { p: [0, 3.0, 13.2], t: [0, 2.15, -1], fov: 33 },
  cyborg: { p: [-1.5, 2.25, 3.6], t: [-2.9, 1.95, -0.3], fov: 26 },
  cyborgLow: { p: [-2.2, 1.5, 3.4], t: [-2.9, 2.05, -0.3], fov: 34 },
  teachers: { p: [1.4, 2.0, 4.6], t: [2.9, 1.7, -0.5], fov: 27 },
  duel: { p: [0, 2.2, 8.2], t: [0, 1.9, -0.5], fov: 40 },
  crowd: { p: [1.5, 2.6, 0.5], t: [7.0, 2.7, -6.0], fov: 42 },
  high: { p: [-8.5, 8.5, 11], t: [0, 1.2, -1.5], fov: 34 },
};

// ---------------------------------------------------------------- particles
export class Puffs {
  constructor(max, { blending = THREE.NormalBlending, soft = 1 } = {}) {
    this.max = max; this.n = 0;
    this.pos = new Float32Array(max * 3); this.vel = new Float32Array(max * 3); this.col = new Float32Array(max * 3);
    this.size = new Float32Array(max); this.alpha = new Float32Array(max);
    this.life = new Float32Array(max); this.span = new Float32Array(max);
    this.s0 = new Float32Array(max); this.s1 = new Float32Array(max); this.a0 = new Float32Array(max);
    this.drag = new Float32Array(max); this.grav = new Float32Array(max);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    g.setAttribute('aColor', new THREE.BufferAttribute(this.col, 3));
    g.setAttribute('aSize', new THREE.BufferAttribute(this.size, 1));
    g.setAttribute('aAlpha', new THREE.BufferAttribute(this.alpha, 1));
    this.mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending,
      uniforms: { uScale: { value: 600 }, uSoft: { value: soft } },
      vertexShader: `attribute float aSize; attribute float aAlpha; attribute vec3 aColor; varying float vA; varying vec3 vC; uniform float uScale;
        void main(){ vA=aAlpha; vC=aColor; vec4 mv=modelViewMatrix*vec4(position,1.0); gl_PointSize=min(900.0, aSize*uScale/max(0.1,-mv.z)); gl_Position=projectionMatrix*mv; }`,
      fragmentShader: `varying float vA; varying vec3 vC; uniform float uSoft;
        void main(){ float d=length(gl_PointCoord-0.5); float a=mix(step(d,0.5), smoothstep(0.5,0.0,d), uSoft); a*=mix(1.0,a,uSoft); if(a*vA<0.003) discard; gl_FragColor=vec4(vC, a*vA); }`,
    });
    this.points = new THREE.Points(g, this.mat);
    this.points.frustumCulled = false;
    this.cursor = 0;
  }
  emit(p, v, { life = 2, s0 = 0.3, s1 = 1.5, a = 0.4, color = [0.8, 0.85, 0.9], drag = 1.2, grav = 0.4 } = {}) {
    const i = this.cursor; this.cursor = (this.cursor + 1) % this.max;
    this.pos.set(p, i * 3); this.vel.set(v, i * 3); this.col.set(color, i * 3);
    this.life[i] = life; this.span[i] = life; this.s0[i] = s0; this.s1[i] = s1; this.a0[i] = a; this.drag[i] = drag; this.grav[i] = grav;
  }
  update(dt) {
    let alive = 0;
    for (let i = 0; i < this.max; i++) {
      if (this.life[i] <= 0) { this.alpha[i] = 0; continue; }
      alive++;
      this.life[i] -= dt;
      const k = Math.exp(-this.drag[i] * dt), j = i * 3;
      this.vel[j] *= k; this.vel[j + 1] = this.vel[j + 1] * k + this.grav[i] * dt; this.vel[j + 2] *= k;
      this.pos[j] += this.vel[j] * dt; this.pos[j + 1] += this.vel[j + 1] * dt; this.pos[j + 2] += this.vel[j + 2] * dt;
      const t = 1 - Math.max(0, this.life[i]) / this.span[i];
      this.size[i] = lerp(this.s0[i], this.s1[i], Math.sqrt(t));
      this.alpha[i] = this.a0[i] * Math.min(1, t * 8) * (1 - t) * (1 - t);
    }
    const g = this.points.geometry;
    g.attributes.position.needsUpdate = g.attributes.aSize.needsUpdate = g.attributes.aAlpha.needsUpdate = g.attributes.aColor.needsUpdate = true;
    this.points.visible = alive > 0;
  }
}

// ---------------------------------------------------------------- smoke
// One picture holds sixteen different puffs. Each is a ragged, billowing cloud made from noise, and each
// point of it also records which way the cloud's surface faces there, so light can fall across it.
let smokeTex = null;
function smokeTexture() {
  if (smokeTex) return smokeTex;
  const T = 128, G = 4, N = T * G, data = new Uint8Array(N * N * 4);
  let seed = 20261; const rand = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  const P = new Uint8Array(256); for (let i = 0; i < 256; i++) P[i] = i;
  for (let i = 255; i > 0; i--) { const j = Math.floor(rand() * (i + 1)), t = P[i]; P[i] = P[j]; P[j] = t; }
  const h = (x, y) => P[(P[x & 255] + y) & 255] / 255;
  const vn = (x, y) => { const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi, u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy), a = h(xi, yi), b = h(xi + 1, yi), c = h(xi, yi + 1), d = h(xi + 1, yi + 1); return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v; };
  const fbm = (x, y, o) => { let s = 0, a = 0.5, n = 0; for (let i = 0; i < o; i++) { s += a * vn(x, y); n += a; x = x * 2.03 + 17.1; y = y * 2.03 + 9.7; a *= 0.5; } return s / n; };
  const sm = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  const dens = new Float32Array(T * T), hgt = new Float32Array(T * T);
  for (let g = 0; g < G * G; g++) {
    const ox = 11.3 + g * 13.7, oy = 5.1 + g * 7.3, oval = 0.8 + 0.4 * rand(), lean = rand() * 6.283, cl = Math.cos(lean), sl = Math.sin(lean);
    for (let y = 0; y < T; y++) for (let x = 0; x < T; x++) {
      const px = ((x + 0.5) / T) * 2 - 1, py = ((y + 0.5) / T) * 2 - 1;
      // bend the space first, so the outline rolls and folds instead of sitting on a circle
      const wx = fbm(px * 1.5 + ox, py * 1.5 + oy, 3) - 0.5, wy = fbm(px * 1.5 + ox + 31.4, py * 1.5 + oy + 47.2, 3) - 0.5;
      const qx = px + wx * 1.1, qy = py + wy * 1.1, rx = qx * cl - qy * sl, ry = (qx * sl + qy * cl) * oval;
      const body = Math.pow(1 - sm(0, 0.92, Math.hypot(rx, ry)), 1.25);
      const n = fbm(qx * 2.3 + ox * 2, qy * 2.3 + oy * 2, 5);
      const puffy = 1 - Math.abs(2 * fbm(qx * 3.2 - ox, qy * 3.2 + oy * 3, 4) - 1); // rounded lumps, like the top of a cloud
      // thick in the middle, thinning to nothing at a torn edge: the noise thins it, it does not cut it
      const d = body * (0.38 + 1.25 * n) + body * (puffy - 0.6) * 0.45 + (n - 0.55) * 0.5 * Math.sqrt(body);
      dens[y * T + x] = Math.min(1, Math.max(0, d)) * (1 - sm(0.7, 0.98, Math.hypot(px, py)));
    }
    for (let i = 0; i < T * T; i++) hgt[i] = Math.sqrt(dens[i]);
    const H = (x, y) => hgt[Math.min(T - 1, Math.max(0, y)) * T + Math.min(T - 1, Math.max(0, x))];
    const gx = (g % G) * T, gy = Math.floor(g / G) * T;
    for (let y = 0; y < T; y++) for (let x = 0; x < T; x++) {
      let nx = (H(x - 3, y) - H(x + 3, y)) * 2.6, ny = (H(x, y - 3) - H(x, y + 3)) * 2.6; const l = Math.hypot(nx, ny, 1); nx /= l; ny /= l;
      const o = ((gy + y) * N + gx + x) * 4;
      data[o] = Math.round((nx * 0.5 + 0.5) * 255); data[o + 1] = Math.round((ny * 0.5 + 0.5) * 255); data[o + 2] = Math.round((1 / l) * 255); data[o + 3] = Math.round(dens[y * T + x] * 255);
    }
  }
  const t = new THREE.DataTexture(data, N, N, THREE.RGBAFormat);
  t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.needsUpdate = true;
  return (smokeTex = t);
}

// Smoke, steam and dust. Takes the same calls as Puffs, but each puff is a flat card that faces the camera and
// wears one of the pictures above. It turns slowly, is lit from one side, is carried about by a slow swirl in the
// air, and as it ages its edges are eaten away, so it thins into wisps instead of fading like a lamp.
export class Smoke {
  constructor(max, { k = 1, shade = 0.5, light = [-0.5, 0.72, 0.48], turb = 1, floor = null } = {}) {
    this.max = max; this.time = 0; this.turb = turb; this.cursor = 0;
    this.pos = new Float32Array(max * 3); this.vel = new Float32Array(max * 3); this.col = new Float32Array(max * 3);
    this.life = new Float32Array(max); this.span = new Float32Array(max);
    this.s0 = new Float32Array(max); this.s1 = new Float32Array(max); this.a0 = new Float32Array(max);
    this.drag = new Float32Array(max); this.grav = new Float32Array(max);
    this.rot = new Float32Array(max); this.spin = new Float32Array(max); this.seed = new Float32Array(max); this.now = new Float32Array(max);
    this.order = new Uint16Array(max); this.depth = new Float32Array(max);
    // what the graphics card is given each frame: only the live puffs, the far ones first
    this.gPos = new Float32Array(max * 3); this.gCol = new Float32Array(max * 3); this.gA = new Float32Array(max * 4); this.gSeed = new Float32Array(max);
    const g = this.geo = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]);
    const inst = (name, arr, n) => { const a = new THREE.InstancedBufferAttribute(arr, n); a.setUsage(THREE.DynamicDrawUsage); g.setAttribute(name, a); return a; };
    this.attrs = [inst('iPos', this.gPos, 3), inst('iCol', this.gCol, 3), inst('iA', this.gA, 4), inst('iSeed', this.gSeed, 1)];
    g.instanceCount = 0;
    this.mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false,
      uniforms: { uTex: { value: smokeTexture() }, uK: { value: k }, uScale: { value: 600 }, uLight: { value: new THREE.Vector3(...light).normalize() }, uShade: { value: shade }, uFloor: { value: floor === null ? -1e6 : floor } },
      vertexShader: `attribute vec3 iPos; attribute vec3 iCol; attribute vec4 iA; attribute float iSeed; uniform float uK;
        varying vec2 vUv; varying vec3 vC; varying vec4 vA; varying vec2 vR; varying float vY; varying float vSeed;
        void main(){
          float cs=cos(iA.z), sn=sin(iA.z);
          vec2 off=vec2(position.x*cs-position.y*sn, position.x*sn+position.y*cs)*(iA.x*uK*2.0/projectionMatrix[1][1]);
          vec4 mv=modelViewMatrix*vec4(iPos,1.0); mv.xy+=off;
          vY=iPos.y+viewMatrix[1][0]*off.x+viewMatrix[1][1]*off.y;
          vUv=position.xy+0.5; vC=iCol; vA=iA; vR=vec2(cs,sn); vSeed=iSeed;
          gl_Position=projectionMatrix*mv;
        }`,
      fragmentShader: `uniform sampler2D uTex; uniform vec3 uLight; uniform float uShade; uniform float uFloor;
        varying vec2 vUv; varying vec3 vC; varying vec4 vA; varying vec2 vR; varying float vY; varying float vSeed;
        void main(){
          float tile=floor(vSeed*15.999);
          vec4 t=texture2D(uTex,(vec2(mod(tile,4.0),floor(tile/4.0))+clamp(vUv,0.01,0.99))*0.25);
          float age=vA.w, e=age*age*0.5;                               // the edge eats inward as the puff ages
          float a=smoothstep(e,e+0.62,t.a); a*=mix(a,1.0,0.35)*vA.y;   // soft all the way in: no outline to see
          a*=smoothstep(uFloor,uFloor+0.3*vA.x,vY);                    // and it melts into the floor instead of being cut by it
          if(a<0.004) discard;
          vec2 nt=t.rg*2.0-1.0;
          vec3 n=normalize(vec3(nt.x*vR.x-nt.y*vR.y, nt.x*vR.y+nt.y*vR.x, t.b+0.2));
          float lit=clamp(dot(n,uLight)*0.5+0.5,0.0,1.0); lit=lit*lit*(3.0-2.0*lit);
          float thick=smoothstep(0.2,0.9,t.a);
          gl_FragColor=vec4(vC*mix(uShade,1.08,lit)*mix(1.0,0.88,thick*(1.0-lit)), a);
        }`,
    });
    this.points = new THREE.Mesh(g, this.mat); this.points.frustumCulled = false; this.points.visible = false;
  }
  emit(p, v, { life = 2, s0 = 0.3, s1 = 1.5, a = 0.4, color = [0.8, 0.85, 0.9], drag = 1.2, grav = 0.4, spin = 0.9 } = {}) {
    const i = this.cursor; this.cursor = (this.cursor + 1) % this.max;
    this.pos.set(p, i * 3); this.vel.set(v, i * 3); this.col.set(color, i * 3);
    this.life[i] = life; this.span[i] = life; this.s0[i] = s0; this.s1[i] = s1; this.a0[i] = a; this.drag[i] = drag; this.grav[i] = grav;
    this.rot[i] = Math.random() * 6.283; this.spin[i] = (Math.random() * 2 - 1) * spin; this.seed[i] = Math.random(); this.now[i] = s0;
  }
  update(dt, camera) {
    this.time += dt;
    const T = this.time, tb = this.turb, pos = this.pos, vel = this.vel; let n = 0, cx = 0, cy = 0, cz = 0, fx = 0, fy = 0, fz = -1;
    if (camera) { const e = camera.matrixWorld.elements; cx = e[12]; cy = e[13]; cz = e[14]; fx = -e[8]; fy = -e[9]; fz = -e[10]; }
    for (let i = 0; i < this.max; i++) {
      if (this.life[i] <= 0) continue;
      this.life[i] -= dt;
      const k = Math.exp(-this.drag[i] * dt), j = i * 3, s = this.now[i];
      if (tb) { // a slow swirl in the air, on the scale of the puff itself, bends its path
        const q = 0.9 / Math.max(0.02, s), x = pos[j] * q, y = pos[j + 1] * q, z = pos[j + 2] * q, f = tb * s * dt;
        vel[j] += (Math.sin(y * 1.3 + T * 1.1) + Math.sin(z * 1.7 - T * 0.8)) * f;
        vel[j + 1] += (Math.sin(z * 1.1 + T * 0.9) + Math.sin(x * 1.5 + T * 0.7)) * f * 0.6;
        vel[j + 2] += (Math.sin(x * 1.2 - T) + Math.sin(y * 1.6 + T * 0.6)) * f;
      }
      vel[j] *= k; vel[j + 1] = vel[j + 1] * k + this.grav[i] * dt; vel[j + 2] *= k;
      pos[j] += vel[j] * dt; pos[j + 1] += vel[j + 1] * dt; pos[j + 2] += vel[j + 2] * dt;
      this.rot[i] += this.spin[i] * dt; this.spin[i] *= Math.exp(-0.5 * dt);
      const t = 1 - Math.max(0, this.life[i]) / this.span[i];
      this.now[i] = lerp(this.s0[i], this.s1[i], Math.sqrt(t));
      this.depth[i] = (pos[j] - cx) * fx + (pos[j + 1] - cy) * fy + (pos[j + 2] - cz) * fz;
      this.order[n++] = i;
    }
    if (camera && n > 1) { const d = this.depth; this.order.subarray(0, n).sort((a, b) => d[b] - d[a]); }
    for (let m = 0; m < n; m++) {
      const i = this.order[m], j = i * 3, o = m * 3, q = m * 4, t = 1 - Math.max(0, this.life[i]) / this.span[i];
      this.gPos[o] = pos[j]; this.gPos[o + 1] = pos[j + 1]; this.gPos[o + 2] = pos[j + 2];
      this.gCol[o] = this.col[j]; this.gCol[o + 1] = this.col[j + 1]; this.gCol[o + 2] = this.col[j + 2];
      this.gA[q] = this.now[i]; this.gA[q + 1] = this.a0[i] * Math.min(1, t * 10) * (1 - t); this.gA[q + 2] = this.rot[i]; this.gA[q + 3] = t;
      this.gSeed[m] = this.seed[i];
    }
    for (const a of this.attrs) a.needsUpdate = true;
    this.geo.instanceCount = n; this.points.visible = n > 0;
  }
}

// ---------------------------------------------------------------- a character
class Actor {
  constructor(gltf, { offset = 0, speed = 1 } = {}) {
    this.root = gltf.scene;
    this.mixer = new THREE.AnimationMixer(this.root);
    this.mixer.timeScale = speed;
    this.actions = {};
    for (const clip of gltf.animations) this.actions[clip.name] = this.mixer.clipAction(clip);
    this.idle = 'Idle'; this.current = null; this.offset = offset; this.busy = false;
    this.mixer.addEventListener('finished', (e) => { if (e.action === this.current && this.busy) { this.busy = false; this._to(this.idle, 0.35, true); } });
    this._to('Idle', 0, true);
    this.mixer.update(offset);
  }
  _to(name, fade, loop) {
    const next = this.actions[name]; if (!next) return;
    if (next === this.current && loop) return;
    next.reset();
    next.setLoop(loop ? THREE.LoopRepeat : THREE.LoopOnce, Infinity);
    next.clampWhenFinished = !loop;
    next.play();
    if (this.current && this.current !== next) this.current.crossFadeTo(next, fade, false); else next.fadeIn(fade);
    this.current = next;
  }
  setIdle(name) { this.idle = name; if (!this.busy) this._to(name, 0.5, true); }
  play(name, delay = 0) {
    const go = () => { this.busy = true; this._to(name, 0.2, false); };
    if (delay + this.offset > 0) setTimeout(go, (delay + this.offset) * 1000); else go();
  }
  loop(name) { this.busy = false; this.idle = name; this._to(name, 0.4, true); }
  update(dt) { this.mixer.update(dt); }
}

// ---------------------------------------------------------------- the crowd
class Crowd {
  constructor(parts, seats, scene) {
    this.n = seats.length;
    const n = this.n;
    this.seat = seats.map((s) => { s.updateWorldMatrix(true, false); return s.matrixWorld.clone(); });
    this.side = seats.map((s) => (s.name.includes('_L_') ? 'L' : s.name.includes('_R_') ? 'R' : 'F'));
    const shirts = ['#e4572e', '#f3a712', '#a8c256', '#29bf9f', '#4d9de0', '#7768ae', '#e15554', '#f2f2f2', '#3bb273', '#ff7aa2', '#ffd166', '#8ecae6', '#ef476f', '#c9c9ff'];
    const skins = ['#f1c9a5', '#e0ac86', '#c68c63', '#a56e4a', '#7d4f32', '#5b3a25', '#eabd97'];
    const hairs = ['#1c1410', '#3a2418', '#6b4423', '#a5682a', '#d6b370', '#111111', '#8d2f23', '#9a9a9a'];
    const mk = (geo, count, opts = {}) => {
      const m = new THREE.InstancedMesh(geo, new THREE.MeshStandardMaterial({ roughness: 0.85, ...opts }), count);
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); m.frustumCulled = false; scene.add(m); return m;
    };
    const g = (name) => parts.getObjectByName(name).geometry;
    this.body = mk(g('Crowd_Body'), n); this.legs = mk(g('Crowd_Legs'), n, { color: '#ffffff' }); this.head = mk(g('Crowd_Head'), n);
    this.arms = mk(g('Crowd_Arm'), n * 2);
    this.hairKind = seats.map(() => Math.floor(rnd(3)));
    this.hair = [1, 2, 3].map((k, i) => mk(g('Crowd_Hair' + k), this.hairKind.filter((h) => h === i).length));
    this.hairIndex = []; const cnt = [0, 0, 0];
    this.ph = new Float32Array(n); this.pep = new Float32Array(n); this.up = new Float32Array(n); this.lean = new Float32Array(n); this.rate = new Float32Array(n);
    const c = new THREE.Color();
    for (let i = 0; i < n; i++) {
      this.ph[i] = rnd(Math.PI * 2); this.pep[i] = rnd(0.55, 1.2); this.rate[i] = rnd(0.85, 1.2);
      const dim = this.side[i] === 'F' ? 0.32 : 1; // the floor rows sit in shadow, as silhouettes
      this.body.setColorAt(i, c.set(shirts[Math.floor(rnd(shirts.length))]).multiplyScalar(dim));
      this.legs.setColorAt(i, c.set(['#1c2440', '#2b2b33', '#3a3028', '#22313f'][Math.floor(rnd(4))]).multiplyScalar(dim));
      const skin = c.set(skins[Math.floor(rnd(skins.length))]).multiplyScalar(dim).clone();
      this.head.setColorAt(i, skin); this.arms.setColorAt(i * 2, skin); this.arms.setColorAt(i * 2 + 1, skin);
      const hk = this.hairKind[i]; this.hairIndex[i] = cnt[hk];
      this.hair[hk].setColorAt(cnt[hk]++, c.set(hairs[Math.floor(rnd(hairs.length))]).multiplyScalar(dim));
      this.legs.setMatrixAt(i, this.seat[i]);
    }
    this.legs.instanceMatrix.needsUpdate = true;
    this.energy = 0.12; this.targetEnergy = 0.12; this.groan = 0; this.targetGroan = 0; this.tense = 0;
    this.t = 0; this._timer = null;
    this.m = new THREE.Matrix4(); this.m2 = new THREE.Matrix4(); this.mb = new THREE.Matrix4(); this.q = new THREE.Quaternion(); this.e = new THREE.Euler();
    this.v = new THREE.Vector3(); this.one = new THREE.Vector3(1, 1, 1);
  }
  mood(energy, groan = 0, tense = 0) { this.base = { energy, groan, tense }; this.targetEnergy = energy; this.targetGroan = groan; this.tense = tense; }
  burst(kind, seconds = 3) {
    clearTimeout(this._timer);
    if (kind === 'cheer') { this.targetEnergy = 1; this.targetGroan = 0; }
    if (kind === 'groan') { this.targetEnergy = 0.05; this.targetGroan = 1; }
    this._timer = setTimeout(() => { const b = this.base || { energy: 0.12, groan: 0 }; this.targetEnergy = b.energy; this.targetGroan = b.groan; }, seconds * 1000);
  }
  update(dt) {
    this.t += dt;
    this.energy += (this.targetEnergy - this.energy) * Math.min(1, dt * 3.5);
    this.groan += (this.targetGroan - this.groan) * Math.min(1, dt * 3);
    const { m, m2, mb, q, e, v, one } = this; const t = this.t;
    for (let i = 0; i < this.n; i++) {
      const E = Math.min(1, this.energy * this.pep[i]);
      const w = t * (5.5 + 3 * E) * this.rate[i] + this.ph[i];
      const wantUp = E > 0.45 ? (Math.sin(this.ph[i] * 7.3) > -0.4 ? 1 : 0.35) : E * 0.5;
      this.up[i] += (wantUp - this.up[i]) * Math.min(1, dt * 4);
      const wantLean = this.groan * (0.35 + 0.25 * Math.sin(this.ph[i] * 3.1)) + this.tense * 0.12;
      this.lean[i] += (wantLean - this.lean[i]) * Math.min(1, dt * 4);
      const bounce = E * 0.11 * Math.abs(Math.sin(w * 0.5)) + 0.004 * Math.sin(t * 1.3 + this.ph[i]);
      const sway = 0.05 * Math.sin(t * 0.9 * this.rate[i] + this.ph[i]) * (0.4 + E);
      // body, head, hair share one matrix
      e.set(this.lean[i], 0, sway);
      m2.compose(v.set(0, bounce, 0), q.setFromEuler(e), one);
      mb.multiplyMatrices(this.seat[i], m2);
      this.body.setMatrixAt(i, mb); this.head.setMatrixAt(i, mb);
      this.hair[this.hairKind[i]].setMatrixAt(this.hairIndex[i], mb);
      for (let s = 0; s < 2; s++) { // arms
        const sx = s ? -1 : 1;
        const u = this.up[i];
        const clap = (1 - u) * E * 0.5 * Math.sin(w * 2 + s);
        const despair = this.groan * (Math.sin(this.ph[i] * 5) > 0.3 ? 2.6 : 0.2);
        const raise = lerp(0.12, 2.75 + 0.25 * Math.sin(w + s * 1.7), u) + clap * 0.6 + despair;
        const out = sx * (0.1 + u * (0.35 + 0.3 * Math.sin(w * 0.5 + s * 2)) + (1 - u) * E * 0.2);
        e.set(-raise, 0, out);
        m2.compose(v.set(sx * 0.215, 0.5, 0), q.setFromEuler(e), one);
        m.multiplyMatrices(mb, m2);
        this.arms.setMatrixAt(i * 2 + s, m);
      }
    }
    for (const im of [this.body, this.head, this.arms, ...this.hair]) im.instanceMatrix.needsUpdate = true;
  }
}

// ---------------------------------------------------------------- the show
export class Show {
  constructor(canvas) {
    this.canvas = canvas;
    const r = this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
    r.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 1.05;
    r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFSoftShadowMap;
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x020308);
    this.scene.fog = new THREE.FogExp2(0x04050d, 0.016);
    this.camera = new THREE.PerspectiveCamera(33, 16 / 9, 0.1, 200);
    this.cam = { p: new THREE.Vector3(0, 3.4, 15.6), t: new THREE.Vector3(0, 2.5, -1), fov: 33 };
    this.tween = null; this.shift = { x: 0, y: 0, tx: 0, ty: 0 }; this.shake = 0;
    this.clock = new THREE.Clock(); this.running = false; this.portal = false; this.time = 0;
    this.level = { lights: 0, glow: 0, tLights: 0, tGlow: 0, cy: 1, flash: 0, flashColor: new THREE.Color(1, 1, 1) };
    this.glows = []; this.cyGlows = []; this.beams = []; this.spots = []; this.steamOn = 0; this.steamOut = 0; this.loaded = false;
    this.big = { mode: 'off', data: {}, dirty: true, last: 0 };
  }

  async load(onProgress = () => {}) {
    const loader = new GLTFLoader();
    const names = ['set', 'cyborg', 'teacher_a', 'teacher_b', 'crowd'];
    let done = 0;
    const [set, cy, ta, tb, crowd] = await Promise.all(names.map((n) => loader.loadAsync(`/assets/${n}.glb`).then((g) => { onProgress(++done / names.length); return g; })));
    const scene = this.scene, r = this.renderer;
    const pm = new THREE.PMREMGenerator(r);
    scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environmentIntensity = 0.22;

    // ---- set
    this.set = set.scene; scene.add(this.set);
    this.set.traverse((o) => {
      if (!o.isMesh) return;
      o.receiveShadow = /Stage|Floor|Desk|Podium/.test(o.name);
      o.castShadow = /Desk|Podium|Apple|Books|Buzzer/.test(o.name);
      const m = o.material;
      if (m && m.name === 'Cream' && !m.userData.toned) { m.color.multiplyScalar(0.4); m.userData.toned = true; } // a pale desk top burns out under the key light
      if (m && m.name && m.name.startsWith('Glow_') && !this.glows.includes(m)) {
        m.userData.base = { Glow_Cyan: 1.9, Glow_Amber: 1.8, Glow_White: 1.3, Glow_Magenta: 1.6, Glow_Dim: 0.8 }[m.name] ?? 1.5;
        m.userData.team = m.name === 'Glow_Cyan' ? 'ai' : m.name === 'Glow_Amber' ? 'humans' : null;
        this.glows.push(m);
      }
    });
    scene.updateMatrixWorld(true);
    // screens that the app paints
    this.bigMesh = this.set.getObjectByName('BigScreen');
    this.bigCanvas = Object.assign(document.createElement('canvas'), { width: 1280, height: 720 });
    this.bigTex = new THREE.CanvasTexture(this.bigCanvas); this.bigTex.flipY = false; this.bigTex.colorSpace = THREE.SRGBColorSpace;
    this.bigTex.anisotropy = 8;
    this.bigMat = new THREE.MeshBasicMaterial({ map: this.bigTex, toneMapped: false, color: 0xd8d8d8 });
    this.holeMat = new THREE.MeshBasicMaterial({ color: 0x000000, opacity: 0, transparent: false, blending: THREE.NoBlending, toneMapped: false, fog: false });
    this.bigMesh.material = this.bigMat;
    this.pod = {};
    for (const [key, node, w, h] of [['ai', 'Screen_PodiumAI', 512, 288], ['humans', 'Screen_PodiumHumans', 1024, 270]]) {
      const cv = Object.assign(document.createElement('canvas'), { width: w, height: h });
      const tex = new THREE.CanvasTexture(cv); tex.flipY = false; tex.colorSpace = THREE.SRGBColorSpace;
      const mesh = this.set.getObjectByName(node);
      mesh.material = new THREE.MeshBasicMaterial({ map: tex, toneMapped: false, color: 0xcccccc });
      this.pod[key] = { cv, tex, mesh };
    }

    // ---- characters
    const place = (g, slot, opts) => {
      const a = new Actor(g, opts);
      this.set.getObjectByName(slot).add(a.root);
      a.root.traverse((o) => {
        if (!o.isMesh) return;
        o.castShadow = true; o.frustumCulled = false;
        for (const m of [].concat(o.material)) if ((m.name === 'Blouse' || m.name === 'Badge') && !m.userData.toned) { m.color.multiplyScalar(0.62); m.userData.toned = true; } // white cloth burns out under the key light
      });
      return a;
    };
    this.actors = { cyborg: place(cy, 'Slot_Cyborg'), teacherA: place(ta, 'Slot_TeacherA', { offset: 0 }), teacherB: place(tb, 'Slot_TeacherB', { offset: 0.22, speed: 0.94 }) };
    this.actors.cyborg.root.traverse((o) => { if (o.isMesh) for (const m of [].concat(o.material)) if (m.name === 'Glow_Cyan' && !this.cyGlows.includes(m)) { m.userData.base = 1.5; this.cyGlows.push(m); } });

    // ---- crowd
    this.crowd = new Crowd(crowd.scene, this.set.getObjectByName('Seats').children, scene);

    // ---- lights
    this.hemi = new THREE.HemisphereLight(0x7f8cff, 0x05050a, 0.5); scene.add(this.hemi);
    const spot = (pos, target, color, intensity, angle = 0.42, shadow = false) => {
      const s = new THREE.SpotLight(color, intensity, 40, angle, 0.5, 1.4);
      s.position.set(...pos); s.target.position.set(...target); scene.add(s, s.target);
      if (shadow) { s.castShadow = true; s.shadow.mapSize.set(1024, 1024); s.shadow.bias = -0.0004; s.shadow.camera.near = 2; s.shadow.camera.far = 30; }
      s.userData.base = intensity; this.spots.push(s); return s;
    };
    spot([-4.5, 7.4, 6.5], [-2.9, 1.4, -0.2], 0xcfeaff, 110, 0.36, true);
    spot([4.6, 7.4, 6.5], [2.9, 1.3, -0.3], 0xfff0d6, 68, 0.42, true);
    spot([0, 8.0, 7.5], [0, 0.4, 0.5], 0xffffff, 45, 0.6);
    spot([-6.5, 8.2, -4], [-2.9, 1.5, -0.2], 0x2ee6ff, 80, 0.4);
    spot([6.5, 8.2, -4], [2.9, 1.5, -0.3], 0xffb52e, 55, 0.45);
    spot([-9, 7, 2], [-7.3, 2, -6], 0x9fb4ff, 75, 0.6);
    spot([9, 7, 2], [7.3, 2, -6], 0xffd9a0, 75, 0.6);
    this.teamLight = { ai: new THREE.PointLight(CYAN, 0, 14, 1.6), humans: new THREE.PointLight(AMBER, 0, 14, 1.6) };
    this.teamLight.ai.position.set(-3.2, 1.6, 2.2); this.teamLight.humans.position.set(3.2, 1.6, 2.2);
    scene.add(this.teamLight.ai, this.teamLight.humans);
    this.screenLight = new THREE.SpotLight(0xffffff, 0, 30, 1.1, 0.9, 1.2);
    this.screenLight.position.set(0, 3.75, -5.0); this.screenLight.target.position.set(0, 1.5, 6); scene.add(this.screenLight, this.screenLight.target);

    // light beams from the cans on the front truss
    const lights = this.set.getObjectByName('StageLights');
    const grad = document.createElement('canvas'); grad.width = 4; grad.height = 128;
    const gx = grad.getContext('2d'); const gg = gx.createLinearGradient(0, 0, 0, 128);
    gg.addColorStop(0, 'rgba(255,255,255,0.9)'); gg.addColorStop(0.35, 'rgba(255,255,255,0.28)'); gg.addColorStop(1, 'rgba(255,255,255,0)');
    gx.fillStyle = gg; gx.fillRect(0, 0, 4, 128);
    const gradTex = new THREE.CanvasTexture(grad);
    for (const l of lights ? lights.children : []) {
      const p = l.getWorldPosition(new THREE.Vector3());
      const aim = l.userData.aim ? b2t(l.userData.aim) : new THREE.Vector3(0, 0, 0);
      const len = p.distanceTo(aim) * 0.92;
      const geo = new THREE.ConeGeometry(1.25, len, 20, 1, true); geo.translate(0, -len / 2, 0);
      const col = p.x < -1.5 ? CYAN : p.x > 1.5 ? AMBER : new THREE.Color(1, 1, 1);
      const mat = new THREE.MeshBasicMaterial({ map: gradTex, color: col, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false });
      const cone = new THREE.Mesh(geo, mat);
      cone.position.copy(p);
      cone.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), aim.clone().sub(p).normalize());
      cone.userData = { base: 0.035, aim, home: cone.quaternion.clone(), ph: rnd(6.28) };
      scene.add(cone); this.beams.push(cone);
    }

    // particles
    this.steam = new Smoke(2200, { k: 0.9, shade: 0.66 }); scene.add(this.steam.points);
    this.bits = new Puffs(700, { soft: 0 }); scene.add(this.bits.points);
    this.sparks = new Puffs(300, { blending: THREE.AdditiveBlending }); scene.add(this.sparks.points);

    // post
    this.composer = new EffectComposer(r);
    this.composer.addPass(new RenderPass(scene, this.camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(1280, 720), 0.4, 0.45, 0.92);
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());
    this.resize();
    this.paintPodiums({ humans: 0, ai: 0 }, { humans: 'Team Human', ai: 'M.O.L.A.R.' });
    this.applyLevels(0);
    r.compile(scene, this.camera);
    this.loaded = true;
  }

  resize() {
    const w = this.canvas.clientWidth || window.innerWidth, h = this.canvas.clientHeight || window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
    if (this.composer) { this.composer.setSize(w, h); this.composer.setPixelRatio(this.renderer.getPixelRatio()); }
    if (this.steam) for (const p of [this.steam, this.bits, this.sparks]) p.mat.uniforms.uScale.value = h * this.renderer.getPixelRatio() * 0.9;
    this.W = w; this.H = h;
  }

  // ---- camera
  // The part of the big screen that has the window's own shape. The slide lives there, so a
  // slide that fills the window can become the big screen without a jump, whatever the window's shape.
  subRect() {
    const a = this.W / this.H, A = 7.2 / 4.05;
    return a >= A ? { w: 7.2, h: 7.2 / a } : { w: 4.05 * a, h: 4.05 };
  }
  fitScreen(over = 1) {
    // Sit square in front of the big screen so that the slide's part of it fills the whole view.
    const fov = 30, tan = Math.tan(THREE.MathUtils.degToRad(fov / 2));
    const d = (this.subRect().h / 2 / tan) * over;
    return { p: [0, 3.75, -5.25 + d], t: [0, 3.75, -5.25], fov };
  }
  shot(name, dur = 0, onDone, easing) {
    const s = typeof name === 'string' ? SHOTS[name] : name;
    if (!dur) { this.cam.p.set(...s.p); this.cam.t.set(...s.t); this.cam.fov = s.fov; this.tween = null; if (onDone) onDone(); return; }
    this.tween = { t: 0, dur, from: { p: this.cam.p.clone(), t: this.cam.t.clone(), fov: this.cam.fov }, to: { p: new THREE.Vector3(...s.p), t: new THREE.Vector3(...s.t), fov: s.fov }, onDone, easing };
  }
  setShift(x, y) { this.shift.tx = x; this.shift.ty = y; }

  // ---- big-screen portal: the screen becomes a hole so the web page's slide shows through it
  setPortal(on) { this.portal = on; this.bigMesh.material = on ? this.holeMat : this.bigMat; this.scene.background = on ? new THREE.Color(0x020308) : new THREE.Color(0x020308); }
  screenCorners() {
    // CSS pixel positions of the slide's corners on the big screen: top-left, top-right, bottom-right, bottom-left.
    const g = this.bigMesh.geometry, pos = g.attributes.position, uv = g.attributes.uv, w = {};
    for (let i = 0; i < pos.count; i++) {
      const key = (uv.getX(i) > 0.5 ? 'r' : 'l') + (uv.getY(i) > 0.5 ? 'b' : 't'); // glTF UVs run top-down
      w[key] = new THREE.Vector3().fromBufferAttribute(pos, i).applyMatrix4(this.bigMesh.matrixWorld);
    }
    const c = w.lt.clone().add(w.rb).multiplyScalar(0.5);
    const right = w.rt.clone().sub(w.lt).multiplyScalar(0.5), up = w.lt.clone().sub(w.lb).multiplyScalar(0.5);
    const sub = this.subRect(), kx = sub.w / 7.2, ky = sub.h / 4.05, v = new THREE.Vector3();
    const at = (sx, sy) => { v.copy(c).addScaledVector(right, sx * kx).addScaledVector(up, sy * ky).project(this.camera); return [(v.x * 0.5 + 0.5) * this.W, (-v.y * 0.5 + 0.5) * this.H]; };
    return [at(-1, 1), at(1, 1), at(1, -1), at(-1, -1)];
  }

  // ---- light levels
  lights(mode) {
    const L = this.level;
    if (mode === 'off') { L.tLights = 0; L.tGlow = 0; }
    if (mode === 'dim') { L.tLights = 0.12; L.tGlow = 0.25; }
    if (mode === 'on') { L.tLights = 1; L.tGlow = 1; }
  }
  flash(team, strength = 1) { this.level.flash = strength; this.level.flashColor.copy(team === 'ai' ? CYAN : team === 'humans' ? AMBER : new THREE.Color(1, 1, 1)); this.level.flashTeam = team; }
  applyLevels(dt) {
    const L = this.level;
    L.lights += (L.tLights - L.lights) * Math.min(1, dt * 6 + (dt === 0 ? 1 : 0));
    L.glow += (L.tGlow - L.glow) * Math.min(1, dt * 6 + (dt === 0 ? 1 : 0));
    L.flash = Math.max(0, L.flash - dt * 0.9);
    const t = this.time;
    for (const s of this.spots) s.intensity = s.userData.base * L.lights;
    this.hemi.intensity = 0.06 + 0.5 * L.lights;
    for (const m of this.glows) {
      let k = L.glow * (0.9 + 0.1 * Math.sin(t * 2.2 + (m.userData.team === 'ai' ? 0 : 2)));
      if (L.flash > 0 && m.userData.team) k *= m.userData.team === L.flashTeam ? 1 + 2.2 * L.flash * (0.6 + 0.4 * Math.sin(t * 30)) : 1 - 0.6 * L.flash;
      m.emissiveIntensity = m.userData.base * k;
    }
    for (const m of this.cyGlows) m.emissiveIntensity = m.userData.base * L.cy * (0.85 + 0.15 * Math.sin(t * 5));
    this.teamLight.ai.intensity = (L.flashTeam === 'ai' ? 60 * L.flash : 0) + 6 * L.lights;
    this.teamLight.humans.intensity = (L.flashTeam === 'humans' ? 60 * L.flash : 0) + 6 * L.lights;
    for (const b of this.beams) {
      b.material.opacity = b.userData.base * L.lights * (0.8 + 0.2 * Math.sin(t * 1.7 + b.userData.ph)) * (1 + L.flash);
      if (this.sweep) {
        const a = Math.sin(t * 1.4 + b.userData.ph) * 0.35 * this.sweep;
        b.quaternion.copy(b.userData.home).multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(a, 0, a * 0.6)));
      } else b.quaternion.slerp(b.userData.home, Math.min(1, dt * 3));
    }
    if (this.bloom) this.bloom.strength = 0.16 + 0.2 * L.glow + 0.3 * L.flash;
  }

  // ---- effects
  ventSteam(dt) {
    if (this.steamOn <= 0) return;
    // Steam pours from the slide's four edges. Dark puffs roll in over the white page; once the page
    // has let go (steamOut), pale puffs also blow out past the frame into the dark studio.
    const sub = this.subRect(), hw = sub.w / 2, hh = sub.h / 2, cy = 3.75;
    const n = Math.ceil(420 * dt * this.steamOn);
    for (let i = 0; i < n; i++) {
      const out = Math.random() < this.steamOut;
      const jet = Math.random() < 0.18; // a few fast spurts among the slow billows
      const side = Math.random() * (hw + hh) < hh; // spread evenly round the frame
      const s = Math.random() < 0.5 ? -1 : 1, dir = out ? 1 : -1, off = out ? 0.05 : 0.25;
      const speed = out ? rnd(1.5, 6) : jet ? rnd(2.5, 5.5) : rnd(0.2, 1.5), along = rnd(-0.5, 0.5);
      const p = side ? [s * (hw + off), cy + rnd(-hh, hh), -5.0] : [rnd(-hw, hw), cy + s * (hh + off), -5.0];
      const v = side ? [s * dir * speed, along + 0.3, rnd(0.6, 3.2)] : [along, s * dir * speed, rnd(0.6, 3.2)];
      this.steam.emit(p, v, out
        ? { life: rnd(1.1, 2.4), s0: 0.5, s1: rnd(2.2, 3.9), a: rnd(0.26, 0.44), color: [0.8, 0.84, 0.9], drag: 1.6, grav: 0.7 }
        : { life: rnd(1.4, 2.8), s0: 0.8, s1: rnd(2.8, 4.8), a: jet ? rnd(0.16, 0.28) : rnd(0.26, 0.44), color: [0.6, 0.63, 0.68], drag: 1.5, grav: 0.4 });
    }
  }
  jets(seconds = 1.6) { this.jetTime = seconds; }
  confetti(n = 450) {
    const cols = [[1, 0.71, 0.18], [0.18, 0.9, 1], [1, 0.25, 0.56], [1, 1, 1], [0.22, 0.88, 0.54]];
    for (let i = 0; i < n; i++) this.bits.emit([rnd(-6, 6), rnd(7, 9.5), rnd(-3, 4)], [rnd(-1, 1), rnd(-1.5, 0.5), rnd(-1, 1)],
      { life: rnd(4, 7), s0: 0.09, s1: 0.09, a: 3, color: cols[Math.floor(rnd(cols.length))], drag: 0.6, grav: -1.4 });
  }
  spark(at = [-2.75, 2.0, -0.1], n = 40) {
    for (let i = 0; i < n; i++) this.sparks.emit([at[0] + rnd(-0.15, 0.15), at[1] + rnd(-0.2, 0.25), at[2] + rnd(-0.1, 0.1)], [rnd(-2.5, 2.5), rnd(0.5, 4), rnd(-1.5, 2.5)],
      { life: rnd(0.3, 0.9), s0: 0.07, s1: 0.02, a: 4, color: [1, rnd(0.55, 0.9), 0.25], drag: 1.5, grav: -9 });
  }
  smoke(at = [-2.75, 2.2, -0.2]) {
    for (let i = 0; i < 6; i++) this.steam.emit([at[0] + rnd(-0.1, 0.1), at[1], at[2]], [rnd(-0.2, 0.2), rnd(0.6, 1.2), rnd(-0.1, 0.2)], { life: rnd(1.5, 2.5), s0: 0.15, s1: 0.9, a: 0.3, color: [0.25, 0.26, 0.3], drag: 0.8, grav: 0.3 });
  }

  // ---- painted screens
  paintPodiums(score, teams) {
    for (const key of ['ai', 'humans']) {
      const { cv, tex } = this.pod[key]; const c = cv.getContext('2d'); const w = cv.width, h = cv.height;
      const col = key === 'ai' ? '#2ee6ff' : '#ffb52e';
      c.fillStyle = '#050818'; c.fillRect(0, 0, w, h);
      c.strokeStyle = col; c.lineWidth = 8; c.strokeRect(8, 8, w - 16, h - 16);
      c.fillStyle = col; c.textBaseline = 'middle';
      if (key === 'ai') {
        c.textAlign = 'center'; c.font = '400 54px Bungee, Impact, sans-serif'; c.fillText(teams.ai.toUpperCase(), w / 2, 76, w - 50);
        c.font = '400 150px Bungee, Impact, sans-serif'; c.fillStyle = '#fff'; c.fillText(String(score.ai), w / 2, 196);
      } else {
        c.textAlign = 'left'; c.font = '400 86px Bungee, Impact, sans-serif'; c.fillText(teams.humans.toUpperCase(), 48, h / 2 + 4, w - 300);
        c.textAlign = 'right'; c.font = '400 190px Bungee, Impact, sans-serif'; c.fillStyle = '#fff'; c.fillText(String(score.humans), w - 56, h / 2 + 10);
      }
      tex.needsUpdate = true;
    }
  }
  setBig(mode, data = {}) { this.big.mode = mode; this.big.data = data; this.big.dirty = true; this.big.t0 = this.time; }
  paintBig() {
    const B = this.big; const now = this.time;
    const animated = B.mode === 'boot' || B.mode === 'timer' || B.mode === 'logo';
    if (!B.dirty && !(animated && now - B.last > 0.066)) return;
    B.dirty = false; B.last = now;
    const cv = this.bigCanvas, c = cv.getContext('2d'), W = cv.width, H = cv.height, t = now - (B.t0 || 0), d = B.data;
    c.fillStyle = '#03040d'; c.fillRect(0, 0, W, H);
    c.textAlign = 'center'; c.textBaseline = 'middle';
    const logo = (y, s, glow = 1) => {
      c.font = `400 ${96 * s}px Bungee, Impact, sans-serif`;
      c.shadowColor = 'rgba(255,255,255,0.5)'; c.shadowBlur = 24 * glow; c.fillStyle = '#fff';
      c.fillText('ARE YOU SMARTER', W / 2, y - 62 * s);
      const w1 = c.measureText('THAN AN ').width; c.font = `400 ${150 * s}px Bungee, Impact, sans-serif`; const w2 = c.measureText('AI?').width;
      const x0 = W / 2 - (w1 + w2) / 2;
      c.font = `400 ${96 * s}px Bungee, Impact, sans-serif`; c.textAlign = 'left'; c.fillText('THAN AN ', x0, y + 62 * s);
      c.font = `400 ${150 * s}px Bungee, Impact, sans-serif`; c.fillStyle = '#2ee6ff'; c.shadowColor = '#2ee6ff'; c.shadowBlur = 40 * glow;
      c.fillText('AI?', x0 + w1, y + 52 * s);
      c.textAlign = 'center'; c.shadowBlur = 0;
    };
    const grid = (alpha) => {
      c.strokeStyle = `rgba(46,230,255,${alpha})`; c.lineWidth = 1;
      for (let x = (now * 40) % 64; x < W; x += 64) { c.beginPath(); c.moveTo(x, 0); c.lineTo(x, H); c.stroke(); }
      for (let y = 0; y < H; y += 64) { c.beginPath(); c.moveTo(0, y); c.lineTo(W, y); c.stroke(); }
    };
    if (B.mode === 'boot') {
      const lines = ['> BATTERY ............ 0%', '> EXTERNAL POWER ..... FOUND', '> WAKING M.O.L.A.R. OS 9.4', '> LOADING TOOTH FACTS ...... OK', '> LOADING BAD PUNS ......... OK', '> HUMANS DETECTED: ' + (d.count ?? 'MANY'), '> CHALLENGE ACCEPTED_'];
      c.font = '600 40px Menlo, monospace'; c.textAlign = 'left'; c.fillStyle = '#2ee6ff'; c.shadowColor = '#2ee6ff'; c.shadowBlur = 12;
      const shown = t * 70;
      let used = 0;
      lines.forEach((ln, i) => { const k = Math.max(0, Math.min(ln.length, shown - used)); used += ln.length; if (k > 0) c.fillText(ln.slice(0, k), 90, 130 + i * 72); });
      c.shadowBlur = 0; c.textAlign = 'center';
    } else if (B.mode === 'logo') {
      grid(0.07); logo(H / 2, 1 + 0.015 * Math.sin(now * 2), 1 + 0.4 * Math.sin(now * 3));
    } else if (B.mode === 'title') {
      grid(0.06);
      c.fillStyle = d.color || '#fff'; c.font = '400 70px Bungee, Impact, sans-serif'; c.fillText(d.kicker || '', W / 2, H / 2 - 150, W - 120);
      c.font = `400 ${d.size || 200}px Bungee, Impact, sans-serif`; c.shadowColor = d.color || '#fff'; c.shadowBlur = 30; c.fillText(d.text || '', W / 2, H / 2 + 20, W - 100); c.shadowBlur = 0;
      if (d.sub) { c.fillStyle = '#9aa3d6'; c.font = '600 54px Outfit, sans-serif'; c.fillText(d.sub, W / 2, H / 2 + 200, W - 120); }
    } else if (B.mode === 'timer') {
      grid(0.05);
      const left = Math.max(0, (d.endsAt - d.now()) / 1000), total = d.seconds, frac = Math.max(0, Math.min(1, left / total));
      const hot = left <= 5;
      c.fillStyle = '#9aa3d6'; c.font = '400 54px Bungee, Impact, sans-serif'; c.fillText(d.kicker || '', W / 2, 92, W - 120);
      c.lineWidth = 34; c.strokeStyle = '#151b4d'; c.beginPath(); c.arc(W / 2, H / 2 + 40, 215, 0, Math.PI * 2); c.stroke();
      c.strokeStyle = hot ? '#ff3f8e' : '#2ee6ff'; c.shadowColor = c.strokeStyle; c.shadowBlur = 30; c.lineCap = 'round';
      c.beginPath(); c.arc(W / 2, H / 2 + 40, 215, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * frac); c.stroke(); c.shadowBlur = 0;
      c.fillStyle = hot ? '#ff3f8e' : '#fff'; c.font = `400 ${hot ? 250 + 30 * Math.abs(Math.sin(now * Math.PI)) : 240}px Bungee, Impact, sans-serif`;
      c.fillText(String(Math.ceil(left)), W / 2, H / 2 + 56);
    }
    // scanlines
    c.fillStyle = 'rgba(0,0,0,0.16)'; for (let y = 0; y < H; y += 4) c.fillRect(0, y, W, 1);
    this.bigTex.needsUpdate = true;
  }

  // ---- loop
  start() { if (this.running) return; this.running = true; this.clock.getDelta(); this.renderer.setAnimationLoop(() => this.frame()); }
  stop() { this.running = false; this.renderer.setAnimationLoop(null); }
  frame() {
    const dt = Math.min(0.05, this.clock.getDelta()); this.time += dt;
    if (this.onFrame) this.onFrame(dt);
    if (this.tween) {
      const T = this.tween; T.t += dt; const k = (T.easing === 'fall' ? fall : ease)(Math.min(1, T.t / T.dur));
      this.cam.p.lerpVectors(T.from.p, T.to.p, k); this.cam.t.lerpVectors(T.from.t, T.to.t, k); this.cam.fov = lerp(T.from.fov, T.to.fov, k);
      if (T.t >= T.dur) { this.tween = null; if (T.onDone) T.onDone(); }
    }
    const c = this.camera, t = this.time, drift = this.portal ? 0 : 1;
    c.position.copy(this.cam.p);
    c.position.x += drift * 0.12 * Math.sin(t * 0.23) + this.shake * rnd(-0.04, 0.04);
    c.position.y += drift * 0.06 * Math.sin(t * 0.31 + 1) + this.shake * rnd(-0.04, 0.04);
    c.lookAt(this.cam.t);
    this.shake = Math.max(0, this.shake - dt * 1.2);
    if (c.fov !== this.cam.fov) { c.fov = this.cam.fov; c.updateProjectionMatrix(); }
    const S = this.shift; S.x += (S.tx - S.x) * Math.min(1, dt * 3); S.y += (S.ty - S.y) * Math.min(1, dt * 3);
    if (Math.abs(S.x) > 0.001 || Math.abs(S.y) > 0.001) c.setViewOffset(this.W, this.H, S.x * this.W, S.y * this.H, this.W, this.H); else if (c.view) c.clearViewOffset();
    c.updateMatrixWorld();
    for (const a of Object.values(this.actors)) a.update(dt);
    this.crowd.update(dt);
    this.ventSteam(dt);
    if (this.jetTime > 0) {
      this.jetTime -= dt;
      for (const sx of [-1, 1]) for (let i = 0; i < 5; i++) this.steam.emit([sx * 4.9, 0.4, 2.6], [rnd(-0.6, 0.6), rnd(9, 15), rnd(-0.6, 0.6)], { life: rnd(0.9, 1.6), s0: 0.3, s1: rnd(1.4, 2.4), a: 0.3, color: [0.85, 0.9, 1], drag: 2.2, grav: 0.2 });
    }
    this.steam.update(dt, c); this.bits.update(dt); this.sparks.update(dt);
    this.applyLevels(dt);
    this.screenLight.intensity = this.portal ? 260 : 0;
    this.paintBig();
    if (this.portal) this.renderer.render(this.scene, c); else this.composer.render(dt);
    if (this.afterFrame) this.afterFrame(dt);
  }
}

// CSS matrix3d that maps a w-by-h box (origin at its top-left) onto four screen points.
export function quadTransform(w, h, pts) {
  const src = [[0, 0], [w, 0], [w, h], [0, h]];
  const A = [], b = [];
  for (let i = 0; i < 4; i++) {
    const [x, y] = src[i], [u, v] = pts[i];
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]); b.push(u);
    A.push([0, 0, 0, x, y, 1, -v * x, -v * y]); b.push(v);
  }
  for (let i = 0; i < 8; i++) { // Gaussian elimination
    let p = i; for (let r = i + 1; r < 8; r++) if (Math.abs(A[r][i]) > Math.abs(A[p][i])) p = r;
    [A[i], A[p]] = [A[p], A[i]]; [b[i], b[p]] = [b[p], b[i]];
    for (let r = i + 1; r < 8; r++) { const f = A[r][i] / A[i][i]; for (let k = i; k < 8; k++) A[r][k] -= f * A[i][k]; b[r] -= f * b[i]; }
  }
  const h8 = new Array(8);
  for (let i = 7; i >= 0; i--) { let s = b[i]; for (let k = i + 1; k < 8; k++) s -= A[i][k] * h8[k]; h8[i] = s / A[i][i]; }
  const [a, b2, c, d, e, f, g, hh] = h8;
  return `matrix3d(${a},${d},0,${g}, ${b2},${e},0,${hh}, 0,0,1,0, ${c},${f},0,1)`;
}
