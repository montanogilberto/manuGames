import { fly, type Ball, type Soil } from '../../shared/arcade/ball.ts';
import { BALL_R, FIELD, STEP } from '../../shared/arcade/gol.ts';

/** What the computer sees in golGMO: where the ball will be, which ways are open and how good a shot is. Only numbers; `gol.ts` decides what to do with them. */
export interface Spot { x: number; z: number }
interface Moving extends Spot { vx: number; vz: number }
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

const trial: Ball = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, wx: 0, wy: 0, wz: 0 };
/** What the ground is at each place. */
type Ground = (x: number, z: number) => Soil;
/** Where a free ball crosses the line at `x`, and in how many seconds. null when it does not get there in `most` seconds. */
export function crossing(ball: Ball, x: number, most: number, ground?: Ground): { z: number; y: number; t: number } | null {
  Object.assign(trial, ball);
  const way = Math.sign(x - ball.x);
  if (way * ball.vx <= 0) return null;
  for (let t = 0; t < most; t += STEP) {
    if ((trial.x - x) * way >= 0) return { z: trial.z, y: trial.y, t };
    fly(trial, BALL_R, STEP, ground?.(trial.x, trial.z));
    if (Math.abs(trial.z) > FIELD.z) return null;
  }
  return null;
}
/** Where somebody that runs at `speed` meets a free ball, and in how many seconds. */
export function meeting(p: Spot, ball: Ball, speed: number, ground?: Ground): Spot & { t: number } {
  Object.assign(trial, ball);
  let t = 0;
  // Once every three steps is enough to choose a way.
  for (; t < 1.8; t += STEP * 3) {
    if (trial.y < 1.7 && Math.hypot(trial.x - p.x, trial.z - p.z) < 0.9 + speed * t) break;
    for (let n = 0; n < 3; n++) fly(trial, BALL_R, STEP, ground?.(trial.x, trial.z));
    trial.x = clamp(trial.x, -FIELD.x, FIELD.x); trial.z = clamp(trial.z, -FIELD.z, FIELD.z);
  }
  return { x: trial.x, z: trial.z, t: Math.max(t, (Math.hypot(trial.x - p.x, trial.z - p.z) - 0.9) / speed) };
}
/** How open the way is from one place to another, from 0 to 1, for a ball at `speed`: the later a rival can be on it, the better. */
export function open(from: Spot, to: Spot, speed: number, rivals: readonly Moving[]): number {
  const [dx, dz] = [to.x - from.x, to.z - from.z];
  const far = Math.hypot(dx, dz) || 0.01;
  let least = 1;
  for (const r of rivals) {
    const k = ((r.x - from.x) * dx + (r.z - from.z) * dz) / far;
    if (k < 0.3 || k > far + 0.8) continue;
    const at = Math.min(k, far);
    const off = Math.hypot(from.x + (dx / far) * at - r.x, from.z + (dz / far) * at - r.z);
    // What it can cover while the ball arrives, after noticing it.
    const reach = 0.9 + Math.max(0, at / speed - 0.2) * 6;
    least = Math.min(least, clamp((off - reach) / 1.6 + 0.35, 0, 1));
  }
  return least;
}
/** How good it is to shoot from here, from 0 to 1: near, in front of the goal and with nobody in the way. */
export function chance(from: Spot, side: number, rivals: readonly Moving[]): number {
  const gx = side * FIELD.x;
  const [a, b] = [Math.atan2(-FIELD.goal - from.z, Math.abs(gx - from.x)), Math.atan2(FIELD.goal - from.z, Math.abs(gx - from.x))];
  const far = Math.hypot(gx - from.x, from.z);
  return clamp((b - a) / 0.75, 0, 1) * clamp(1.35 - far / 17, 0, 1) * (0.25 + 0.75 * open(from, { x: gx, z: 0 }, 24, rivals));
}
/** The place for whoever goes with an attack: open to the ball, far from rivals and mates, forward, and not too far to run. `home` is where the formation wants it. */
export function space(me: Spot, home: Spot, ball: Spot, side: number, rivals: readonly Moving[], mates: readonly Spot[]): Spot {
  let best: Spot = home;
  let top = -Infinity;
  for (let i = 0; i < 13; i++) {
    const [ring, turn] = [i === 0 ? 0 : i < 7 ? 2.6 : 5, (i * Math.PI) / 3 + (i < 7 ? 0 : 0.5)];
    const x = clamp(home.x + Math.cos(turn) * ring, -FIELD.x + 2, FIELD.x - 2.5);
    const z = clamp(home.z + Math.sin(turn) * ring, -FIELD.z + 1.5, FIELD.z - 1.5);
    const near = (all: readonly Spot[]) => all.reduce((m, o) => Math.min(m, Math.hypot(o.x - x, o.z - z)), 9);
    const value = open(ball, { x, z }, 17, rivals) * 2.6 + Math.min(5, near(rivals)) * 0.32 + Math.min(6, near(mates)) * 0.22 + chance({ x, z }, side, rivals) * 2.2 + side * (x - home.x) * 0.05 - Math.hypot(x - me.x, z - me.z) * 0.09;
    if (value > top) { top = value; best = { x, z }; }
  }
  return best;
}
