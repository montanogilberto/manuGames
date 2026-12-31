import { fly, floorAt, PLANE, startFlyer, STEP, type Flyer, type Input, type MapId, type Wings } from './vuelo.ts';

/** Rules of avionesGMO that the page and the server share: the rings, and what one step does to a plane. */
export type Play = 'carrera' | 'combate';
/** Inner radius of the rings, and how much more still counts. */
export const RING_R = 11;
export const KIND = 1.5;
/** Air that there must be under a ring. */
const CLEAR = 4;
/** Meters behind the first ring where the race starts. */
const BACK = 52;

/** `a` is the direction in which it is crossed, as in `Flyer`. */
export interface Ring { x: number; y: number; z: number; a: number }
export interface Route { map: MapId; rings: Ring[]; /** Meters of one lap. */ long: number }

/** x and z of a closed curve, and meters to add to the least height. */
const SHAPES: Record<MapId, { count: number; points: [x: number, z: number, more: number][] }> = {
  // Out over the lagoon, around the peak, through the bay and back over the ridge.
  islas: { count: 14, points: [[-115, -60, 2], [-110, -190, 6], [-20, -262, 14], [80, -190, 4], [175, -130, 0], [262, -62, 8], [205, 40, 2], [210, 125, 0], [90, 190, 3], [-20, 190, 0], [-110, 80, 6]] },
  // Down the right river, up the left one, and over the high table to dive again.
  canon: { count: 14, points: [[186, -90, 0], [188, 0, 0], [196, 80, 0], [216, 170, 0], [190, 262, 0], [115, 298, 0], [30, 300, 0], [-60, 195, 0], [-104, 110, 0], [-108, 5, 0], [-120, -110, 4], [-60, -200, 0], [60, -215, 6], [150, -175, 4]] },
  // From lake to lake, over the ridges that separate them.
  glaciar: { count: 14, points: [[-105, -40, 0], [-190, -110, 0], [-150, -205, 0], [-55, -170, 5], [30, -185, 0], [75, -95, 0], [150, -25, 0], [225, 75, 0], [140, 165, 0], [45, 215, 0], [-55, 180, 0], [-125, 110, 0], [-115, 30, 0]] },
};

