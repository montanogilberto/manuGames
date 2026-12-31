import { GAP, mod, settle, SHOULDER, spot, STEP, turnTo, type Track } from './kart.ts';

/** Riding of biciGMO and motoGMO. Like `drive`, the page and the server run the same steps. */
export type Machine = 'bici' | 'moto';
export const RIDERS = 6;
/** Meters: length of a ramp, and half of its width. */
export const RAMP = { long: 7, wide: 3 } as const;

export interface Spec {
  /** Meters per second: riding, using the reserve, and out of the road. */ max: number; fast: number; rough: number;
  push: number; turn: number;
  /** Of the reserve, per second: what the sprint takes, and what comes back alone and behind someone. */ drain: number; rest: number; draft: number;
  /** Height of the ramps. */ ramp: number; gravity: number; /** Seconds of a somersault. */ flip: number;
}
export const SPECS: Record<Machine, Spec> = {
  bici: { max: 16.5, fast: 22, rough: 8, push: 9, turn: 1.75, drain: 0.26, rest: 0.05, draft: 0.17, ramp: 1.5, gravity: 9.5, flip: 0.72 },
  moto: { max: 32, fast: 42, rough: 15, push: 16, turn: 1.7, drain: 0.5, rest: 0.03, draft: 0.09, ramp: 2, gravity: 17, flip: 0.8 },
};

export interface Ride {
  x: number; z: number; a: number; vx: number; vz: number; at: number; run: number; lat: number;
  /** Height over the road, and how fast it changes. */ y: number; vy: number; air: boolean;
  /** Radians turned in this jump. */ flip: number;
  /** From 0 to 1: the legs of the cyclist, or the nitro. */ energy: number; /** It is being used. */ fast: boolean;
  /** Someone in front cuts the wind. The server says it. */ draft: boolean;
  /** Seconds left on the ground after a fall. */ fall: number;
  /** Somersaults landed. */ flips: number; falls: number;
  /** From the setup: top speed, turning, and how much its reserve gives. */ speed: number; turn: number; power: number;
}
/** Steering from -1 (left) to 1 (right), then gas, brake (in the air, a somersault) and sprint. */
export type RideInput = readonly [steer: number, gas: 0 | 1, brake: 0 | 1, fast: 0 | 1];
export const COAST: RideInput = [0, 0, 0, 0];

export function gridRide(track: Track, place: number, [speed, turn, power]: readonly [number, number, number] = [1, 1, 1]): Ride {
  const back = -3 - place * 1.5;
  const lat = place % 2 ? 2.4 : -2.4;
  const { x, z } = spot(track, back, lat);
  const at = mod(Math.round(back), track.n);
  return { x, z, a: track.a[at]!, vx: 0, vz: 0, at, run: Math.round(back), lat, y: 0, vy: 0, air: false, flip: 0, energy: 0.6, fast: false, draft: false, fall: 0, flips: 0, falls: 0, speed, turn, power };
}

/** Height of the ramp under a point of the road, from 0 to 1. */
export function rampAt(track: Track, r: Pick<Ride, 'x' | 'z' | 'at' | 'lat'>): number {
  for (const ramp of track.ramps) {
    const points = mod(r.at - ramp.i + 2, track.n) - 2;
    if (points > 5 || Math.abs(r.lat - ramp.lat) > RAMP.wide) continue;
    const a = track.a[r.at]!;
    const s = points * GAP + (r.x - track.x[r.at]!) * Math.sin(a) + (r.z - track.z[r.at]!) * Math.cos(a);
    if (s > 0 && s < RAMP.long) return s / RAMP.long;
  }
  return 0;
}

