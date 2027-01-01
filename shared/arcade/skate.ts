import { smooth } from './land.ts';
import type { PowersView } from './powers.ts';

/** The park of patinetaGMO and how a skateboard moves in it. The page and the server run the same `skate`. */
export const STEP = 1 / 60;
export const SEND_EVERY = 3;
export const SKATERS = 6;
export const START_MS = 4000;
/** Half of each side of the park, which has a quarter pipe all around. */
export const PARK = { x: 32, z: 21, pipe: 5, lip: 2.4 } as const;

interface Hump { x: number; z: number; /** Half of the flat part. */ w: number; d: number; /** Height, or depth of a bowl. */ h: number; /** Length of its slopes to the sides and to the front. */ sx: number; sz: number }
export interface Rail { x0: number; z0: number; x1: number; z1: number; h: number }
/** Each place of the game is one of these. To add a park, add it here and in the settings (protocol.ts). */
export const PARKS: Record<string, { name: string; humps: Hump[]; bowls: Hump[]; rails: Rail[]; stars: [number, number][] }> = {
  playa: {
    name: 'Playa',
    humps: [{ x: 0, z: 0, w: 3, d: 2.6, h: 1.3, sx: 4, sz: 2.2 }, { x: -17, z: 8, w: 0.5, d: 3, h: 0.9, sx: 3, sz: 1.6 }, { x: 17, z: -8, w: 0.5, d: 3, h: 0.9, sx: 3, sz: 1.6 }],
    bowls: [{ x: -18, z: -6.5, w: 1.2, d: 1.2, h: 1.3, sx: 4, sz: 4 }],
    rails: [{ x0: -4, z0: 0, x1: 4, z1: 0, h: 1.85 }, { x0: -12, z0: -9, x1: 2, z1: -9, h: 0.6 }, { x0: -2, z0: 10, x1: 12, z1: 10, h: 0.6 }, { x0: 20, z0: 2, x1: 20, z1: 12, h: 0.6 }],
    stars: [[0, 6.5], [-17, 8], [17, -8], [-18, -6.5], [24, 14], [-5, -13], [8, 14]],
  },
  oasis: {
    name: 'Oasis',
    humps: [{ x: -12, z: 0, w: 1.4, d: 7, h: 1.5, sx: 4, sz: 2.2 }, { x: 12, z: 0, w: 1.4, d: 7, h: 1.5, sx: 4, sz: 2.2 }, { x: 0, z: 0, w: 1.6, d: 1.6, h: 0.8, sx: 2.6, sz: 2.6 }],
    bowls: [{ x: -22.6, z: 0, w: 0.8, d: 4, h: 1.2, sx: 3.4, sz: 4 }, { x: 22.6, z: 0, w: 0.8, d: 4, h: 1.2, sx: 3.4, sz: 4 }],
    rails: [{ x0: -12, z0: -7, x1: -12, z1: 7, h: 2.05 }, { x0: 12, z0: -7, x1: 12, z1: 7, h: 2.05 }, { x0: -7, z0: 11, x1: 7, z1: 11, h: 0.6 }, { x0: -7, z0: -11, x1: 7, z1: -11, h: 0.6 }],
    stars: [[0, 0], [-12, 11.5], [12, -11.5], [-22.6, 0], [22.6, 0], [0, 14], [0, -14]],
  },
  hielo: {
    name: 'Hielo',
    humps: [{ x: 0, z: 0, w: 9, d: 0.6, h: 1.1, sx: 3, sz: 3 }, { x: -20, z: -6, w: 1, d: 1, h: 1.2, sx: 3, sz: 3 }, { x: 20, z: 6, w: 1, d: 1, h: 1.2, sx: 3, sz: 3 }],
    bowls: [{ x: 20, z: -8, w: 1.2, d: 1.2, h: 1.2, sx: 4, sz: 4 }, { x: -20, z: 8, w: 1.2, d: 1.2, h: 1.2, sx: 4, sz: 4 }],
    rails: [{ x0: -9, z0: 0, x1: 9, z1: 0, h: 1.65 }, { x0: -13, z0: 11, x1: 8, z1: 8, h: 0.6 }, { x0: -8, z0: -8, x1: 13, z1: -11, h: 0.6 }],
    stars: [[-20, -6], [20, 6], [0, 6], [0, -6], [-20, 8], [20, -8], [13, 0]],
  },
};
export type Park = (typeof PARKS)[string];