/** The least height for the center of a ring that has clear air all around. */
function least(map: MapId, x: number, z: number, a: number): number {
  let y = 0;
  for (let along = -9; along <= 9; along += 3) for (let s = -RING_R - 1; s <= RING_R + 1; s += 1) {
    const under = Math.sqrt(Math.max(0, (RING_R + 1) ** 2 - s * s));
    y = Math.max(y, floorAt(map, x - Math.cos(a) * s + Math.sin(a) * along, z + Math.sin(a) * s + Math.cos(a) * along) + under + CLEAR);
  }
  return y;
}
function build(map: MapId): Route {
  const { count, points } = SHAPES[map];
  const dense: [number, number, number][] = [];
  const at = (i: number) => points[(i + points.length) % points.length]!;
  points.forEach((p1, i) => {
    const [p0, p2, p3] = [at(i - 1), at(i + 1), at(i + 2)];
    for (let s = 0; s < 40; s++) {
      const t = s / 40;
      const mix = (k: 0 | 1 | 2) => 0.5 * (2 * p1[k] + (p2[k] - p0[k]) * t + (2 * p0[k] - 5 * p1[k] + 4 * p2[k] - p3[k]) * t * t + (3 * p1[k] - p0[k] - 3 * p2[k] + p3[k]) * t * t * t);
      dense.push([mix(0), mix(1), Math.max(0, mix(2))]);
    }
  });
  const steps = dense.map((p, i) => { const q = dense[(i + 1) % dense.length]!; return Math.hypot(q[0] - p[0], q[1] - p[1]); });
  const long = steps.reduce((a, b) => a + b, 0);
  const rings: Ring[] = [];
  let [k, before] = [0, 0];
  for (let i = 0; i < count; i++) {
    const want = (i * long) / count;
    while (before + steps[k]! < want) before += steps[k++]!;
    const [x, z, more] = dense[k]!;
    const [p, q] = [dense[(k - 4 + dense.length) % dense.length]!, dense[(k + 4) % dense.length]!];
    const a = Math.atan2(q[0] - p[0], q[1] - p[1]);
    // It moves a little to the sides, to where the ground is lower: valleys and passes.
    let best: Ring = { x, z, a, y: Infinity };
    let cost = Infinity;
    for (const s of [0, 5, -5, 10, -10, 15, -15, 20, -20]) {
      const [rx, rz] = [x - Math.cos(a) * s, z + Math.sin(a) * s];
      const y = least(map, rx, rz, a);
      if (y + Math.abs(s) * 0.3 < cost) { cost = y + Math.abs(s) * 0.3; best = { x: rx, z: rz, a, y: y + more }; }
    }
    rings.push(best);
  }
  for (let turn = 0; turn < 3; turn++) for (let i = count - 1; i >= 0; i--) {
    const [r, next] = [rings[i]!, rings[(i + 1) % count]!];
    // No climb is too steep, and a straight flight from one to the next has clear air: the lower of the two goes up.
    r.y = Math.max(r.y, next.y - Math.hypot(next.x - r.x, next.z - r.z) * 0.32);
    for (let t = 0.05; t < 1; t += 0.05) {
      const lack = floorAt(map, r.x + (next.x - r.x) * t, r.z + (next.z - r.z) * t) + 6 - (r.y + (next.y - r.y) * t);
      if (lack > 0) if (r.y < next.y) r.y += lack / (1 - t * 0.6); else next.y += lack / (0.4 + t * 0.6);
    }
  }
  return { map, rings, long };
}
const built = new Map<MapId, Route>();
export const routeOf = (map: MapId): Route => { let r = built.get(map); if (!r) built.set(map, r = build(map)); return r; };

export interface Plane extends Flyer {
  /** Rings crossed since the start, and the last one, for the ones of the combat. */ rings: number; last: number;
  /** What is left before spinning, from 0 to 1. Only in the combat. */ energy: number;
  /** Seconds left of: paint on the wings, protection, and waiting to shoot again. */ slow: number; shield: number; cool: number;
}
const plane = (x: number, y: number, z: number, a: number): Plane => ({ ...startFlyer(x, y, z, a, PLANE), charge: 0.6, rings: 0, last: -1, energy: 1, slow: 0, shield: 0, cool: 0 });
/** Two rows of three in front of the first ring, or a wide circle that looks inward. */
export function startPlane(route: Route, play: Play, place: number, seats: number): Plane {
  const { map } = route;
  if (play === 'combate') {
    const a = (place / seats) * Math.PI * 2;
    const [x, z] = [Math.sin(a) * 170, Math.cos(a) * 170];
    return plane(x, Math.max(45, floorAt(map, x, z) + 30), z, a + Math.PI);
  }
  const r = route.rings[0]!;
  const [back, side] = [BACK + Math.floor(place / 3) * 13, ((place % 3) - 1) * 11];
  const [x, z] = [r.x - Math.sin(r.a) * back - Math.cos(r.a) * side, r.z - Math.cos(r.a) * back + Math.sin(r.a) * side];
  return plane(x, Math.max(r.y, floorAt(map, x, z) + 8), z, r.a);
}

/** Whether this way goes through the ring, from any of its two sides. */
export function crosses(r: Ring, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): boolean {
  const [nx, nz] = [Math.sin(r.a), Math.cos(r.a)];
  const [d0, d1] = [(x0 - r.x) * nx + (z0 - r.z) * nz, (x1 - r.x) * nx + (z1 - r.z) * nz];
  if (d0 === d1 || d0 * d1 > 0) return false;
  const t = d0 / (d0 - d1);
  return Math.hypot(x0 + (x1 - x0) * t - r.x, y0 + (y1 - y0) * t - r.y, z0 + (z1 - z0) * t - r.z) <= RING_R + KIND;
}

