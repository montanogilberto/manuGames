/**
 * Cloth and nets, worked out on the page: points joined by threads (Verlet). It knows nothing about three.js: whoever uses it copies `at` to a
 * buffer when `step` says that something moved. A cloth that stays still goes to sleep and costs nothing until something touches it.
 */
export interface Weave {
  /** x, y, z of each point. */ points: number[];
  /** Pairs of points joined by a thread. */ links: number[];
  /** Three points for each triangle. */ index: number[];
  /** Two numbers for each point, as the caller gave them. */ uv: number[];
}
/** Several sheets sewn together: points in the same place become one, so a pull goes from one sheet to the next. */
export function weave(): Weave & { sheet(nx: number, ny: number, at: (u: number, v: number) => readonly number[], uv?: (u: number, v: number) => readonly number[]): void } {
  const [points, links, index, uv]: number[][] = [[], [], [], []];
  const known = new Map<string, number>();
  const joined = new Set<string>();
  const link = (a: number, b: number) => { const key = a < b ? `${a},${b}` : `${b},${a}`; if (a !== b && !joined.has(key)) { joined.add(key); links!.push(a, b); } };
  return {
    points: points!, links: links!, index: index!, uv: uv!,
    sheet(nx, ny, at, map = (u, v) => [u, v]) {
      const ids: number[] = [];
      for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) {
        const p = at(i / nx, j / ny);
        const key = p.map((n) => Math.round(n * 1000)).join();
        let id = known.get(key);
        if (id === undefined) { id = points!.length / 3; known.set(key, id); points!.push(...p); uv!.push(...map(i / nx, j / ny)); }
        ids.push(id);
        if (i) link(ids[ids.length - 2]!, id);
        if (j) link(ids[ids.length - 2 - nx]!, id);
        if (i && j) { const [a, b, c] = [ids[ids.length - 3 - nx]!, ids[ids.length - 2 - nx]!, ids[ids.length - 2]!]; index!.push(a, b, c, b, id, c); }
      }
    },
  };
}

export interface ClothOptions {
  /** These points never move. */ pinned: (x: number, y: number, z: number, i: number) => boolean;
  /** Length of the threads compared with the distance between their points: more than 1 hangs loose. */ slack?: number;
  /** How much the air holds it back, per second. */ drag?: number;
  gravity?: number;
  /** Times that the threads are pulled back to their length in each step: more is stiffer. */ rounds?: number;
  /** It never goes below this height. */ floor?: number;
}
const STEP = 1 / 60;
/** Meters that a point may move in one step and still count as still, squared. */
const STILL = 0.0008 ** 2;

