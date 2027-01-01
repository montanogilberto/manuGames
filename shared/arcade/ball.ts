/**
 * How a football moves: weight, air, spin, bounces and rolling. Only numbers, the same on the server, which decides, and in the tests. Meters and
 * seconds; `wx`, `wy`, `wz` are turns in radians per second around each axis. Rolling without sliding is `wx = vz / r`, `wz = -vx / r`.
 */
export interface Ball { x: number; y: number; z: number; vx: number; vy: number; vz: number; wx: number; wy: number; wz: number }
export const BALL = {
  /** Stronger than on Earth: the field is small and the game is quick. */ gravity: 18,
  /** What the air takes away for each meter per second it already has: a hard shot slows down much more than a soft one. */ air: 0.012, /** What the grass takes away from its speed, per second. */ grass: 0.9,
  /** Meters per second lost each second when rolling, so that it ends up stopping. */ rolling: 0.35,
  /** How much the spin bends its way, the Magnus effect: to the sides, and up or down. */ curve: 0.012, lift: 0.004,
  /** Share of the speed kept in a bounce, soft and strong. */ bounce: 0.58, hard: 0.42,
  /** Grip of the grass, and of posts and boards. */ grip: 0.3, slick: 0.2,
};
/** What the ball touches when it is on the ground; dry grass if nobody says. */
export type Soil = Pick<typeof BALL, 'grass' | 'rolling' | 'bounce' | 'hard' | 'grip'>;
/** Wet, the ball skids: it keeps its speed and hardly turns with the ground. In a puddle it sinks and stops. */
export const WET: Soil = { grass: 0.55, rolling: 0.22, bounce: 0.52, hard: 0.45, grip: 0.14 };
export const PUDDLE: Soil = { grass: 3.4, rolling: 1.2, bounce: 0.3, hard: 0.22, grip: 0.35 };
export const spinning = (b: Ball): number => Math.sqrt(b.wx * b.wx + b.wy * b.wy + b.wz * b.wz);
/** The spin of a ball that rolls at the speed it has. */
export function rollOn(b: Ball, r: number): void { b.wx = b.vz / r; b.wz = -b.vx / r; b.wy = 0; }

/**
 * Something solid pushes the ball along (nx, ny, nz) with `push` (meters per second). Where they touch, the surface drags it: spin turns into speed and
 * speed into spin, as far as the grip allows. A ball is hollow, so two fifths of the sliding are enough to stop it.
 */
function rub(b: Ball, r: number, nx: number, ny: number, nz: number, push: number, grip: number): void {
  // Speed of the point that touches: the center, plus the spin crossed with the way to that point.
  const sx = b.vx - r * (b.wy * nz - b.wz * ny);
  const sy = b.vy - r * (b.wz * nx - b.wx * nz);
  const sz = b.vz - r * (b.wx * ny - b.wy * nx);
  const into = sx * nx + sy * ny + sz * nz;
  const [tx, ty, tz] = [sx - into * nx, sy - into * ny, sz - into * nz];
  const slide = Math.sqrt(tx * tx + ty * ty + tz * tz);
  if (slide < 1e-6) return;
  const k = -Math.min(0.4, (grip * push) / slide);
  const [jx, jy, jz] = [tx * k, ty * k, tz * k];
  b.vx += jx; b.vy += jy; b.vz += jz;
  const turn = -1.5 / r;
  b.wx += turn * (ny * jz - nz * jy); b.wy += turn * (nz * jx - nx * jz); b.wz += turn * (nx * jy - ny * jx);
}
/** It hits something that does not move, whose surface looks to (nx, ny, nz). Returns how hard, in meters per second: 0 if it was going away. */
export function strike(b: Ball, r: number, nx: number, ny: number, nz: number, keep: number, grip = BALL.slick): number {
  const into = -(b.vx * nx + b.vy * ny + b.vz * nz);
  if (into <= 0) return 0;
  const push = into * (1 + keep);
  b.vx += nx * push; b.vy += ny * push; b.vz += nz * push;
  rub(b, r, nx, ny, nz, push, grip);
  return into;
}

/** Moves a free ball over flat ground. Returns how hard it hit the ground, or 0. */
export function fly(b: Ball, r: number, dt: number, { grass, rolling, bounce, hard, grip }: Soil = BALL): number {
  const { gravity, air, curve, lift } = BALL;
  const low = b.y <= r + 0.05 && Math.abs(b.vy) < 1;
  if (!low) {
    // The spin drags air to one side, and the ball goes to the other.
    const [ax, ay, az] = [curve * b.wy * b.vz - lift * b.wz * b.vy, lift * (b.wz * b.vx - b.wx * b.vz), lift * b.wx * b.vy - curve * b.wy * b.vx];
    b.vx += ax * dt; b.vy += ay * dt; b.vz += az * dt;
  }
  b.x += b.vx * dt; b.z += b.vz * dt;
  b.vy -= gravity * dt; b.y += b.vy * dt;
  let hit = 0;
  if (b.y < r) {
    b.y = r;
    if (b.vy < -2) hit = strike(b, r, 0, 1, 0, hard + (bounce - hard) / (1 - b.vy * 0.12), grip);
    else { b.vy = 0; rub(b, r, 0, 1, 0, gravity * dt, grip); }
  }
  let slow = Math.exp(-(low ? grass : air * Math.sqrt(b.vx * b.vx + b.vy * b.vy + b.vz * b.vz)) * dt);
  if (low) { const speed = Math.sqrt(b.vx * b.vx + b.vz * b.vz); slow *= speed > rolling * dt ? 1 - (rolling * dt) / speed : 0; }
  b.vx *= slow; b.vz *= slow; if (!low) b.vy *= slow;
  // On the ground the spin goes with the speed; in the air it lasts.
  const spin = low ? slow : Math.exp(-0.25 * dt);
  b.wx *= spin; b.wz *= spin; b.wy *= low ? Math.exp(-2.5 * dt) : spin;
  return hit;
}