export function ride(r: Ride, [steer, gas, brake, fast]: RideInput, track: Track, spec: Spec): void {
  const free = r.fall <= 0;
  r.fall = Math.max(0, r.fall - STEP);
  const [fx, fz] = [Math.sin(r.a), Math.cos(r.a)];
  let ahead = r.vx * fx + r.vz * fz;
  let side = r.vx * -fz + r.vz * fx;
  // It takes some reserve to start, so that an empty one does not blink.
  r.fast = fast === 1 && free && !r.air && r.energy > (r.fast ? 0 : 0.08) && ahead > 3;
  r.energy = Math.max(0, Math.min(1, r.energy + (r.fast ? -spec.drain / r.power : r.draft ? spec.draft : spec.rest) * STEP));
  if (!r.air) {
    const rough = Math.abs(r.lat) > track.half;
    const max = (r.fast ? spec.fast : rough ? spec.rough : spec.max) * r.speed * (r.draft && !rough ? 1.05 : 1);
    if (!free) ahead *= 1 - 2.6 * STEP;
    else if (brake) ahead = Math.max(-3, ahead - spec.push * 2 * STEP);
    else if (r.fast) ahead += spec.push * 1.8 * STEP;
    else if (gas && ahead < max) ahead += spec.push * (1.25 - 0.75 * Math.max(0, ahead / max)) * STEP;
    else if (!gas) ahead *= 1 - 0.5 * STEP;
    if (ahead > max) ahead = Math.max(max, ahead - spec.push * 1.6 * STEP);
    side *= Math.exp(-9 * STEP);
    // It turns less the faster it goes.
    const grip = Math.min(1, Math.max(Math.abs(ahead) / 6, gas || brake ? 0.45 : 0)) * (1.12 - 0.3 * Math.max(0, ahead / spec.fast));
    if (free) r.a -= steer * (ahead < -1 ? -1 : 1) * spec.turn * r.turn * grip * STEP;
  } else if (free) r.a -= steer * 0.35 * STEP;
  // The bright arrows on the road push for a moment.
  if (!r.air && free && track.pads.some((p) => Math.abs(mod(r.at - p.i + 2, track.n) - 2) <= 1 && Math.abs(r.lat - p.lat) < 2.4)) ahead = Math.max(ahead, spec.fast * r.speed);
  r.vx = fx * ahead - fz * side;
  r.vz = fz * ahead + fx * side;
  r.x += r.vx * STEP;
  r.z += r.vz * STEP;
  settle(r, track);
  // Sliding along a wall, it is led back to the direction of the road, but only while it points out: whoever steers away leaves at once.
  if (free && !r.air && ahead > 0 && Math.abs(r.lat) >= track.half + SHOULDER - 1.05) {
    const off = turnTo(r.a, track.a[r.at]!);
    if (Math.abs(off) < 2 && off * r.lat > 0) r.a += Math.max(-2 * STEP, Math.min(2 * STEP, off));
  }

  let ground = rampAt(track, r) * spec.ramp;
  // Reached from one side, the ramp is not climbed at once.
  if (ground - r.y > 0.6) ground = 0;
  if (!r.air) {
    if (ground >= r.y - 0.1) { r.vy = ground > 0 ? Math.max(0, ahead) * (spec.ramp / RAMP.long) : 0; r.y = ground; } else r.air = true;
  }
  if (r.air) {
    r.vy -= spec.gravity * STEP;
    r.y += r.vy * STEP;
    if (brake && free) r.flip += ((2 * Math.PI) / spec.flip) * STEP;
    else if (r.flip > 0) { // Letting go close to upright, the body finishes the turn by itself.
      const off = Math.round(r.flip / (2 * Math.PI)) * 2 * Math.PI - r.flip;
      if (Math.abs(off) < 1.6) r.flip += Math.max(-2.2 * STEP, Math.min(2.2 * STEP, off));
    }
    if (r.y <= ground) {
      const turns = Math.round(r.flip / (2 * Math.PI));
      if (Math.abs(r.flip - turns * 2 * Math.PI) > 1) { r.fall = 1.2; r.falls++; r.vx *= 0.45; r.vz *= 0.45; } else { r.flips += turns; r.energy = Math.min(1, r.energy + 0.06 + turns * 0.38); }
      r.y = ground; r.vy = 0; r.flip = 0; r.air = false;
    }
  }
}

export interface RideView {
  machine: Machine; me: number; nicks: string[]; track: string; laps: number; t: number;
  /** x, z, angle, speed, marks (1 sprint, 2 fall, 4 in the air, 8 finished, 16 out of the wind), points ridden, height, somersault. */
  k: [number, number, number, number, number, number, number, number][];
  order: number[];
  mine: { ack: number; ride: Ride; done: number | null } | null;
  boxes: number; over: boolean;
}
export type RideAct = { n: number; i: RideInput[] };
