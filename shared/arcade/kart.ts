import { sideGrip } from './tires.ts';

/** Tracks of every racing game, and driving of kartGMO. The page and the server run the same `drive`, so each player sees their own kart answer at once. */
export const STEP = 1 / 60;
/** Steps between one snapshot and the next. */
export const SEND_EVERY = 3;
export const SEATS = 6;
export const COUNTDOWN_MS = 4000;
/** Meters between the points of the center line. */
export const GAP = 2;
/** Grass between the road and the wall. */
export const SHOULDER = 5;

/** The three kinds of land. Several tracks share one, with its light and its plants. */
export type Biome = 'costa' | 'desierto' | 'nieve';
export interface Track {
  id: string; name: string; land: Biome; /** There is sea to the west of it. */ water: boolean; /** Ramps, for the games that jump. */ ramps: { i: number; lat: number }[]; half: number; n: number; x: number[]; z: number[]; /** Direction of the road at each point. */ a: number[];
  pads: { i: number; lat: number }[]; boxes: { x: number; z: number }[];
}

/** To add a track, add it here and in the settings of the games that use it (protocol.ts). With `water`, no road goes west of x = -5. */
const SHAPES: Record<string, { name: string; land: Biome; water?: boolean; ramps?: [number, number][]; half: number; points: [number, number][]; pads: [number, number][]; boxes: number[] }> = {
  costa: { name: 'Costa', land: 'costa', water: true, half: 8, points: [[0, 0], [0, 60], [10, 115], [60, 135], [110, 110], [105, 60], [70, 30], [75, -15], [115, -50], [90, -95], [35, -90], [5, -50]], pads: [[.09, 0], [.47, -3], [.86, 2]], boxes: [.16, .42, .66, .92] },
  desierto: { name: 'Desierto', land: 'desierto', half: 7.5, points: [[0, 0], [0, 80], [-35, 120], [-85, 105], [-80, 55], [-125, 30], [-175, 60], [-205, 15], [-180, -45], [-120, -40], [-85, -85], [-30, -75], [0, -40]], pads: [[.07, 0], [.36, 3], [.62, -3], [.9, 0]], boxes: [.13, .33, .55, .78] },
  nieve: { name: 'Nieve', land: 'nieve', half: 7, points: [[0, 0], [0, 55], [40, 85], [35, 135], [80, 165], [130, 140], [125, 90], [165, 60], [160, 5], [115, -10], [95, 30], [55, 15], [50, -35], [15, -50]], pads: [[.06, 0], [.4, 2], [.7, -2]], boxes: [.12, .34, .52, .8] },
  bahia: { name: 'Bahía', land: 'costa', water: true, half: 8, points: [[0, 0], [0, 70], [15, 130], [70, 155], [120, 130], [118, 80], [160, 50], [205, 70], [240, 30], [215, -35], [160, -40], [120, -85], [60, -95], [15, -60]], pads: [[.2, 2], [.55, -2], [.93, 0]], boxes: [.1, .33, .6, .84], ramps: [[.074, 0], [.312, -2], [.436, 2], [.722, 0]] },
  canon: { name: 'Cañón', land: 'desierto', water: true, half: 8, points: [[0, 0], [0, 80], [20, 140], [75, 165], [112, 122], [80, 75], [105, 28], [158, 50], [175, 115], [225, 130], [250, 70], [215, 5], [150, -25], [120, -75], [50, -80], [10, -45]], pads: [[.12, 0], [.5, 3], [.8, -3]], boxes: [.17, .4, .58, .9], ramps: [[.04, 0], [.275, 2], [.451, 0], [.719, -2]] },
  fiordo: { name: 'Fiordo', land: 'nieve', water: true, half: 7.5, points: [[0, 0], [0, 65], [35, 110], [95, 115], [128, 72], [95, 28], [125, -15], [172, 15], [190, 70], [235, 55], [240, -15], [190, -60], [120, -72], [75, -105], [25, -75]], pads: [[.16, -2], [.52, 2]], boxes: [.09, .36, .64, .88], ramps: [[.05, 0], [.271, 2], [.454, -2], [.733, 0]] },
};
export const TRACK_NAMES: Record<string, string> = Object.fromEntries(Object.entries(SHAPES).map(([id, { name }]) => [id, name]));

