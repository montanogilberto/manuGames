import { smooth } from './land.ts';

/** The park of patinetaGMO and how a skateboard moves in it. The page and the server run the same `skate`. */
export const STEP = 1 / 60;
export const SEND_EVERY = 3;
export const SKATERS = 6;
export const START_MS = 4000;
/** Half of each side of the park, which has a quarter pipe all around. */
export const PARK = { x: 32, z: 21, pipe: 5, lip: 2.4 } as const;

interface Hump { x: number; z: number; /** Half of the flat part. */ w: number; d: number; h: number; /** Length of its slopes to the sides and to the front. */ sx: number; sz: number }
export interface Rail { x0: number; z0: number; x1: number; z1: number; h: number }
/** Each place of the game is one of these. To add a park, add it here and in the settings (protocol.ts). */
export const PARKS: Record<string, { name: string; humps: Hump[]; rails: Rail[]; stars: [number, number][] }> = {
  playa: {
    name: 'Playa',
    humps: [{ x: 0, z: 0, w: 3, d: 2.6, h: 1.3, sx: 4, sz: 1.6 }, { x: -17, z: 8, w: 0.5, d: 3, h: 0.9, sx: 3, sz: 1.2 }, { x: 17, z: -8, w: 0.5, d: 3, h: 0.9, sx: 3, sz: 1.2 }],
    rails: [{ x0: -4, z0: 0, x1: 4, z1: 0, h: 1.85 }, { x0: -12, z0: -9, x1: 2, z1: -9, h: 0.6 }, { x0: -2, z0: 10, x1: 12, z1: 10, h: 0.6 }, { x0: 20, z0: 2, x1: 20, z1: 12, h: 0.6 }],
    stars: [[0, 5.5], [-17, 8], [17, -8], [-24, -14], [24, 14], [-5, -12], [8, 14]],
  },
  oasis: {
    name: 'Oasis',
    humps: [{ x: -13, z: 0, w: 1.4, d: 7, h: 1.5, sx: 4, sz: 1.6 }, { x: 13, z: 0, w: 1.4, d: 7, h: 1.5, sx: 4, sz: 1.6 }, { x: 0, z: 0, w: 1.6, d: 1.6, h: 0.8, sx: 2.6, sz: 2.6 }],
    rails: [{ x0: -13, z0: -7, x1: -13, z1: 7, h: 2.05 }, { x0: 13, z0: -7, x1: 13, z1: 7, h: 2.05 }, { x0: -7, z0: 11, x1: 7, z1: 11, h: 0.6 }, { x0: -7, z0: -11, x1: 7, z1: -11, h: 0.6 }],
    stars: [[0, 0], [-13, 10], [13, -10], [-24, 0], [24, 0], [0, 14], [0, -14]],
  },
  hielo: {
    name: 'Hielo',
    humps: [{ x: 0, z: 0, w: 9, d: 0.6, h: 1.1, sx: 3, sz: 3 }, { x: -20, z: -6, w: 1, d: 1, h: 1.2, sx: 3, sz: 3 }, { x: 20, z: 6, w: 1, d: 1, h: 1.2, sx: 3, sz: 3 }, { x: 20, z: -9, w: 1, d: 1, h: 0.8, sx: 2.6, sz: 2.6 }, { x: -20, z: 9, w: 1, d: 1, h: 0.8, sx: 2.6, sz: 2.6 }],
    rails: [{ x0: -9, z0: 0, x1: 9, z1: 0, h: 1.65 }, { x0: -14, z0: 11, x1: 8, z1: 8, h: 0.6 }, { x0: -8, z0: -8, x1: 14, z1: -11, h: 0.6 }],
    stars: [[-20, -6], [20, 6], [0, 6], [0, -6], [-26, 14], [26, -14], [12, 0]],
  },
};
export type Park = (typeof PARKS)[string];