export function cloth(points: ArrayLike<number>, links: ArrayLike<number>, { pinned, slack = 1.02, drag = 1.6, gravity = 9.8, rounds = 4, floor = -Infinity }: ClothOptions) {
  const at = Float32Array.from(points);
  const old = Float32Array.from(points);
  const pairs = Uint16Array.from(links);
  const count = at.length / 3;
  /** 0 for the pinned points, 1 for the others. */
  const free = new Float32Array(count);
  for (let i = 0; i < count; i++) free[i] = pinned(at[i * 3]!, at[i * 3 + 1]!, at[i * 3 + 2]!, i) ? 0 : 1;
  const long = new Float32Array(pairs.length / 2);
  for (let l = 0; l < long.length; l++) { const [a, b] = [pairs[l * 2]! * 3, pairs[l * 2 + 1]! * 3]; long[l] = Math.hypot(at[a]! - at[b]!, at[a + 1]! - at[b + 1]!, at[a + 2]! - at[b + 2]!) * slack; }
  let [wx, wy, wz] = [0, 0, 0];
  let [bx, by, bz, br] = [0, 0, 0, 0];
  let [left, calm, time] = [0, 0, 0];
  let awake = true;

  /** One step of fixed length. Returns the longest move of a point, squared. */
  const once = (): number => {
    time += STEP;
    const keep = Math.exp(-drag * STEP);
    // The wind comes in gusts, not the same everywhere.
    const push = STEP * STEP; const fall = gravity * push;
    for (let i = 0, k = 0; i < count; i++, k += 3) {
      if (!free[i]) continue;
      const x = at[k]!; const y = at[k + 1]!; const z = at[k + 2]!;
      const gust = wx || wy || wz ? (0.6 + 0.4 * Math.sin(time * 2.3 + x * 1.1 + z * 0.7 + y)) * push : 0;
      at[k] = x + (x - old[k]!) * keep + wx * gust; at[k + 1] = y + (y - old[k + 1]!) * keep + wy * gust - fall; at[k + 2] = z + (z - old[k + 2]!) * keep + wz * gust;
      old[k] = x; old[k + 1] = y; old[k + 2] = z;
    }
    for (let r = 0; r < rounds; r++) {
      for (let l = 0; l < long.length; l++) {
        const i = pairs[l * 2]!; const j = pairs[l * 2 + 1]!;
        const sum = free[i]! + free[j]!;
        if (!sum) continue;
        const a = i * 3; const b = j * 3;
        const dx = at[b]! - at[a]!; const dy = at[b + 1]! - at[a + 1]!; const dz = at[b + 2]! - at[a + 2]!;
        const far = Math.sqrt(dx * dx + dy * dy + dz * dz);
        // Threads pull but do not push.
        if (far <= long[l]! || far < 1e-6) continue;
        const k = (far - long[l]!) / far / sum;
        const p = k * free[i]!; const q = k * free[j]!;
        at[a] = at[a]! + dx * p; at[a + 1] = at[a + 1]! + dy * p; at[a + 2] = at[a + 2]! + dz * p;
        at[b] = at[b]! - dx * q; at[b + 1] = at[b + 1]! - dy * q; at[b + 2] = at[b + 2]! - dz * q;
      }
      if (br) for (let i = 0, k = 0; i < count; i++, k += 3) {
        if (!free[i]) continue;
        const dx = at[k]! - bx; const dy = at[k + 1]! - by; const dz = at[k + 2]! - bz;
        const far2 = dx * dx + dy * dy + dz * dz;
        if (far2 >= br * br || far2 < 1e-9) continue;
        const out = br / Math.sqrt(far2);
        at[k] = bx + dx * out; at[k + 1] = by + dy * out; at[k + 2] = bz + dz * out;
      }
    }
    let most = 0;
    for (let i = 0, k = 0; i < count; i++, k += 3) {
      if (at[k + 1]! < floor && free[i]) { at[k + 1] = floor; }
      const dx = at[k]! - old[k]!; const dy = at[k + 1]! - old[k + 1]!; const dz = at[k + 2]! - old[k + 2]!;
      most = Math.max(most, dx * dx + dy * dy + dz * dz);
    }
    return most;
  };
  return {
    /** Where each point is now: x, y, z. Always the same array. */ at,
    get awake() { return awake; },
    wake(): void { awake = true; calm = 0; },
    /** Meters per second squared, in gusts. While there is wind it does not sleep, so a net in light air is cheaper moved by its shader. */
    wind(x: number, y: number, z: number): void { if (x !== wx || y !== wy || z !== wz) { [wx, wy, wz] = [x, y, z]; awake = true; calm = 0; } },
    /** A solid ball that the cloth cannot go through; radius 0 takes it away. A ball that stays still lets the cloth sleep. */
    ball(x: number, y: number, z: number, r: number): void {
      if (r !== br || (r && (x - bx) ** 2 + (y - by) ** 2 + (z - bz) ** 2 > 1e-6)) { awake = true; calm = 0; }
      bx = x; by = y; bz = z; br = r;
    },
    /** Pushes what is within `r` of a point, in meters per second: a blow, or a pull on a pole. */
    poke(x: number, y: number, z: number, r: number, vx: number, vy: number, vz: number): void {
      for (let i = 0, k = 0; i < count; i++, k += 3) {
        if (!free[i]) continue;
        const near = 1 - Math.sqrt((at[k]! - x) ** 2 + (at[k + 1]! - y) ** 2 + (at[k + 2]! - z) ** 2) / r;
        if (near > 0) { old[k] = old[k]! - vx * near * STEP; old[k + 1] = old[k + 1]! - vy * near * STEP; old[k + 2] = old[k + 2]! - vz * near * STEP; }
      }
      awake = true; calm = 0;
    },
    /** `dt` in seconds. Returns true if the points moved, and then the buffer has to be sent again. */
    step(dt: number): boolean {
      if (!awake) return false;
      left = Math.min(left + dt, STEP * 4);
      let moved = false;
      while (left >= STEP) {
        left -= STEP; moved = true;
        calm = once() < STILL ? calm + 1 : 0;
        // Half a second without moving.
        if (calm > 30) { awake = false; left = 0; old.set(at); break; }
      }
      return moved;
    },
  };
}
export type Cloth = ReturnType<typeof cloth>;
