// Biofilm Brawl, the Questions game: the rules every side must agree on.
// The server (server/arena.js) runs the game with these. The phone uses the same numbers to move
// its own blob ahead of the server's answer, and the pretend phones (tools/arena-bots.js) use them too.
export const W = 2400, H = 1500;          // the board, in board units
export const HZ = 30, DT = 1 / HZ;        // the server steps the game 30 times a second
export const SNAP = 2;                    // and sends the picture every 2nd step (15 a second)
export const M0 = 20;                     // the size everyone starts at
export const MCAP = 800;                  // nobody grows past this
export const DECAY_FROM = 100, DECAY = 0.04; // above 100, a blob loses 4% of the extra each second
export const TAU = 0.1;                   // seconds a blob takes to pick up a new heading
export const EAT_RATIO = 1.15;            // you must be 15% wider to swallow someone
export const EAT_REACH = 0.35;            // and cover their middle, plus this much of their width
export const EAT_GAIN = 0.7;              // you keep 70% of what you swallow
export const FOOD = [0, 2, 12, 4];        // what each food is worth: none, sugar crystal, sticky candy, plaque bit
export const BRUSH_WARN = 66;             // steps of warning before the brush moves (2.2 seconds)

export const radius = (m) => 5 * Math.sqrt(m);
// Bigger is slower: a starter moves at 270 a second, a blob 20 times the size at about 160.
export const speed = (m) => Math.max(95, 270 * Math.pow(m / M0, -0.17));
// How much of the board a phone shows across its width. It pulls back as you grow.
export const viewW = (r) => Math.min(1000, 440 + 4.2 * Math.max(0, r - 22));

// One step of a blob. e has x, y, vx, vy, m, r. (ix, iy) is the thumb: a direction, at most 1 long.
export function move(e, ix, iy, dt) {
  const sp = speed(e.m), k = 1 - Math.exp(-dt / TAU);
  e.vx += (ix * sp - e.vx) * k; e.vy += (iy * sp - e.vy) * k;
  e.x += e.vx * dt; e.y += e.vy * dt;
  const pad = e.r * 0.5; // a blob may hang half over the edge, so nobody can hide in a corner
  if (e.x < pad) { e.x = pad; if (e.vx < 0) e.vx = 0; } else if (e.x > W - pad) { e.x = W - pad; if (e.vx > 0) e.vx = 0; }
  if (e.y < pad) { e.y = pad; if (e.vy < 0) e.vy = 0; } else if (e.y > H - pad) { e.y = H - pad; if (e.vy > 0) e.vy = 0; }
}

// The toothbrush. b = [id, axis, c, hw, dir, warnTick, goTick, speedPerTick, len].
// axis 0 sweeps along x in a lane centred on y = c; axis 1 sweeps along y in a lane centred on x = c.
// Returns how far the front of the head has come from the edge it enters by (below 0: not moving yet).
export const brushLead = (b, tick) => (tick - b[6]) * b[7];
export const brushSpan = (b) => (b[1] === 0 ? W : H);
export const brushEndTick = (b) => b[6] + Math.ceil((brushSpan(b) + b[8]) / b[7]);
// Where a point sits against the brush: u runs along the sweep from the entry edge, v across the lane.
export function brushUV(b, x, y, out) {
  let u = b[1] === 0 ? x : y; if (b[4] < 0) u = brushSpan(b) - u;
  out.u = u; out.v = (b[1] === 0 ? y : x) - b[2];
  return out;
}