const lump = (h: Hump, x: number, z: number) => h.h * smooth(h.w + h.sx, h.w, Math.abs(x - h.x)) * smooth(h.d + h.sz, h.d, Math.abs(z - h.z));
/** Height of the concrete. */
export function ground(park: Park, x: number, z: number): number {
  let y = 0;
  for (const h of park.humps) y = Math.max(y, lump(h, x, z));
  for (const h of park.bowls) y -= lump(h, x, z);
  const edge = Math.min(PARK.x - Math.abs(x), PARK.z - Math.abs(z));
  if (edge < PARK.pipe) y = Math.max(y, PARK.lip * Math.min(1, 1 - edge / PARK.pipe) ** 2);
  return y;
}

/** What earned the last points. */
export type Did = '' | 'tabla' | 'tubo' | 'giro' | 'aire' | 'estrella';
export interface Skater {
  x: number; z: number; y: number; /** Where it goes. */ a: number; v: number; vy: number; air: boolean;
  /** Radians turned in this jump, and seconds left of the flip of the board. */ turned: number; trick: number;
  /** 1 = it rolls backwards: the body looks the other way. */ back: 0 | 1;
  /** Number of the rail, from 1, and which way it goes. */ rail: number; way: number;
  /** It left the edge of the park and comes back to it. */ pipe: boolean;
  fall: number; held: number;
  /** Points not kept yet, by how much they multiply, and seconds left to go on. */ chain: number; times: number; hold: number;
  /** Tricks of this combo, and those already kept. */ row: number; tricks: number;
  score: number; best: number; falls: number;
  did: Did; /** Half turns of the last spin. */ halves: number; /** One letter for each trick of this combo, up to two of each: repeating is worth less. */ seen: string;
  /** Seconds left of each power. */ fast: number; leap: number;
  speed: number; turn: number; power: number;
}
/** Steering, push (or brake), jump, and flip of the board. */
export type SkateInput = readonly [steer: number, push: -1 | 0 | 1, jump: 0 | 1, flip: 0 | 1];
export const STILL: SkateInput = [0, 0, 0, 0];
export const MOST_TIMES = 10;
export const FLIP_S = 0.42;
export const FALL_S = 1.2;
export const HOLD_S = 1.6;
export const GRAVITY = 14;
const JUMP = 5.8;
/** How much more it jumps with the great jump. */
const LEAP = 1.55;
/** Radians per second: turning in the air, and how fast the body straightens by itself when nobody turns it. */
export const SPIN = 5.6;
const STRAIGHTEN = 3.2;
/** How crooked it can land. */
export const CROOKED = 1.05;

export function newSkater(place: number, [speed, turn, power]: readonly [number, number, number] = [1, 1, 1]): Skater {
  return { x: -20 + place * 8, z: 15.5, y: 0, a: Math.PI, v: 0, vy: 0, air: false, turned: 0, trick: 0, back: 0, rail: 0, way: 1, pipe: false, fall: 0, held: 0, chain: 0, times: 0, hold: 0, row: 0, tricks: 0, score: 0, best: 0, falls: 0, did: '', halves: 0, seen: '', fast: 0, leap: 0, speed, turn, power };
}
/** Keeps the points of the tricks in a row. */
export function bank(s: Skater): void { const won = Math.round(s.chain) * s.times; s.score += won; s.best = Math.max(s.best, won); s.tricks += s.row; s.chain = s.times = s.hold = s.row = 0; s.seen = ''; }
/** One more trick in the combo. The same one again is worth half, and from the third time on it does not multiply: the park is for using all of it. */
export function earn(s: Skater, points: number, did: Did): void {
  const letter = did === 'tubo' ? String(s.rail) : did === 'giro' ? 'abc'[Math.min(3, s.halves) - 1]! : did[0]!.toUpperCase();
  const before = did === 'estrella' ? 0 : s.seen.split(letter).length - 1;
  s.chain += points / 2 ** before; s.hold = HOLD_S; s.did = did;
  if (before < 2) { s.times = Math.min(MOST_TIMES, s.times + 1); if (did !== 'estrella') s.seen += letter; }
  if (did !== 'estrella') s.row++;
}
export function drop(s: Skater): void { s.fall = FALL_S; s.falls++; s.v = s.vy = 0; s.air = s.pipe = false; s.rail = s.trick = s.turned = s.back = 0; s.chain = s.times = s.hold = s.row = 0; s.seen = ''; }
/** The half turns of this jump count, and the body ends looking forward or back. */
function straighten(s: Skater): number {
  const halves = Math.round(s.turned / Math.PI);
  if (halves % 2) s.back = s.back ? 0 : 1;
  s.turned = 0;
  if (halves) { s.halves = Math.abs(halves); earn(s, s.halves * 150 * s.power, 'giro'); }
  return halves;
}
function leave(s: Skater, vy: number): void { s.vy = vy; s.air = true; s.pipe = false; s.turned = 0; }