export const mod = (v: number, n: number) => ((v % n) + n) % n;
export const turnTo = (from: number, to: number): number => mod(to - from + Math.PI, 2 * Math.PI) - Math.PI;

function build(id: string): Track {
  const { name, land, water = false, ramps = [], half, points, pads, boxes } = SHAPES[id]!;
  const dense: [number, number][] = [];
  points.forEach((p1, i) => {
    const at = (k: number) => points[mod(i + k, points.length)]!;
    const [p0, p2, p3] = [at(-1), at(1), at(2)];
    for (let s = 0; s < 60; s++) {
      const t = s / 60;
      const mix = (k: 0 | 1) => 0.5 * (2 * p1[k] + (p2[k] - p0[k]) * t + (2 * p0[k] - 5 * p1[k] + 4 * p2[k] - p3[k]) * t * t + (3 * p1[k] - p0[k] - 3 * p2[k] + p3[k]) * t * t * t);
      dense.push([mix(0), mix(1)]);
    }
  });
  // The same distance between every two points.
  const lengths = dense.map((p, i) => { const q = dense[(i + 1) % dense.length]!; return Math.hypot(q[0] - p[0], q[1] - p[1]); });
  const total = lengths.reduce((a, b) => a + b, 0);
  const n = Math.round(total / GAP);
  const x: number[] = [];
  const z: number[] = [];
  let k = 0;
  let before = 0;
  for (let i = 0; i < n; i++) {
    const want = (i * total) / n;
    while (before + lengths[k]! < want) before += lengths[k++]!;
    const f = (want - before) / lengths[k]!;
    const [p, q] = [dense[k]!, dense[(k + 1) % dense.length]!];
    x.push(p[0] + (q[0] - p[0]) * f); z.push(p[1] + (q[1] - p[1]) * f);
  }
  const a = x.map((_, i) => Math.atan2(x[(i + 1) % n]! - x[mod(i - 1, n)]!, z[(i + 1) % n]! - z[mod(i - 1, n)]!));
  const track: Track = { id, name, land, water, ramps: ramps.map(([f, lat]) => ({ i: Math.round(f * n), lat })), half, n, x, z, a, pads: pads.map(([f, lat]) => ({ i: Math.round(f * n), lat })), boxes: [] };
  track.boxes = boxes.flatMap((f) => [-0.6, -0.2, 0.2, 0.6].map((s) => spot(track, Math.round(f * n), s * half)));
  return track;
}
/** A place of the road: `lat` meters to the right of its center. */
export function spot(track: Track, i: number, lat: number): { x: number; z: number } {
  const k = mod(Math.round(i), track.n);
  return { x: track.x[k]! - Math.cos(track.a[k]!) * lat, z: track.z[k]! + Math.sin(track.a[k]!) * lat };
}
const built = new Map<string, Track>();
export const trackOf = (id: string): Track => { let t = built.get(id); if (!t) built.set(id, t = build(id)); return t; };

