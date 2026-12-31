/**
 * Small solid boxes that fall, bounce, spin, push each other and come to rest. Only for the eyes: nothing here may decide a game.
 * Plain numbers, without three.js or the page, so that it can be tested. Units are those of the scene, +Y is up, and all the memory is taken once.
 *
 *   const bodies = new Bodies(120, { floor: 0, walls: [-4, 4, -4, 4], gravity: 20 });
 *   const i = bodies.add({ at: [0, 3, 0], half: [.2, .1, .3], go: [1, 0, 0], spin: [0, 2, 5], bounce: .4 });   // -1 when it is full
 *   bodies.step(dt);                                   // false = nothing moves, so there is nothing to draw again
 *   bodies.write(i, mesh.instanceMatrix.array, slot);  // its matrix for an InstancedMesh, for a mesh that measures 1 on each side
 */
import type { Tier } from './quality.ts';

type Vec = readonly [number, number, number];
export interface Room { /** Height of the floor. */ floor: number; /** Least and most x, then z. They have no top. */ walls?: readonly [number, number, number, number]; /** Units per second squared. */ gravity: number }
export interface Body {
  at: Vec; /** Half of each side. */ half: Vec;
  /** Speed, in units per second. */ go?: Vec; /** Turns, in radians per second. */ spin?: Vec; /** Quaternion x, y, z, w. */ turn?: readonly [number, number, number, number];
  /** 1 by default. 0 never moves, and the others bounce off it. */ mass?: number; /** How much speed is left after a bounce, from 0 to 1. */ bounce?: number; /** 0 slides like ice; 1 holds on. */ friction?: number;
}
/** How many loose bodies each level can hold at once. */
export const LOOSE: Record<Tier, number> = { low: 36, medium: 110, high: 220 };

const STEP = 1 / 120;
/** After a long wait it goes on from where it was instead of catching up. */
const MOST = 8;
/** Seconds almost still before it sleeps. */
const STILL = 0.3;
/** Corners this near to a surface already count, so that a box that lies flat rests on all of them. */
const SLOP = 0.012;

export class Bodies {
  readonly size: number;
  /** Position, speed and turning speed, three numbers each. */
  readonly at: Float32Array; readonly go: Float32Array; readonly spin: Float32Array;
  readonly turn: Float32Array; readonly half: Float32Array;
  /** Bodies that exist, those that never move included. */ count = 0;
  /** Called when one hits the floor, a wall or another, with the speed of the hit. For sounds and dust. */
  onHit: ((i: number, speed: number) => void) | null = null;
  private readonly room: Room;
  private readonly inverse: Float32Array; private readonly bounce: Float32Array; private readonly friction: Float32Array; private readonly radius: Float32Array;
  private readonly inertia: Float32Array; private readonly calm: Float32Array;
  /** 0 free, 1 awake, 2 asleep. */ private readonly state: Uint8Array;
  /** Rotation matrix of each one, by rows. */ private readonly m: Float32Array;
  private readonly corners: Float32Array;
  private left = 0;
  // Results of the two helpers below, kept here so that nothing is created while it runs.
  private ix = 0; private iy = 0; private iz = 0;

  constructor(size: number, room: Room) {
    this.size = size; this.room = room;
    const list = (n: number) => new Float32Array(size * n);
    this.at = list(3); this.go = list(3); this.spin = list(3); this.turn = list(4); this.half = list(3);
    this.inverse = list(1); this.bounce = list(1); this.friction = list(1); this.radius = list(1); this.inertia = list(3); this.calm = list(1); this.m = list(9); this.corners = list(24);
    this.state = new Uint8Array(size);
  }