const slope = (far: number, flat: number, long: number) => { const t = Math.max(0, Math.min(1, (flat + long - Math.abs(far)) / long)); return t; };
/** Height of the concrete. */
export function ground(park: Park, x: number, z: number): number {
  let y = 0;
  for (const h of park.humps) y = Math.max(y, h.h * smooth(0, 1, slope(x - h.x, h.w, h.sx)) * smooth(0, 1, slope(z - h.z, h.d, h.sz)));
  const edge = Math.min(PARK.x - Math.abs(x), PARK.z - Math.abs(z));
  if (edge < PARK.pipe) y = Math.max(y, PARK.lip * Math.min(1, 1 - edge / PARK.pipe) ** 2);
  return y;
}

export interface Skater {
  x: number; z: number; y: number; /** Where it goes. */ a: number; v: number; vy: number; air: boolean;
  /** Radians turned in this jump, and seconds left of the flip of the board. */ turned: number; trick: number;
  /** Number of the rail, from 1, and which way it goes. */ rail: number; way: number;
  /** It left the edge of the park and comes back to it. */ pipe: boolean;
  fall: number; held: number;
  /** Points not kept yet, by how much they multiply, and seconds left to go on. */ chain: number; times: number; hold: number;
  score: number; best: number; tricks: number; falls: number;
  speed: number; turn: number; power: number;
}
/** Steering, push, jump, and flip of the board. */
export type SkateInput = readonly [steer: number, push: 0 | 1, jump: 0 | 1, flip: 0 | 1];
export const STILL: SkateInput = [0, 0, 0, 0];
export const MOST_TIMES = 10;
export const FLIP_S = 0.42;

export function newSkater(place: number, [speed, turn, power]: readonly [number, number, number] = [1, 1, 1]): Skater {
  return { x: -20 + place * 8, z: 15.5, y: 0, a: Math.PI, v: 0, vy: 0, air: false, turned: 0, trick: 0, rail: 0, way: 1, pipe: false, fall: 0, held: 0, chain: 0, times: 0, hold: 0, score: 0, best: 0, tricks: 0, falls: 0, speed, turn, power };
}
/** Keeps the points of the tricks in a row. */
export function bank(s: Skater): void { const won = Math.round(s.chain) * s.times; s.score += won; s.best = Math.max(s.best, won); s.chain = s.times = s.hold = 0; }
export function earn(s: Skater, points: number): void { s.chain += points; s.times = Math.min(MOST_TIMES, s.times + 1); s.hold = 1.5; s.tricks++; }
function drop(s: Skater): void { s.fall = 1.1; s.falls++; s.v = 0; s.vy = 0; s.air = false; s.pipe = false; s.rail = 0; s.trick = 0; s.turned = 0; s.chain = s.times = s.hold = 0; }

const along = (r: Rail, x: number, z: number) => { const [dx, dz] = [r.x1 - r.x0, r.z1 - r.z0]; const long = Math.hypot(dx, dz); const t = ((x - r.x0) * dx + (z - r.z0) * dz) / long; const k = Math.max(0, Math.min(long, t)); return { long, t, ux: dx / long, uz: dz / long, far: Math.hypot(r.x0 + (dx / long) * k - x, r.z0 + (dz / long) * k - z) }; };