/** `doble` is what is left of a `triple` after its first use. */
export type Item = 'turbo' | 'aguacate' | 'trompo' | 'escudo' | 'rayo' | 'triple' | 'doble' | 'super' | 'cambio' | 'pastel' | 'globo';
/** What comes out of the boxes. Whoever goes in front gets something to defend with; whoever is behind, something to come back with. */
export const ITEMS: Record<'front' | 'middle' | 'back', readonly Item[]> = {
  front: ['aguacate', 'escudo', 'aguacate', 'turbo', 'escudo'],
  middle: ['turbo', 'trompo', 'escudo', 'pastel', 'triple', 'globo', 'cambio'],
  back: ['triple', 'rayo', 'super', 'pastel', 'cambio', 'globo', 'super'],
};
/** Seconds that a shield lasts, and that a lightning slows. */
export const SHIELD = 9;
export const SLOWED = 1.8;
/** Seconds of super speed: nothing stops it, not even the grass. */
export const RUSH = 3.5;
/** Seconds until a water balloon bursts, and meters that it reaches. */
export const FUSE = 1.1;
export const BLAST = 7;
export interface Kart {
  x: number; z: number; a: number; vx: number; vz: number;
  /** Nearest point of the center line, and distance driven in points. */ at: number; run: number; /** Meters from the center, to the right. */ lat: number;
  /** Seconds left of each. */ boost: number; spin: number; shield: number; slow: number; rush: number;
  /** Seconds of the current drift; its side is the sign. */ drift: number;
  item: Item | ''; held: boolean;
  /** Top speed of the computer's karts, 1 for people. */ top: number;
}
/** Steering from -1 (left) to 1 (right), then gas, brake or drift, and item. */
export type Input = readonly [steer: number, gas: 0 | 1, brake: 0 | 1, use: 0 | 1];
export const IDLE: Input = [0, 0, 0, 0];

export function gridKart(track: Track, place: number, top = 1): Kart {
  // `run` starts below zero: the line is in front of everyone.
  const back = -4 - place * 2;
  const { x, z } = spot(track, back, place % 2 ? 3 : -3);
  const at = mod(back, track.n);
  return { x, z, a: track.a[at]!, vx: 0, vz: 0, at, run: back, lat: place % 2 ? 3 : -3, boost: 0, spin: 0, shield: 0, slow: 0, rush: 0, drift: 0, item: '', held: false, top };
}

const MAX = 29;
/** One step. Changes `k`, and returns the item that was thrown, for the server to put it on the road. */
export function drive(k: Kart, [steer, gas, brake, use]: Input, track: Track): Item | '' {
  let thrown: Item | '' = '';
  const free = k.spin <= 0;
  if (use && !k.held && k.item && free) {
    const { item } = k;
    k.item = item === 'triple' ? 'doble' : item === 'doble' ? 'turbo' : '';
    if (item === 'escudo') k.shield = SHIELD; else if (item === 'super') { k.rush = RUSH; k.slow = 0; } else if (item === 'turbo' || item === 'triple' || item === 'doble') k.boost = 1.6; else thrown = item;
  }
  k.held = use === 1;
  k.boost = Math.max(0, k.boost - STEP);
  k.spin = Math.max(0, k.spin - STEP);
  k.shield = Math.max(0, k.shield - STEP);
  k.slow = Math.max(0, k.slow - STEP);
  k.rush = Math.max(0, k.rush - STEP);

  const [fx, fz] = [Math.sin(k.a), Math.cos(k.a)];
  let ahead = k.vx * fx + k.vz * fz;
  let side = k.vx * -fz + k.vz * fx; // to the right
  const grass = Math.abs(k.lat) > track.half;
  const max = (k.rush > 0 ? 47 : k.slow > 0 ? (grass ? 11 : 17) : k.boost > 0 ? 41 : grass ? 13 : MAX) * k.top;
  const drifting = free && brake === 1 && Math.abs(steer) > 0.3 && ahead > 14;
  if (drifting) {
    // Changing sides starts again.
    k.drift = Math.sign(k.drift) === Math.sign(steer) ? k.drift + Math.sign(steer) * STEP : Math.sign(steer) * STEP;
  } else {
    if (Math.abs(k.drift) > 0.7 && free) k.boost = Math.max(k.boost, Math.abs(k.drift) > 1.5 ? 1.1 : 0.6);
    k.drift = 0;
  }
  if (!free) ahead *= 1 - 2.2 * STEP;
  else if (brake && !drifting) ahead = Math.max(-8, ahead - 38 * STEP);
  else if (k.rush > 0) ahead += 60 * STEP;
  else if (k.boost > 0 && k.slow <= 0) ahead += 45 * STEP;
  else if (gas && ahead < max) ahead += (ahead < 12 ? 22 : 13) * STEP;
  else if (!gas) ahead *= 1 - 0.9 * STEP;
  if (ahead > max) ahead = Math.max(max, ahead - 40 * STEP);
  side *= Math.exp(-sideGrip(side, drifting, grass) * STEP);

  // Against a wall there is no speed, but it must still be possible to turn and leave.
  const grip = Math.min(1, Math.max(Math.abs(ahead) / 9, gas || brake ? 0.5 : 0));
  if (free) k.a -= steer * (ahead < -1 ? -1 : 1) * (drifting ? 2.35 : k.rush > 0 ? 2.2 : 1.75) * grip * STEP;
  // The speed keeps its direction while the kart turns: that is what makes it slide.
  k.vx = fx * ahead - fz * side;
  k.vz = fz * ahead + fx * side;
  k.x += k.vx * STEP;
  k.z += k.vz * STEP;
  settle(k, track);
  // Sliding along a wall, the kart is led back to the direction of the road.
  if (free && ahead > 0 && Math.abs(k.lat) >= track.half + SHOULDER - 1.05) {
    const off = turnTo(k.a, track.a[k.at]!);
    if (Math.abs(off) < 2) k.a += Math.max(-2 * STEP, Math.min(2 * STEP, off));
  }
  for (const pad of track.pads) if (Math.abs(mod(k.at - pad.i + 2, track.n) - 2) <= 1 && Math.abs(k.lat - pad.lat) < 2.4) k.boost = Math.max(k.boost, 0.9);
  return thrown;
}

