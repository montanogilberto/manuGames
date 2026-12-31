import { SHOULDER, spot, type Track } from './kart.ts';

/** The land around the tracks. Only for the eyes: karts never leave the walls, and inside them the ground is flat. Everyone gets the same one, from the same numbers. */

/** Repeatable random numbers from 0 to 1 (mulberry32). */
export function randomOf(seed: number): () => number {
  let s = seed >>> 0;
  return () => { s = (s + 0x6d2b79f5) >>> 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const GRADIENTS = [[1, 1], [-1, 1], [1, -1], [-1, -1], [1.4, 0], [-1.4, 0], [0, 1.4], [0, -1.4]] as const;
const corner = (ix: number, iz: number, seed: number, dx: number, dz: number) => {
  let h = Math.imul(ix, 374761393) + Math.imul(iz, 668265263) + Math.imul(seed, 1274126177) | 0;
  h = Math.imul(h ^ (h >>> 13), 1103515245); h ^= h >>> 16;
  const g = GRADIENTS[h & 7]!;
  return g[0] * dx + g[1] * dz;
};
/** Perlin noise, about -1 to 1. */
export function noise(x: number, z: number, seed = 1): number {
  const [ix, iz] = [Math.floor(x), Math.floor(z)];
  const [fx, fz] = [x - ix, z - iz];
  const ease = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);
  const [u, v] = [ease(fx), ease(fz)];
  const a = corner(ix, iz, seed, fx, fz); const b = corner(ix + 1, iz, seed, fx - 1, fz);
  const c = corner(ix, iz + 1, seed, fx, fz - 1); const d = corner(ix + 1, iz + 1, seed, fx - 1, fz - 1);
  return a + (b - a) * u + (c - a + (a - b - c + d) * u) * v;
}
/** Fractal Brownian motion: the same noise at several sizes. */
export function fbm(x: number, z: number, octaves: number, seed = 1): number {
  let [sum, size, scale] = [0, 0.5, 1];
  for (let i = 0; i < octaves; i++) { sum += noise(x * scale, z * scale, seed + i) * size; size *= 0.5; scale *= 2.03; }
  return sum;
}
export const smooth = (a: number, b: number, v: number) => { const t = Math.max(0, Math.min(1, (v - a) / (b - a))); return t * t * (3 - 2 * t); };

/** Height of the sea. */
export const SEA = -0.9;
/** From the center of the road to where the land may start to rise. */
export const flatOf = (track: Track) => track.half + SHOULDER + 1.4;

export interface Land {
  /** Meters over the road. */ height: (x: number, z: number) => number;
  /** Meters to the center of the road. */ road: (x: number, z: number) => number;
  center: [number, number];
}
export function landOf(track: Track): Land {
  const { land: id, n, water } = track;
  const center = [track.x, track.z].map((l) => (Math.min(...l) + Math.max(...l)) / 2) as [number, number];
  const road = (x: number, z: number) => {
    let near = Infinity;
    for (let i = 0; i < n; i++) { const dx = track.x[i]! - x; const dz = track.z[i]! - z; const d = dx * dx + dz * dz; if (d < near) near = d; }
    return Math.sqrt(near);
  };
  const flat = flatOf(track);
  /** 0 on dry land, 1 at the bottom of the sea. */
  const seaAt = (x: number, z: number) => (water ? smooth(-17, -75, x + noise(z / 38, 3.1, 5) * 7) : 0);
  /** What is on dry land goes away on the way to the water. */
  const shore = (y: number, sea: number) => y * (1 - smooth(0, 0.35, sea)) - sea * 11;
  const height = (x: number, z: number) => {
    const off = road(x, z) - flat;
    if (off <= 0) return 0;
    const far = Math.hypot(x - center[0], z - center[1]);
    if (id === 'costa') {
      const hills = Math.max(0, fbm(x / 70, z / 70, 4, 11) + 0.18) * 16 * smooth(0, 45, off) + smooth(190, 420, far) * (38 + fbm(x / 90, z / 90, 4, 12) * 60);
      return shore(hills, seaAt(x, z));
    }
    if (id === 'desierto') {
      // Dunes have a soft side and a steep one: the ridge comes from folding the noise.
      const fold = 1 - Math.abs(fbm(x / 62 + fbm(x / 150, z / 150, 2, 24) * 1.4, z / 105, 3, 21)) * 2.4;
      const dunes = Math.max(0, fold) ** 2 * 9 * smooth(2, 46, off);
      const mesa = smooth(0.04, 0.13, fbm(x / 130, z / 130, 3, 23)) * smooth(150, 260, far) * (46 + noise(x / 24, z / 24, 25) * 5);
      return shore(dunes + mesa, seaAt(x, z));
    }
    const drifts = (fbm(x / 34, z / 34, 4, 31) + 0.35) * 7 * smooth(0, 34, off);
    const ridge = 1 - Math.abs(fbm(x / 170, z / 170, 5, 33)) * 2;
    return shore(Math.max(0, drifts) + smooth(150, 380, far) * Math.max(0, ridge) ** 2 * 95, seaAt(x, z));
  };
  return { height, road, center };
}

export interface Place { x: number; y: number; z: number; /** 0 to 1, to vary its size. */ size: number; turn: number }
/** Places for plants and rocks: always outside the walls, and never in the sea. `from` and `to` are meters beyond the wall. */
export function scatter(track: Track, land: Land, count: number, seed: number, from: number, to: number, fits: (y: number, x: number, z: number) => boolean = () => true): Place[] {
  const rand = randomOf(seed);
  const places: Place[] = [];
  const wall = track.half + SHOULDER;
  for (let tries = 0; tries < count * 6 && places.length < count; tries++) {
    const { x, z } = spot(track, Math.floor(rand() * track.n), (rand() < 0.5 ? -1 : 1) * (wall + from + rand() ** 1.6 * (to - from)));
    const [size, turn] = [rand(), rand() * Math.PI * 2];
    if (land.road(x, z) < wall + from) continue;
    const y = land.height(x, z);
    if (y > SEA + 0.35 && fits(y, x, z)) places.push({ x, y, z, size, turn });
  }
  return places;
}
