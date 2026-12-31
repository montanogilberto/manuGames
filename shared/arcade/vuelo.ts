import { fbm, noise, smooth } from './land.ts';

/** Flying, shared by avionesGMO and pajarosGMO. The page and the server run the same `fly`, so each player sees their own answer at once. Meters, with the sea at height 0. */
export const STEP = 1 / 60;
/** Steps between one snapshot and the next. */
export const SEND_EVERY = 3;
export const SEATS = 6;
export const COUNTDOWN_MS = 4000;
/** The world is round: beyond this, the wind turns everyone back. */
export const WORLD_R = 480;
export const CEILING = 170;

export type MapId = 'islas' | 'canon' | 'glaciar';
export const MAPS: Record<MapId, string> = { islas: 'Islas', canon: 'Cañón', glaciar: 'Glaciar' };

/** Like Math.abs, without the sharp edge: ridges stay wide enough to be drawn. */
const fold = (v: number, soft: number) => Math.sqrt(v * v + soft * soft);
/** Height of the ground. Below 0 it is the bottom of the sea. */
export function groundAt(map: MapId, x: number, z: number): number {
  const far = Math.hypot(x, z);
  const rim = smooth(WORLD_R * 0.92, WORLD_R * 1.12, far);
  if (map === 'islas') {
    const shape = fbm(x / 170, z / 170, 4, 41) + 0.04;
    const peak = Math.max(0, 1 - fold(fbm(x / 120, z / 120, 2, 43), 0.07) * 2.4) ** 2;
    return -9 + smooth(-0.06, 0.13, shape) * 11.5 + smooth(0.08, 0.34, shape) * (18 + peak * 52) - rim * 30;
  }
  if (map === 'canon') {
    // A river between high tables of rock, in steps.
    const river = Math.abs(noise(x / 210 + fbm(x / 120, z / 120, 2, 52) * 0.5, z / 210, 51));
    const wall = smooth(0.09, 0.17, river) * 24 + smooth(0.2, 0.26, river) * 22 + smooth(0.34, 0.4, river) * 16;
    return -5 + smooth(0.03, 0.09, river) * 8 + wall + fbm(x / 40, z / 40, 3, 53) * 5 * smooth(0.09, 0.2, river) - rim * 12;
  }
  const ridge = Math.max(0, 1 - fold(fbm(x / 190, z / 190, 3, 62), 0.05) * 2.2);
  return -8 + smooth(0.28, 0.5, ridge) * 12 + ridge ** 3 * 78 + fbm(x / 45, z / 45, 3, 63) * 4 * smooth(0.4, 0.6, ridge) - rim * 14;
}
/** The highest of the ground and the sea. */
export const floorAt = (map: MapId, x: number, z: number): number => Math.max(0, groundAt(map, x, z));

export interface Flyer {
  x: number; y: number; z: number; /** Direction: 0 looks to +Z and grows to the left, like the karts. */ a: number; /** Nose up, in radians. */ p: number; /** Lean, only for the eyes. */ r: number;
  /** Meters per second. */ v: number; /** Strength left for `push`, from 0 to 1. */ charge: number; pushing: boolean; /** Seconds without control. */ spin: number;
}
/** Turn from -1 (left) to 1 (right), climb from -1 to 1, push (turbo, or flapping), and use (whatever the game says). */
export type Input = readonly [turn: number, climb: number, push: 0 | 1, use: 0 | 1];
export const IDLE: Input = [0, 0, 0, 0];

/** How something flies. */
export interface Wings {
  /** Speed that it goes back to, and the least and most. */ cruise: number; slow: number; top: number; /** Radians per second. */ turn: number; /** Steepest climb, in radians. */ steep: number;
  /** Speed won or lost by going down or up. */ fall: number; /** Meters per second that it sinks without pushing. */ sink: number; /** Meters per second that pushing lifts. */ lift: number;
  /** Speed that pushing adds per second. */ push: number; /** Charge spent and recovered per second. */ spend: number; rest: number; /** Closest that it can be to the sea and to the ground. */ skim: number;
}
export const PLANE: Wings = { cruise: 36, slow: 24, top: 60, turn: 1.25, steep: 0.95, fall: 11, sink: 0, lift: 0, push: 26, spend: 0.4, rest: 0.05, skim: 2 };
/** Birds have no engine: going down gives speed, and flapping gives height. */
export const BIRD: Wings = { cruise: 21, slow: 11, top: 44, turn: 1.75, steep: 1.1, fall: 17, sink: 1.6, lift: 6.5, push: 9, spend: 0.3, rest: 0.22, skim: 0.7 };