export function skate(s: Skater, [steer, push, jump, flip]: SkateInput, park: Park): void {
  const pressed = jump === 1 && !(s.held & 1);
  const kick = flip === 1 && !(s.held & 2);
  s.held = jump + flip * 2;
  if (s.fall > 0) { s.fall = Math.max(0, s.fall - STEP); s.y = ground(park, s.x, s.z); return; }
  const clampX = (x: number) => Math.max(-PARK.x + 0.3, Math.min(PARK.x - 0.3, x));
  const clampZ = (z: number) => Math.max(-PARK.z + 0.3, Math.min(PARK.z - 0.3, z));

  if (s.rail) {
    const r = park.rails[s.rail - 1]!;
    const { long, t, ux, uz } = along(r, s.x, s.z);
    const next = t + s.way * s.v * STEP;
    s.chain += 170 * s.power * STEP; s.hold = 1.5;
    s.x = r.x0 + ux * next; s.z = r.z0 + uz * next; s.y = r.h;
    if (pressed || next < 0 || next > long) { s.rail = 0; s.air = true; s.turned = 0; s.vy = pressed ? 5.6 * s.power : 1.2; s.pipe = false; }
    return;
  }

  if (!s.air) {
    const max = 11.5 * s.speed;
    if (push && s.v < max) s.v += 8.5 * (1 - (s.v / max) * 0.6) * STEP; else s.v *= 1 - 0.16 * STEP;
    s.a -= steer * 2.5 * s.turn * Math.min(1, s.v / 2.5) * STEP;
    const [fx, fz] = [Math.sin(s.a), Math.cos(s.a)];
    const rise = (ground(park, s.x + fx * 0.3, s.z + fz * 0.3) - ground(park, s.x - fx * 0.3, s.z - fz * 0.3)) / 0.6;
    s.v = Math.max(push ? 1.2 : 0, s.v - 5.5 * rise * STEP);
    const [nx, nz] = [s.x + fx * s.v * STEP, s.z + fz * s.v * STEP];
    const [cx, cz] = [clampX(nx), clampZ(nz)];
    if (cx !== nx || cz !== nz) {
      // Over the edge: up, and back down facing the park.
      if (cx !== nx) s.a = -s.a; else s.a = Math.PI - s.a;
      s.vy = Math.min(9.5, 2 + s.v * 0.62) * Math.sqrt(s.power); s.air = true; s.pipe = true; s.turned = 0; s.v = Math.max(3, s.v * 0.55);
      s.x = cx; s.z = cz;
      return;
    }
    s.x = nx; s.z = nz;
    const y = ground(park, s.x, s.z);
    const climb = (y - s.y) / STEP;
    if (pressed) { s.vy = Math.max(0, Math.min(5, climb)) * 0.8 + 5.6 * s.power; s.air = true; s.turned = 0; s.pipe = false; } else if (s.vy > 2 && climb < s.vy - 3) { s.air = true; s.turned = 0; s.pipe = false; } else { s.y = y; s.vy = climb; }
    if (!s.air) { if (s.times) { s.hold -= STEP; if (s.hold <= 0) bank(s); } return; }
  }

  // In the air.
  s.vy -= 14 * STEP;
  s.y += s.vy * STEP;
  const drift = s.pipe ? 0.35 : 1;
  s.x = clampX(s.x + Math.sin(s.a) * s.v * drift * STEP); s.z = clampZ(s.z + Math.cos(s.a) * s.v * drift * STEP);
  s.turned -= steer * 5.4 * s.turn * STEP;
  if (kick && s.trick <= 0) s.trick = FLIP_S;
  else if (s.trick > 0) { s.trick -= STEP; if (s.trick <= 0) { s.trick = 0; earn(s, 200 * s.power); } }
  if (s.vy < 0 && !s.trick) for (const [i, r] of park.rails.entries()) {
    if (Math.abs(s.y - r.h) > 0.35) continue;
    const { long, t, ux, uz, far } = along(r, s.x, s.z);
    if (far > 1 || t < 0 || t > long) continue;
    s.way = Math.sin(s.a) * ux + Math.cos(s.a) * uz >= 0 ? 1 : -1;
    s.a = Math.atan2(ux * s.way, uz * s.way); s.v = Math.max(6, s.v); s.rail = i + 1; s.air = false; s.vy = 0; s.turned = 0;
    earn(s, 100);
    return;
  }
  const y = ground(park, s.x, s.z);
  if (s.y > y) return;
  // Boards roll both ways, so half turns are good too.
  const halves = Math.round(s.turned / Math.PI);
  if (s.trick > 0.1 || Math.abs(s.turned - halves * Math.PI) > 1.05) { s.y = y; drop(s); return; }
  if (halves) earn(s, Math.abs(halves) * 150 * s.power); else if (s.pipe) earn(s, 80);
  s.y = y; s.vy = 0; s.air = false; s.pipe = false; s.turned = 0; s.trick = 0;
}

export interface SkateView {
  me: number; nicks: string[]; park: string; /** Below zero, the countdown. */ t: number; leftMs: number;
  /** x, y, z, angle, turn in the air, flip of the board (0 to 1), marks (1 air, 2 fall, 4 rail, 8 push), speed. */ k: [number, number, number, number, number, number, number, number][];
  score: number[]; /** Points in the air, by how much. */ chain: [number, number][];
  mine: { ack: number; skater: Skater } | null; stars: number; over: boolean;
}
export type SkateAct = { n: number; i: SkateInput[] };
