import { smooth } from './land.ts';
import { BIRD, CEILING, floorAt, fly, groundAt, SEND_EVERY, STEP, type FlyAct, type Flyer, type Input, type MapId, type Wings } from './vuelo.ts';

/** Places and rules of pajarosGMO. What the page needs to guess (how a bird flies, where each fish is) lives here, so both sides get the same answer. */

/** Fish that a bird can carry. */
export const CARRY = 3;
export const SCHOOLS = 7;
export const PER_SCHOOL = 4;
/** Points of each fish, and the prize for bringing three together. */
export const WORTH = { fish: 1, gold: 3, bonus: 2 };
/** Closer than this to a nest, the fish are delivered: meters to the sides, and up or down. */
export const NEST_R = 9;
export const NEST_H = 8;
/** Radius of the rock under a nest. */
export const PILLAR_R = 3.6;

export interface Nest { x: number; /** The nest itself, on top of the rock. */ y: number; z: number; /** Height of the ground under it. */ base: number }
/** Air that rises. It gets weaker toward the edge and toward `top`. */
export interface Thermal { x: number; z: number; r: number; base: number; top: number }
export interface Sites { nests: Nest[]; schools: { x: number; z: number }[]; thermals: Thermal[] }

const around = (x: number, z: number, r: number, sides = 8): [number, number][] => Array.from({ length: sides }, (_, i) => [x + Math.cos((i / sides) * 6.28318) * r, z + Math.sin((i / sides) * 6.28318) * r]);
const highest = (map: MapId, x: number, z: number, r: number) => { let top = floorAt(map, x, z); for (const f of [0.35, 0.7, 1]) for (const [px, pz] of around(x, z, r * f, 10)) top = Math.max(top, floorAt(map, px, pz)); return top; };

/** Fish live where the sea is deep enough; nests go in a circle, where the land is low. Always the same for each map. */
function build(map: MapId): Sites {
  const ponds: { x: number; z: number; good: number }[] = [];
  for (let x = -264; x <= 264; x += 12) for (let z = -264; z <= 264; z += 12) {
    const far = Math.hypot(x, z);
    if (far > 270 || groundAt(map, x, z) > -2.2 || around(x, z, 6).some(([a, b]) => groundAt(map, a, b) > -1.8) || around(x, z, 11, 12).some(([a, b]) => groundAt(map, a, b) > -1.2)) continue;
    // Open water is easier to skim than a hole between walls.
    ponds.push({ x, z, good: -Math.abs(far - 120) * 0.25 - highest(map, x, z, 34) * 1.5 });
  }
  const schools: Sites['schools'] = [];
  while (schools.length < SCHOOLS && ponds.length) {
    let [best, top] = [ponds[0]!, -Infinity];
    for (const p of ponds) { const near = Math.min(150, ...schools.map((s) => Math.hypot(s.x - p.x, s.z - p.z))); const score = p.good + near * 1.1; if (score > top) { top = score; best = p; } }
    schools.push({ x: best.x, z: best.z });
  }
  const nests = Array.from({ length: 6 }, (_, seat): Nest => {
    let best: Nest = { x: 0, y: 0, z: 0, base: 0 };
    let least = Infinity;
    for (let turn = -0.36; turn <= 0.37; turn += 0.09) for (let r = 140; r <= 270; r += 16) {
      const a = (seat / 6) * Math.PI * 2 + turn;
      const [x, z] = [Math.round(Math.sin(a) * r), Math.round(Math.cos(a) * r)];
      const fish = Math.min(...schools.map((s) => Math.hypot(s.x - x, s.z - z)));
      const y = Math.max(17, highest(map, x, z, 25) + 6);
      const cost = y * 0.8 + Math.max(0, y - 34) * 1.5 + Math.abs(fish - 75) * 0.4 + Math.abs(r - 200) * 0.05;
      if (fish > 30 && cost < least) { least = cost; best = { x, y, z, base: groundAt(map, x, z) }; }
    }
    return best;
  });
  // One in front of each nest, on the way back from the sea.
  const thermals = nests.map(({ x, y, z }): Thermal => {
    const home = Math.atan2(-x, -z);
    const [tx, tz] = [0, 0.35, -0.35, 0.7, -0.7].map((off) => [x + Math.sin(home + off) * 50, z + Math.cos(home + off) * 50] as const).sort((p, q) => floorAt(map, ...p) - floorAt(map, ...q))[0]!;
    const base = floorAt(map, tx, tz);
    return { x: tx, z: tz, r: 17, base, top: Math.min(CEILING - 20, Math.max(y, base) + 45) };
  });
  return { nests, schools, thermals };
}
const built = new Map<MapId, Sites>();
export const sitesOf = (map: MapId): Sites => { let s = built.get(map); if (!s) built.set(map, s = build(map)); return s; };