export const startFlyer = (x: number, y: number, z: number, a: number, wings: Wings): Flyer => ({ x, y, z, a, p: 0, r: 0, v: wings.cruise, charge: 1, pushing: false, spin: 0 });
export const turnTo = (from: number, to: number): number => { const d = (to - from) % (2 * Math.PI); return d > Math.PI ? d - 2 * Math.PI : d < -Math.PI ? d + 2 * Math.PI : d; };
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

/** One step. Changes `k` and says whether it hit the ground. `up` is the wind that rises there, in meters per second. */
export function fly(k: Flyer, [turn, climb, push]: Input, wings: Wings, map: MapId, up = 0): boolean {
  const free = k.spin <= 0;
  k.spin = Math.max(0, k.spin - STEP);
  k.pushing = free && push === 1 && k.charge > (k.pushing ? 0 : 0.12);
  k.charge = clamp(k.charge + (k.pushing ? -wings.spend : wings.rest) * STEP, 0, 1);
  const steer = free ? clamp(turn, -1, 1) : 0;
  k.a -= steer * wings.turn * STEP;
  k.r += (steer - k.r) * (1 - Math.exp(-6 * STEP));
  // Too slow, the nose falls.
  const nose = k.v < wings.slow * 1.05 ? Math.min(0, climb) - 0.25 : climb;
  k.p += ((free ? clamp(nose, -1, 1) * wings.steep : -0.25) - k.p) * (1 - Math.exp(-3.6 * STEP));
  k.v += ((wings.cruise - k.v) * (k.v > wings.cruise ? 0.35 : 0.7) - Math.sin(k.p) * wings.fall + (k.pushing ? wings.push : 0)) * STEP;
  k.v = clamp(k.v, wings.slow, wings.top);
  const flat = Math.cos(k.p) * k.v;
  k.x += Math.sin(k.a) * flat * STEP; k.z += Math.cos(k.a) * flat * STEP;
  k.y += (Math.sin(k.p) * k.v + (k.pushing ? wings.lift : -wings.sink) + up) * STEP;
  if (k.y > CEILING) { k.y = CEILING; k.p = Math.min(k.p, 0); }
  const far = Math.hypot(k.x, k.z);
  if (far > WORLD_R) {
    k.a += clamp(turnTo(k.a, Math.atan2(-k.x, -k.z)), -1, 1) * 2.4 * STEP;
    const over = Math.min(1, (far - WORLD_R) / 40); k.x -= (k.x / far) * over * k.v * STEP; k.z -= (k.z / far) * over * k.v * STEP;
  }
  const low = floorAt(map, k.x, k.z) + wings.skim;
  if (k.y >= low) return false;
  // Skimming is allowed; crashing into a slope turns it around and costs speed. The sea is always flat.
  const hard = low - k.y > 0.5 || k.p < -0.35;
  k.y = low; k.p = Math.max(k.p, hard ? 0.45 : 0);
  if (hard) k.v = Math.max(wings.slow, k.v * 0.965);
  return hard;
}

/** Steering toward a point, for the computer. It looks ahead so as not to hit the ground. */
export function pilot(k: Flyer, to: { x: number; y: number; z: number }, map: MapId, skim = 8): [turn: number, climb: number] {
  const flat = Math.hypot(to.x - k.x, to.z - k.z);
  const off = turnTo(k.a, Math.atan2(to.x - k.x, to.z - k.z));
  let climb = clamp(Math.atan2(to.y - k.y, Math.max(1, flat)) * 1.6, -1, 1);
  for (const t of [0.5, 1.1, 1.8]) {
    const d = k.v * t;
    if (flat < d) break;
    const need = floorAt(map, k.x + Math.sin(k.a) * d, k.z + Math.cos(k.a) * d) + skim - k.y;
    if (need > 0) climb = Math.max(climb, clamp((need / d) * 2.2, 0.2, 1));
  }
  return [clamp(-off * 2.2, -1, 1), climb];
}
/** Several steps travel together, as in kartGMO. `n` is the number of the last one. */
export type FlyAct = { n: number; i: Input[] };