/** Seconds between shots, how far they go, and how much of the energy each one takes. */
export const COOL = 0.42;
export const RANGE = 150;
export const HURT = 0.26;
/** What a step did, as bits. */
export const [CRASHED, SHOT, RINGED] = [1, 2, 4];
/** One step of a plane. The page runs it too, so everything that depends only on its own player is here. */
export function advance(k: Plane, [turn, climb, push, use]: Input, { map, rings }: Route, play: Play, wings: Wings = PLANE): number {
  const { x, y, z } = k;
  let did = 0;
  k.slow = Math.max(0, k.slow - STEP); k.shield = Math.max(0, k.shield - STEP); k.cool = Math.max(0, k.cool - STEP);
  if (play === 'combate') k.energy = Math.min(1, k.energy + 0.03 * STEP);
  if (fly(k, [turn, climb, k.slow > 0 ? 0 : push, use], wings, map)) did |= CRASHED;
  // Wet paint weighs.
  if (k.slow > 0 && k.v > 27) k.v = Math.max(27, k.v - 42 * STEP);
  if (use && k.cool <= 0 && k.spin <= 0) { k.cool = COOL; did |= SHOT; }
  if (play === 'carrera') {
    if (crosses(rings[k.rings % rings.length]!, x, y, z, k.x, k.y, k.z)) { k.rings++; k.charge = Math.min(1, k.charge + 0.34); did |= RINGED; }
  } else {
    // In the combat any ring gives strength, but not the same one twice in a row.
    const i = rings.findIndex((r, i) => i !== k.last && Math.abs(r.x - k.x) < 20 && Math.abs(r.z - k.z) < 20 && crosses(r, x, y, z, k.x, k.y, k.z));
    if (i >= 0) { k.last = i; k.rings++; k.charge = Math.min(1, k.charge + 0.5); k.energy = Math.min(1, k.energy + 0.4); did |= RINGED; }
  }
  return did;
}

/** How well a plane is aimed at a place: below 1 the paint reaches it. The page uses it for the sight and the server to decide. */
export function aim(k: { x: number; y: number; z: number; a: number; p: number }, to: { x: number; y: number; z: number }): number {
  const [dx, dy, dz] = [to.x - k.x, to.y - k.y, to.z - k.z];
  const far = Math.hypot(dx, dy, dz);
  if (far > RANGE || far < 0.5) return Infinity;
  const flat = Math.cos(k.p);
  const ahead = dx * Math.sin(k.a) * flat + dy * Math.sin(k.p) + dz * Math.cos(k.a) * flat;
  if (ahead <= 0) return Infinity;
  // A cone, wider from the nose on: near ones do not need so much aim.
  return Math.sqrt(Math.max(0, far * far - ahead * ahead)) / (4 + ahead * 0.13);
}
/** How far along the race it is, in rings. */
export const progress = (k: Plane, { rings, long }: Route): number => { const r = rings[k.rings % rings.length]!; return k.rings + 1 - Math.min(1, Math.hypot(r.x - k.x, r.y - k.y, r.z - k.z) / (long / rings.length) / 2); };

export interface AvionesView {
  me: number; nicks: string[]; map: MapId; play: Play; laps: number;
  /** Milliseconds of the match; below zero, the countdown. */ t: number; /** Milliseconds that it lasts. Only in the combat. */ long: number;
  /** x, y, z, direction, nose, lean, speed, marks (1 turbo, 2 spin, 4 painted, 8 finished, 16 protected), rings or points. */
  p: [number, number, number, number, number, number, number, number, number][];
  /** Seats from first to last. */ order: number[];
  /** Number of the last input that the server has used, and the plane after it. null for who only watches. */
  mine: { ack: number; plane: Plane; /** Position in milliseconds, or null. */ done: number | null } | null;
  /** The last shots: id, who, to whom (or -1), and 1 if it made them spin. */ shots: [number, number, number, 0 | 1][];
  over: boolean;
}