/** Meters per second that the air rises there. */
export function liftAt(map: MapId, x: number, y: number, z: number): number {
  let up = 0;
  for (const t of sitesOf(map).thermals) { const far = Math.hypot(x - t.x, z - t.z); if (far < t.r) up = Math.max(up, 10 * smooth(t.r, t.r * 0.45, far) * smooth(t.top, t.top - 22, y)); }
  return up;
}

/** Each fish weighs a little. `pace` is only for the computer. */
const load = (fish: number, pace: number): Wings => { const k = pace * (1 - fish * 0.06); return { ...BIRD, cruise: BIRD.cruise * k, top: BIRD.top * k, lift: BIRD.lift * (1 - fish * 0.07) }; };
const LOADS = [0, 1, 2, 3].map((n) => load(n, 1));
/** One step of a bird: the wings, the air and the rocks of the nests. true = it hit something. */
export function soar(k: Flyer, input: Input, map: MapId, fish: number, pace = 1): boolean {
  let hit = fly(k, input, pace === 1 ? LOADS[fish]! : load(fish, pace), map, liftAt(map, k.x, k.y, k.z));
  for (const n of sitesOf(map).nests) {
    if (k.y > n.y - 1.5) continue;
    const [dx, dz] = [k.x - n.x, k.z - n.z];
    const far = Math.hypot(dx, dz) || 0.01;
    if (far >= PILLAR_R + 1) continue;
    k.x = n.x + (dx / far) * (PILLAR_R + 1); k.z = n.z + (dz / far) * (PILLAR_R + 1); k.v = Math.max(BIRD.slow, k.v * 0.97);
    hit = true;
  }
  return hit;
}

/** Where a fish swims, `ms` into the match. The last one of each school is the golden one, which jumps out of the water. */
export function fishAt(map: MapId, school: number, i: number, ms: number): { x: number; y: number; z: number; /** Where it goes. */ a: number; /** Nose up. */ p: number } {
  const s = sitesOf(map).schools[school]!;
  const t = ms / 1000;
  if (i === PER_SCHOOL) {
    const a = t * 0.7 + school;
    const jump = (t * 0.42 + school * 0.31) % 1;
    const up = Math.max(0, Math.sin((jump / 0.45) * Math.PI)) * (jump < 0.45 ? 1 : 0);
    return { x: s.x + Math.cos(a) * 3.6, y: -0.35 + up * 3, z: s.z + Math.sin(a) * 3.6, a: Math.atan2(-Math.sin(a), Math.cos(a)), p: jump < 0.45 ? Math.cos((jump / 0.45) * Math.PI) * 1.1 : 0 };
  }
  const dir = school % 2 ? 1 : -1;
  const a = dir * t * 0.55 + (i / PER_SCHOOL) * 6.28318 + school;
  const r = 5.6 + Math.sin(t * 0.8 + i * 2.1) * 1.2;
  return { x: s.x + Math.cos(a) * r, y: -0.42 - 0.12 * Math.sin(t + i), z: s.z + Math.sin(a) * r, a: Math.atan2(-Math.sin(a) * dir, Math.cos(a) * dir), p: 0 };
}

/** What just happened: number, kind, who, the other one (or -1), and points or fish. */
export type News = [id: number, kind: 'pesca' | 'oro' | 'nido' | 'robo', who: number, from: number, many: number];
export interface PajarosView {
  me: number; nicks: string[]; map: MapId;
  /** Milliseconds of the match; below zero, the countdown. */ t: number; /** Milliseconds left. */ left: number;
  /** x, y, z, direction, nose, lean, speed, marks (1 flapping, 2 protected, 4 still at its nest), fish carried, golden ones among them, points, fish delivered. */
  b: [number, number, number, number, number, number, number, number, number, number, number, number][];
  /** Seats from first to last. */ order: number[];
  /** Number of the last input that the server has used, and the bird after it. null for who only watches. */
  mine: { ack: number; k: Flyer } | null;
  /** Fish in the sea, one bit each, and the golden ones, one bit for each school. */ fish: number; gold: number;
  news: News[]; over: boolean;
}
export { SEND_EVERY, STEP };
export type PajarosAct = FlyAct;