  add({ at, half, go, spin, turn, mass = 1, bounce = 0.3, friction = 0.5 }: Body): number {
    const i = this.state.indexOf(0);
    if (i < 0) return -1;
    this.count++; this.state[i] = mass > 0 ? 1 : 2; this.calm[i] = 0;
    this.at.set(at, i * 3); this.half.set(half, i * 3);
    this.go.set(go ?? ZERO, i * 3); this.spin.set(spin ?? ZERO, i * 3); this.turn.set(turn ?? NONE, i * 4);
    this.bounce[i] = bounce; this.friction[i] = friction; this.radius[i] = Math.hypot(...half);
    this.inverse[i] = mass > 0 ? 1 / mass : 0;
    const [x, y, z] = [half[0] ** 2, half[1] ** 2, half[2] ** 2];
    for (const [k, sum] of [y + z, x + z, x + y].entries()) this.inertia[i * 3 + k] = mass > 0 ? 3 / (mass * sum) : 0;
    this.shape(i);
    return i;
  }
  has(i: number): boolean { return this.state[i] !== 0; }
  asleep(i: number): boolean { return this.state[i] === 2; }
  remove(i: number): void {
    if (!this.state[i]) return;
    this.state[i] = 0; this.count--;
    // What was resting on it falls.
    for (let j = 0; j < this.size; j++) if (this.state[j] === 2 && this.near(i, j, 0.1)) this.wake(j);
  }
  clear(): void { this.state.fill(0); this.count = 0; this.left = 0; }
  /** Wakes it and, if given, adds to its speed. */
  wake(i: number, x = 0, y = 0, z = 0): void {
    if (!this.state[i] || !this.inverse[i]) return;
    this.state[i] = 1; this.calm[i] = 0;
    this.go[i * 3]! += x; this.go[i * 3 + 1]! += y; this.go[i * 3 + 2]! += z;
  }

  /** `dt` in seconds. Always the same small steps inside, so that it moves the same on every device. */
  step(dt: number): boolean {
    this.left = Math.min(this.left + dt, STEP * MOST);
    for (; this.left >= STEP; this.left -= STEP) this.tick();
    for (let i = 0; i < this.size; i++) if (this.state[i] === 1) return true;
    return false;
  }
  /** Writes a matrix by columns, as three.js does, in the place `slot` of `out`. `scale` makes it smaller, for vanishing. */
  write(i: number, out: { [n: number]: number }, slot: number, scale = 1): void {
    const { m, at, half, go } = this;
    const [o, r, b] = [slot * 16, i * 9, i * 3];
    // Between two steps it is drawn a little ahead.
    const t = this.state[i] === 1 ? this.left : 0;
    for (let c = 0; c < 3; c++) {
      const s = half[b + c]! * 2 * scale;
      for (let k = 0; k < 3; k++) out[o + c * 4 + k] = m[r + k * 3 + c]! * s;
      out[o + c * 4 + 3] = 0; out[o + 12 + c] = at[b + c]! + go[b + c]! * t;
    }
    out[o + 15] = 1;
  }