/** Where a point is along a rail (`t`, in meters), and how far to its side. */
export const along = (r: Rail, x: number, z: number) => { const [dx, dz] = [r.x1 - r.x0, r.z1 - r.z0]; const long = Math.hypot(dx, dz); const [ux, uz] = [dx / long, dz / long]; const t = (x - r.x0) * ux + (z - r.z0) * uz; return { long, t, ux, uz, far: Math.abs((x - r.x0) * uz - (z - r.z0) * ux) }; };
const within = (v: number, most: number) => Math.max(-most, Math.min(most, v));

export function skate(s: Skater, [steer, push, jump, flip]: SkateInput, park: Park): void {
  const pressed = jump === 1 && !(s.held & 1);
  const kick = flip === 1 && !(s.held & 2);
  s.held = jump + flip * 2;
  s.fast = Math.max(0, s.fast - STEP); s.leap = Math.max(0, s.leap - STEP);
  const spring = JUMP * s.power * (s.leap > 0 ? LEAP : 1);
  if (s.fall > 0) { s.fall = Math.max(0, s.fall - STEP); s.y = ground(park, s.x, s.z); return; }
  const [mx, mz] = [PARK.x - 0.3, PARK.z - 0.3];

  if (s.rail) {
    const r = park.rails[s.rail - 1]!;
    const { long, t, ux, uz } = along(r, s.x, s.z);
    const next = t + s.way * s.v * STEP;
    s.chain += 170 * s.power * STEP; s.hold = HOLD_S;
    s.x = r.x0 + ux * next; s.z = r.z0 + uz * next; s.y = r.h;
    if (pressed || next < 0 || next > long) { s.rail = 0; leave(s, pressed ? spring : 1.2); }
    return;
  }

  if (!s.air) {
    const max = 11.5 * s.speed * (s.fast > 0 ? 1.4 : 1);
    if (push > 0 && s.v < max) s.v += (s.fast > 0 ? 18 : 8.5) * (1 - (s.v / max) * 0.6) * STEP; else s.v *= 1 - 0.16 * STEP;
    if (push < 0) s.v = Math.max(0, s.v - 12 * STEP);
    s.a -= steer * 2.7 * s.turn * Math.min(1, s.v / 2.5) * STEP;
    const [fx, fz] = [Math.sin(s.a), Math.cos(s.a)];
    const rise = (ground(park, s.x + fx * 0.3, s.z + fz * 0.3) - ground(park, s.x - fx * 0.3, s.z - fz * 0.3)) / 0.6;
    s.v = Math.max(push > 0 ? 1.2 : 0, s.v - 5.5 * rise * STEP);
    // Without strength to go up, it rolls back down.
    if (s.v === 0 && rise > 0.12 && push === 0) { s.a += Math.PI; s.back = s.back ? 0 : 1; s.v = 0.3; }
    const [nx, nz] = [s.x + fx * s.v * STEP, s.z + fz * s.v * STEP];
    const [ox, oz] = [Math.abs(nx) > mx, Math.abs(nz) > mz];
    if (ox || oz) {
      // Over the edge: up, and back down toward the park. The body keeps looking where it looked, so now it goes backwards.
      const looks = s.a + s.back * Math.PI;
      s.a = Math.atan2(ox ? -fx : fx, oz ? -fz : fz);
      const off = Math.atan2(Math.sin(looks - s.a), Math.cos(looks - s.a));
      s.back = Math.abs(off) > Math.PI / 2 ? 1 : 0;
      leave(s, Math.min(9, 2.4 + s.v * 0.66) * Math.sqrt(s.power));
      s.turned = s.back ? off - Math.sign(off) * Math.PI : off;
      s.pipe = true; s.v = Math.max(3, s.v * 0.6);
      s.x = within(nx, mx); s.z = within(nz, mz);
      return;
    }
    s.x = nx; s.z = nz;
    const y = ground(park, s.x, s.z);
    const climb = (y - s.y) / STEP;
    if (pressed) leave(s, within(climb, 5) * 0.6 * (climb > 0 ? 1 : 0) + spring);
    // The ground goes away faster than it would fall: a hump is also a ramp.
    else if (s.vy > 2.2 && climb < s.vy - GRAVITY * STEP) leave(s, Math.min(6.5, s.vy));
    else {
      s.y = y; s.vy = climb;
      if (s.times) { s.hold -= STEP; if (s.hold <= 0) bank(s); }
      return;
    }
  }

  // In the air.
  s.vy -= GRAVITY * STEP;
  s.y += s.vy * STEP;
  const go = s.v * (s.pipe ? 0.35 : 1) * STEP;
  s.x = within(s.x + Math.sin(s.a) * go, mx); s.z = within(s.z + Math.cos(s.a) * go, mz);
  if (Math.abs(steer) > 0.15) s.turned -= steer * SPIN * s.turn * STEP;
  else { const off = s.turned - Math.round(s.turned / Math.PI) * Math.PI; s.turned -= within(off, STRAIGHTEN * STEP); }
  if (kick && s.trick <= 0) s.trick = FLIP_S;
  else if (s.trick > 0) { s.trick -= STEP; if (s.trick <= 0) { s.trick = 0; earn(s, 200 * s.power, 'tabla'); } }
  if (s.vy < 0 && !s.trick) for (const [i, r] of park.rails.entries()) {
    if (Math.abs(s.y - r.h) > 0.35) continue;
    const { long, t, ux, uz, far } = along(r, s.x, s.z);
    if (far > 1 || t < 0 || t > long) continue;
    straighten(s);
    s.way = Math.sin(s.a) * ux + Math.cos(s.a) * uz >= 0 ? 1 : -1;
    s.a = Math.atan2(ux * s.way, uz * s.way); s.v = Math.max(6, s.v); s.rail = i + 1; s.air = s.pipe = false; s.vy = 0; s.y = r.h;
    earn(s, 100, 'tubo');
    return;
  }
  const y = ground(park, s.x, s.z);
  if (s.y > y) return;
  s.y = y;
  // Boards roll both ways, so half turns are good too.
  if (s.trick > 0.15 || Math.abs(s.turned - Math.round(s.turned / Math.PI) * Math.PI) > CROOKED) { drop(s); return; }
  if (s.trick) earn(s, 200 * s.power, 'tabla');
  if (!straighten(s) && s.pipe) earn(s, 80, 'aire');
  s.vy = 0; s.air = s.pipe = false; s.trick = 0;
}

export interface SkateView {
  me: number; nicks: string[]; park: string; /** Below zero, the countdown. */ t: number; leftMs: number;
  /** x, y, z, where it goes, how much more the body has turned, flip of the board or of the fall (0 to 1), marks (1 air, 2 fall, 4 rail, 8 push), speed. */ k: [number, number, number, number, number, number, number, number][];
  score: number[]; /** Points in the air, by how much. */ chain: [number, number][];
  mine: { ack: number; skater: Skater } | null; /** One bit for each star that is there. */ stars: number; over: boolean;
  /** The last shove: its number, who, and whom (or -1). */ shove: [number, number, number] | null;
  /** null when it is played without them. */ powers: PowersView | null;
}
export type SkateAct = { n: number; i: SkateInput[] } | { power: true } | { attack: true };