/** Finds the nearest point of the road, counts the distance and keeps the kart inside the walls. */
export type Rolling = Pick<Kart, 'x' | 'z' | 'vx' | 'vz' | 'at' | 'run' | 'lat'>;
export function settle(k: Rolling, track: Track): void {
  let best = 0;
  let near = Infinity;
  for (let d = -5; d <= 5; d++) {
    const i = mod(k.at + d, track.n);
    const far = (k.x - track.x[i]!) ** 2 + (k.z - track.z[i]!) ** 2;
    if (far < near) { near = far; best = d; }
  }
  k.at = mod(k.at + best, track.n);
  k.run += best;
  const [rx, rz] = [-Math.cos(track.a[k.at]!), Math.sin(track.a[k.at]!)];
  k.lat = (k.x - track.x[k.at]!) * rx + (k.z - track.z[k.at]!) * rz;
  const wall = track.half + SHOULDER - 1;
  if (Math.abs(k.lat) > wall) {
    const over = k.lat - Math.sign(k.lat) * wall;
    k.x -= rx * over; k.z -= rz * over; k.lat -= over;
    const out = k.vx * rx + k.vz * rz;
    if (out * Math.sign(k.lat) > 0) { k.vx -= rx * out * 1.3; k.vz -= rz * out * 1.3; }
    k.vx *= 0.995; k.vz *= 0.995;
  }
}

export interface KartView {
  me: number; nicks: string[]; track: string; laps: number;
  /** Milliseconds of the race; below zero, the countdown. */ t: number;
  /** x, z, angle, speed, marks (1 boost, 2 spin, 4 drift, 8 finished, 16 shield, 32 struck by lightning, 64 super speed), points driven. */
  k: [number, number, number, number, number, number][];
  /** Seats from first to last. */ order: number[];
  /** Number of the last input that the server has used, and the kart after it. null for who only watches. */
  mine: { ack: number; kart: Kart; /** Position in milliseconds, or null. */ done: number | null } | null;
  /** Boxes that can be taken now, one bit each. */ boxes: number;
  /** id, x, z. */ traps: [number, number, number][]; tops: [number, number, number][];
  /** The last lightning: its number, and who threw it. */ bolt: [number, number] | null;
  /** The last change of places: its number, who asked for it, and with whom. */ swap: [number, number, number] | null;
  /** id, x, z, and the seat that threw it. */ pies: [number, number, number, number][]; balloons: [number, number, number, number][];
  over: boolean;
}
/** Several steps travel together. `n` is the number of the last one. */
export type KartAct = { n: number; i: Input[] };