  private tick(): void {
    const { at, go, spin, turn, state, size, room } = this;
    for (let i = 0; i < size; i++) {
      if (state[i] !== 1) continue;
      const b = i * 3; const q = i * 4;
      go[b + 1]! -= room.gravity * STEP;
      for (let k = 0; k < 3; k++) { at[b + k]! += go[b + k]! * STEP; spin[b + k]! *= 0.998; }
      const x = turn[q]!; const y = turn[q + 1]!; const z = turn[q + 2]!; const w = turn[q + 3]!;
      const wx = spin[b]! * STEP * 0.5; const wy = spin[b + 1]! * STEP * 0.5; const wz = spin[b + 2]! * STEP * 0.5;
      const nx = x + wx * w + wy * z - wz * y; const ny = y + wy * w + wz * x - wx * z; const nz = z + wz * w + wx * y - wy * x; const nw = w - wx * x - wy * y - wz * z;
      const l = 1 / Math.sqrt(nx * nx + ny * ny + nz * nz + nw * nw);
      turn[q] = nx * l; turn[q + 1] = ny * l; turn[q + 2] = nz * l; turn[q + 3] = nw * l;
      this.shape(i);
    }
    for (let i = 0; i < size; i++) {
      if (state[i] !== 1) continue;
      for (let j = 0; j < size; j++) {
        // Each pair once: two that are awake are seen from the first.
        if (j === i || !state[j] || (state[j] === 1 && j < i)) continue;
        if (this.near(i, j, 0)) this.touch(i, j);
      }
    }
    const { walls } = room;
    for (let i = 0; i < size; i++) {
      if (state[i] !== 1) continue;
      this.plane(i, 1, 1, room.floor);
      if (walls) { this.plane(i, 0, 1, walls[0]); this.plane(i, 0, -1, -walls[1]); this.plane(i, 2, 1, walls[2]); this.plane(i, 2, -1, -walls[3]); }
      const b = i * 3;
      const slow = go[b]! ** 2 + go[b + 1]! ** 2 + go[b + 2]! ** 2 + (spin[b]! ** 2 + spin[b + 1]! ** 2 + spin[b + 2]! ** 2) * this.radius[i]! ** 2;
      this.calm[i] = slow < 0.08 ? this.calm[i]! + STEP : 0;
      if (this.calm[i]! > STILL) { state[i] = 2; for (let k = 0; k < 3; k++) go[b + k] = spin[b + k] = 0; }
    }
  }
  private near(i: number, j: number, more: number): boolean {
    const { at } = this; const a = i * 3; const b = j * 3; const r = this.radius[i]! + this.radius[j]! + more;
    const x = at[a]! - at[b]!; const y = at[a + 1]! - at[b + 1]!; const z = at[a + 2]! - at[b + 2]!;
    return x * x + y * y + z * z < r * r;
  }
  /** Its rotation as a matrix, and where its corners are, measured from its center. */
  private shape(i: number): void {
    const { turn, m, half, corners } = this;
    const q = i * 4; const r = i * 9; const b = i * 3; const o = i * 24;
    const x = turn[q]!; const y = turn[q + 1]!; const z = turn[q + 2]!; const w = turn[q + 3]!;
    m[r] = 1 - 2 * (y * y + z * z); m[r + 1] = 2 * (x * y - w * z); m[r + 2] = 2 * (x * z + w * y);
    m[r + 3] = 2 * (x * y + w * z); m[r + 4] = 1 - 2 * (x * x + z * z); m[r + 5] = 2 * (y * z - w * x);
    m[r + 6] = 2 * (x * z - w * y); m[r + 7] = 2 * (y * z + w * x); m[r + 8] = 1 - 2 * (x * x + y * y);
    for (let c = 0; c < 8; c++) for (let k = 0; k < 3; k++) {
      corners[o + c * 3 + k] = m[r + k * 3]! * (c & 1 ? half[b]! : -half[b]!) + m[r + k * 3 + 1]! * (c & 2 ? half[b + 1]! : -half[b + 1]!) + m[r + k * 3 + 2]! * (c & 4 ? half[b + 2]! : -half[b + 2]!);
    }
  }
  /** Against a plane across one axis. All the corners that went through count as one contact, at their middle weighted by depth: a box that lies flat stays still, and one on its edge tips over. */
  private plane(i: number, axis: 0 | 1 | 2, side: 1 | -1, from: number): void {
    const { corners, at } = this;
    const b = i * 3; const o = i * 24;
    if (at[b + axis]! * side - this.radius[i]! > from) return;
    let deep = 0; let sum = 0; let x = 0; let y = 0; let z = 0; let many = 0;
    for (let c = 0; c < 24; c += 3) {
      const d = from - (at[b + axis]! + corners[o + c + axis]!) * side;
      if (d > deep) deep = d;
      const w = d + SLOP;
      if (w <= 0) continue;
      sum += w; many++;
      x += corners[o + c]! * w; y += corners[o + c + 1]! * w; z += corners[o + c + 2]! * w;
    }
    if (!deep) return;
    at[b + axis]! += deep * 0.8 * side;
    if (many > 2) this.rest(i);
    this.hit(i, -1, x / sum, y / sum, z / sum, 0, 0, 0, axis === 0 ? side : 0, axis === 1 ? side : 0, axis === 2 ? side : 0);
  }
  /** On three corners or more it does not rock. */
  private rest(i: number): void { const { spin } = this; const b = i * 3; spin[b]! *= 0.86; spin[b + 1]! *= 0.97; spin[b + 2]! *= 0.86; }
  /** Two boxes, by the axis of their faces along which they overlap the least. Edge against edge is not looked at: between small pieces nobody notices. */
  private touch(i: number, j: number): void {
    const { at, m, half, inverse, corners } = this;
    const a = i * 3; const b = j * 3;
    const dx = at[a]! - at[b]!; const dy = at[a + 1]! - at[b + 1]!; const dz = at[a + 2]! - at[b + 2]!;
    let least = Infinity; let flat = j; let nx = 0; let ny = 0; let nz = 0; let face = 0;
    for (let s = 0; s < 2; s++) {
      const one = s ? i : j; const r = one * 9; const o = (s ? j : i) * 9; const h = (s ? b : a);
      for (let k = 0; k < 3; k++) {
        const x = m[r + k]!; const y = m[r + 3 + k]!; const z = m[r + 6 + k]!;
        const far = dx * x + dy * y + dz * z;
        const over = half[one * 3 + k]! - Math.abs(far)
          + Math.abs(x * m[o]! + y * m[o + 3]! + z * m[o + 6]!) * half[h]! + Math.abs(x * m[o + 1]! + y * m[o + 4]! + z * m[o + 7]!) * half[h + 1]! + Math.abs(x * m[o + 2]! + y * m[o + 5]! + z * m[o + 8]!) * half[h + 2]!;
        if (over <= 0) return;
        // Almost the same: it keeps the first, so that a pile does not change its mind.
        if (over < least - 1e-4) { least = over; flat = one; face = k; const way = far < 0 ? -1 : 1; nx = x * way; ny = y * way; nz = z * way; }
      }
    }
    // The normal goes from j to i. The corners of the other one that went through the flat face give the point, inside of that face.
    const other = flat === i ? j : i; const f = flat * 3; const r = flat * 9; const o = other * 24;
    const side = flat === j ? 1 : -1;
    const ex = at[other * 3]! - at[f]!; const ey = at[other * 3 + 1]! - at[f + 1]!; const ez = at[other * 3 + 2]! - at[f + 2]!;
    let sum = 0; let x = 0; let y = 0; let z = 0; let many = 0;
    for (let c = 0; c < 24; c += 3) {
      const px = ex + corners[o + c]!; const py = ey + corners[o + c + 1]!; const pz = ez + corners[o + c + 2]!;
      const w = half[f + face]! - (px * nx + py * ny + pz * nz) * side + SLOP;
      if (w <= 0 || w > least + SLOP + 1e-3) continue;
      sum += w; many++; x += px * w; y += py * w; z += pz * w;
    }
    if (!sum) return;
    if (many > 2) this.rest(other);
    x /= sum; y /= sum; z /= sum;
    let cx = 0; let cy = 0; let cz = 0;
    for (let k = 0; k < 3; k++) {
      const h = half[f + k]!; const v = Math.max(-h, Math.min(h, x * m[r + k]! + y * m[r + 3 + k]! + z * m[r + 6 + k]!));
      cx += v * m[r + k]!; cy += v * m[r + 3 + k]!; cz += v * m[r + 6 + k]!;
    }
    cx += at[f]!; cy += at[f + 1]!; cz += at[f + 2]!;
    const ax = cx - at[a]!; const ay = cy - at[a + 1]!; const az = cz - at[a + 2]!;
    const bx = cx - at[b]!; const by = cy - at[b + 1]!; const bz = cz - at[b + 2]!;
    // One that sleeps is not moved out of its place by a soft touch.
    const p = this.state[i] === 1 ? inverse[i]! : 0; const q = this.state[j] === 1 ? inverse[j]! : 0;
    const push = (Math.max(0, least - 0.002) * 0.4) / (p + q);
    at[a]! += nx * push * p; at[a + 1]! += ny * push * p; at[a + 2]! += nz * push * p;
    at[b]! -= nx * push * q; at[b + 1]! -= ny * push * q; at[b + 2]! -= nz * push * q;
    this.hit(i, j, ax, ay, az, bx, by, bz, nx, ny, nz);
  }
  /** Turning speed that a push of (x, y, z) at (rx, ry, rz) from the center gives to `i`, left in `ix`, `iy`, `iz`. */
  private twist(i: number, rx: number, ry: number, rz: number, x: number, y: number, z: number): void {
    const { m, inertia } = this;
    const r = i * 9; const b = i * 3;
    const tx = ry * z - rz * y; const ty = rz * x - rx * z; const tz = rx * y - ry * x;
    const lx = (tx * m[r]! + ty * m[r + 3]! + tz * m[r + 6]!) * inertia[b]!;
    const ly = (tx * m[r + 1]! + ty * m[r + 4]! + tz * m[r + 7]!) * inertia[b + 1]!;
    const lz = (tx * m[r + 2]! + ty * m[r + 5]! + tz * m[r + 8]!) * inertia[b + 2]!;
    this.ix = lx * m[r]! + ly * m[r + 1]! + lz * m[r + 2]!; this.iy = lx * m[r + 3]! + ly * m[r + 4]! + lz * m[r + 5]!; this.iz = lx * m[r + 6]! + ly * m[r + 7]! + lz * m[r + 8]!;
  }
  /** How easily that point of `i` moves in one direction. */
  private ease(i: number, rx: number, ry: number, rz: number, x: number, y: number, z: number): number {
    this.twist(i, rx, ry, rz, x, y, z);
    const { ix, iy, iz } = this;
    return this.inverse[i]! + (iy * rz - iz * ry) * x + (iz * rx - ix * rz) * y + (ix * ry - iy * rx) * z;
  }
  private push(i: number, rx: number, ry: number, rz: number, x: number, y: number, z: number): void {
    const { go, spin, inverse } = this;
    const b = i * 3;
    this.twist(i, rx, ry, rz, x, y, z);
    go[b]! += x * inverse[i]!; go[b + 1]! += y * inverse[i]!; go[b + 2]! += z * inverse[i]!;
    spin[b]! += this.ix; spin[b + 1]! += this.iy; spin[b + 2]! += this.iz;
  }
  /** The bounce and the friction at one point. `j` is -1 for the room. The normal looks toward `i`. */
  private hit(i: number, j: number, ax: number, ay: number, az: number, bx: number, by: number, bz: number, nx: number, ny: number, nz: number): void {
    const { go, spin } = this;
    const a = i * 3; const b = j * 3;
    let vx = go[a]! + spin[a + 1]! * az - spin[a + 2]! * ay;
    let vy = go[a + 1]! + spin[a + 2]! * ax - spin[a]! * az;
    let vz = go[a + 2]! + spin[a]! * ay - spin[a + 1]! * ax;
    if (j >= 0) {
      vx -= go[b]! + spin[b + 1]! * bz - spin[b + 2]! * by;
      vy -= go[b + 1]! + spin[b + 2]! * bx - spin[b]! * bz;
      vz -= go[b + 2]! + spin[b]! * by - spin[b + 1]! * bx;
    }
    const into = vx * nx + vy * ny + vz * nz;
    if (into >= 0) return;
    // A soft touch does not wake what sleeps, or a pile would never rest.
    if (j >= 0) {
      if (into < -0.6) { this.wake(j); this.wake(i); }
      for (let k = 0; k < 3; k++) { spin[a + k]! *= 0.97; spin[b + k]! *= 0.97; }
    }
    // One that sleeps holds the others up without moving, as the room does.
    const free = j >= 0 && this.state[j] === 1;
    const bounce = into < -0.7 ? (j < 0 ? this.bounce[i]! : Math.max(this.bounce[i]!, this.bounce[j]!)) : 0;
    const force = (-(1 + bounce) * into) / (this.ease(i, ax, ay, az, nx, ny, nz) + (free ? this.ease(j, bx, by, bz, nx, ny, nz) : 0));
    let tx = vx - nx * into; let ty = vy - ny * into; let tz = vz - nz * into;
    const slide = Math.sqrt(tx * tx + ty * ty + tz * tz);
    let hold = 0;
    if (slide > 1e-4) {
      tx /= slide; ty /= slide; tz /= slide;
      const most = force * (j < 0 ? this.friction[i]! : Math.sqrt(this.friction[i]! * this.friction[j]!));
      hold = Math.min(most, slide / (this.ease(i, ax, ay, az, tx, ty, tz) + (free ? this.ease(j, bx, by, bz, tx, ty, tz) : 0)));
    }
    const x = nx * force - tx * hold; const y = ny * force - ty * hold; const z = nz * force - tz * hold;
    this.push(i, ax, ay, az, x, y, z);
    if (free) this.push(j, bx, by, bz, -x, -y, -z);
    // Turning over the same point also rubs.
    if (j < 0) for (let k = 0; k < 3; k++) spin[a + k]! *= 0.985;
    if (into < -0.7) this.onHit?.(i, -into);
  }
}
const ZERO: Vec = [0, 0, 0];
const NONE = [0, 0, 0, 1] as const;

/**
 * Cuts a box in `parts` smaller ones that fill it exactly, always cutting the longest. `grain` says how easily it breaks across each axis: wood, with little
 * across its fibers, gives splinters. Writes six numbers for each one in `out`: its center, from the center of the box, and half of each side. Returns how many.
 */
export function shatter(half: Vec, parts: number, random: () => number, out: Float32Array, grain: Vec = [1, 1, 1]): number {
  const most = Math.min(parts, Math.floor(out.length / 6));
  if (most < 1) return 0;
  out.set(ZERO, 0); out.set(half, 3);
  let n = 1;
  for (; n < most; n++) {
    let [best, which, axis] = [-1, 0, 0];
    for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) { const long = out[i * 6 + 3 + k]! * grain[k]!; if (long > best) { best = long; which = i; axis = k; } }
    const [a, b] = [which * 6, n * 6];
    out.copyWithin(b, a, a + 6);
    const [middle, long, cut] = [out[a + axis]!, out[a + 3 + axis]!, 0.32 + random() * 0.36];
    out[a + axis] = middle - long * (1 - cut); out[a + 3 + axis] = long * cut;
    out[b + axis] = middle + long * cut; out[b + 3 + axis] = long * (1 - cut);
  }
  return n;
}