/** A round post that stands at (px, pz), `thick` in radius. Returns how hard the ball hit it, or 0. */
export function post(b: Ball, r: number, px: number, pz: number, thick: number, keep = 0.7): number {
  const [dx, dz] = [b.x - px, b.z - pz];
  const far = Math.sqrt(dx * dx + dz * dz);
  if (far >= r + thick || far < 1e-6) return 0;
  const [nx, nz] = [dx / far, dz / far];
  b.x = px + nx * (r + thick); b.z = pz + nz * (r + thick);
  return strike(b, r, nx, 0, nz, keep);
}
/** The same for a bar that lies along Z, at (px, py). */
export function bar(b: Ball, r: number, px: number, py: number, thick: number, keep = 0.7): number {
  const [dx, dy] = [b.x - px, b.y - py];
  const far = Math.sqrt(dx * dx + dy * dy);
  if (far >= r + thick || far < 1e-6) return 0;
  const [nx, ny] = [dx / far, dy / far];
  b.x = px + nx * (r + thick); b.y = py + ny * (r + thick);
  return strike(b, r, nx, ny, 0, keep);
}
/** A net that the ball has already stretched `deep` meters and that pulls toward (nx, nz): it stops the ball softly and gives almost nothing back. */
export function net(b: Ball, nx: number, nz: number, deep: number, dt: number): void {
  if (deep <= 0) return;
  const out = b.vx * nx + b.vz * nz;
  const pull = (deep * 420 + Math.max(0, -out) * 8) * dt;
  const push = Math.max(0, Math.min(pull, out < 0 ? 0.6 - out : 1.2 - out));
  b.vx += nx * push; b.vz += nz * push;
  const rubbed = Math.exp(-6 * dt);
  b.vy *= rubbed; b.wx *= rubbed; b.wy *= rubbed; b.wz *= rubbed;
  if (nx) b.vz *= rubbed; else b.vx *= rubbed;
}

const trial: Ball = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, wx: 0, wy: 0, wz: 0 };
/** Turns a kick so that, with its curve, it still passes over the point it was aimed at, `far` meters ahead. Only the way changes, not who scores. */
export function aim(b: Ball, r: number, far: number, dt: number, soil?: (x: number, z: number) => Soil): void {
  Object.assign(trial, b);
  const [x, z] = [b.x, b.z];
  for (let n = 0; n < 90 && (trial.x - x) ** 2 + (trial.z - z) ** 2 < far * far; n++) fly(trial, r, dt, soil?.(trial.x, trial.z));
  const off = Math.atan2(trial.x - x, trial.z - z) - Math.atan2(b.vx, b.vz);
  const [c, s] = [Math.cos(off), Math.sin(off)];
  // The angle grows from +Z toward +X.
  [b.vx, b.vz] = [b.vx * c - b.vz * s, b.vz * c + b.vx * s];
}

/** Where the boot meets the ball, from -1 to 1. `under`: 1 is its lowest part, which lifts it with backspin; -1 is over its middle, which keeps it down with topspin. `side`: to one side, which bends it. */
export interface Boot { /** Way of the foot, of length 1. */ x: number; z: number; /** Meters per second that a clean hit gives. */ speed: number; under: number; side: number }
/** The most that a hit from below lifts: the sine of the angle. */
const LOFT = 0.75;
/** Where to hit the ball so that it leaves going up at `up`, when a clean hit gives `speed`. */
export const underFor = (up: number, speed: number): number => Math.max(-0.3, Math.min(1, up / speed / LOFT));
/** A kick: the farther from its middle, the more it spins and the less speed it takes. */
export function boot(b: Ball, r: number, { x, z, speed, under, side }: Boot): void {
  const off = Math.min(1, Math.hypot(under * 0.6, side));
  const v = speed * (0.82 + 0.18 * Math.sqrt(1 - off * off));
  const rise = Math.max(0, under) * LOFT;
  const flat = v * Math.sqrt(1 - rise * rise);
  b.vx = x * flat; b.vz = z * flat; b.vy = v * rise;
  // Rolling is a turn around (z, -x); from below it is the opposite one.
  const back = (-under * 0.55 * v) / r;
  b.wx = z * back; b.wz = -x * back; b.wy = (side * v) / r;
}
