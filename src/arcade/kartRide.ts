import { SHOULDER, type Track } from '../../shared/arcade/kart.ts';
import { noise } from '../../shared/arcade/land.ts';

/** How a kart moves over its wheels, its gears, its dirt and where the camera fits. Only for the eyes and ears, and only numbers: nothing here draws or knows the browser, so all of it has tests. */

/** Meters from the center of the kart to each wheel: +X is its left, +Z its front. In the order of `kartModel`. */
export const WHEELS = [[-0.88, 1], [0.88, 1], [-0.9, -0.95], [0.9, -0.95]] as const;
const clamp = (v: number, most: number) => Math.max(-most, Math.min(most, v));

/** What is under a tire. */
export type Under = 'road' | 'curb' | 'soft';
export const underAt = (lat: number, half: number): Under => { const over = Math.abs(lat) - half; return over < 0.05 ? 'road' : over < 0.85 ? 'curb' : 'soft'; };
/** Height of the ground at a point `lat` meters from the center. The land is flat between the walls: this is the curb, as it is drawn, and the lumps of the ground beyond it. */
export function bumpAt(lat: number, half: number, x: number, z: number): number {
  const over = Math.abs(lat) - half;
  if (over < 0) return 0.004 * noise(x * 0.9, z * 0.9, 61);
  if (over < 0.14) return 0.06 * (over / 0.14);
  if (over < 0.68) return 0.06;
  const soft = Math.min(1, (over - 0.68) / 0.5);
  return 0.06 * Math.max(0, 1 - (over - 0.68) / 0.17) + soft * (0.035 + 0.05 * noise(x * 0.8, z * 0.8, 62) + 0.02 * noise(x * 2.3, z * 2.3, 63));
}

/** The springs are worked out in small steps, so that a slow screen does not make them jump. */
const TICK = 1 / 120;
/** Of the body: how fast each movement swings (radians per second) and how soon it stops (1 is without swinging). */
const HEAVE = [15, 0.3] as const;
const PITCH = [12.5, 0.32] as const;
const ROLL = [11.5, 0.34] as const;
/** The body over its four wheels. */
export class Ride {
  /** Meters up, and radians: `pitch` over 0 is the nose down, `roll` over 0 is the left side up. */
  heave = 0; pitch = 0; roll = 0;
  private vh = 0; private vp = 0; private vr = 0;
  /** Height of each wheel, and the weight on it: 1 when it stands still, 0 in the air. */
  readonly wheel = [0, 0, 0, 0];
  readonly load = [1, 1, 1, 1];
  private readonly fall = [0, 0, 0, 0];
  private left = 0;
  /** `ground`: height under each wheel. `ahead` and `right`: how its speed changes, in m/s². */
  step(dt: number, ground: readonly number[], ahead: number, right: number): void {
    this.left = Math.min(0.1, this.left + dt);
    while (this.left >= TICK) { this.left -= TICK; this.tick(ground, clamp(ahead, 32), clamp(right, 30)); }
  }
  private tick(ground: readonly number[], ahead: number, right: number): void {
    const { wheel, fall, load } = this;
    for (let i = 0; i < 4; i++) {
      // The tire climbs at once, but it only comes down as fast as its spring pushes it.
      const gap = ground[i]! - wheel[i]!;
      if (gap >= 0) { wheel[i]! += gap * 0.5; fall[i] = 0; } else { fall[i] = Math.min(3, fall[i]! + 26 * TICK); wheel[i] = Math.max(ground[i]!, wheel[i]! - fall[i]! * TICK); }
    }
    const [a, b, c, d] = wheel as [number, number, number, number];
    // The weight goes back when it speeds up, forward when it brakes, and to the outside of the turn.
    const [h, p, r] = [(a + b + c + d) / 4, (c + d - a - b) / 2 / 1.95 - ahead * 0.0026, (b + d - a - c) / 2 / 1.78 - right * 0.0031];
    this.vh += ((h - this.heave) * HEAVE[0] ** 2 - this.vh * 2 * HEAVE[0] * HEAVE[1]) * TICK; this.heave = clamp(this.heave + this.vh * TICK, 0.16);
    this.vp += ((p - this.pitch) * PITCH[0] ** 2 - this.vp * 2 * PITCH[0] * PITCH[1]) * TICK; this.pitch = clamp(this.pitch + this.vp * TICK, 0.15);
    this.vr += ((r - this.roll) * ROLL[0] ** 2 - this.vr * 2 * ROLL[0] * ROLL[1]) * TICK; this.roll = clamp(this.roll + this.vr * TICK, 0.15);
    for (let i = 0; i < 4; i++) {
      const [x, z] = WHEELS[i]!;
      const over = this.heave - z * this.pitch + x * this.roll - wheel[i]!;
      const shift = (z > 0 ? -1 : 1) * ahead * 0.012 + (x > 0 ? 1 : -1) * right * 0.014;
      load[i] = wheel[i]! - ground[i]! > 0.012 ? 0 : Math.max(0, 1 + shift - over * 6);
    }
  }
  /** A blow: how fast it throws the body up, and turns it. */
  kick(up: number, pitch = 0, roll = 0): void { this.vh = clamp(this.vh + up, 2.6); this.vp = clamp(this.vp + pitch, 2.6); this.vr = clamp(this.vr + roll, 2.6); }
}

/** Top speed of each gear, in m/s. The last one is only full with a turbo. */
export const GEARS = [7.5, 13.5, 19.5, 26, 42] as const;
export class Gearbox {
  gear = 0;
  /** From 0 (just turning) to 1. */ rpm = 0;
  /** How hard the motor works, 0 to 1. While the gear changes it lets go for a moment. */ load = 0;
  private cut = 0;
  update(speed: number, gas: number, dt: number, slipping = 0): void {
    const v = Math.abs(speed);
    this.cut = Math.max(0, this.cut - dt);
    if (this.cut === 0) {
      if (this.gear < GEARS.length - 1 && v > GEARS[this.gear]! * 0.97) { this.gear++; this.cut = 0.13; }
      // It waits before going down, so that it does not go up and down at the same speed.
      else if (this.gear > 0 && v < GEARS[this.gear - 1]! * 0.78) { this.gear--; this.cut = 0.08; }
    }
    // Wheels that slip let the motor run away.
    const want = Math.min(1, 0.08 + 0.92 * Math.max(v / GEARS[this.gear]!, gas && v < 2 ? 0.42 : 0) + slipping * 0.14);
    this.rpm += (want - this.rpm) * Math.min(1, dt * (want > this.rpm ? 11 : 15));
    this.load += ((this.cut > 0 ? 0.05 : gas ? 1 : 0.12) - this.load) * Math.min(1, dt * 18);
  }
}

/** What each place leaves on a kart. */
export interface Soil { /** Per second at full speed, off the road and on it. */ off: number; road: number; /** How much goes away by itself, per second. */ shed: number; /** Whether what goes away turns into water. */ melts: boolean; /** Water that comes from the ground outside the road. */ damp: number }
export const SOILS: Record<string, Soil> = {
  costa: { off: 0.34, road: 0, shed: 0.012, melts: false, damp: 0.1 },
  desierto: { off: 0.3, road: 0.006, shed: 0.008, melts: false, damp: 0 },
  nieve: { off: 0.4, road: 0.008, shed: 0.05, melts: true, damp: 0.05 },
};
/** Dirt and water on the body, from 0 to 1. */
export class Grime {
  dirt = 0; wet = 0;
  /** `soft`: share of the wheels off the road. `spray`: water in the air, from 0 to 1. */
  update(soil: Soil, speed: number, soft: number, spray: number, dt: number): void {
    const fast = Math.min(1, Math.abs(speed) / 13);
    const gain = (soil.off * soft + soil.road * (1 - soft)) * fast;
    // Water washes it, and what melts leaves water.
    const lose = (soil.shed * (1 - soft) + this.wet * spray * 0.1) * this.dirt;
    this.dirt = Math.max(0, Math.min(1, this.dirt + (gain * (1 - this.dirt) - lose) * dt));
    const water = spray * 0.35 + soil.damp * soft * fast + (soil.melts ? lose * 3 : 0);
    this.wet = Math.max(0, Math.min(1, this.wet + (water * (1 - this.wet) - this.wet * (0.03 + 0.05 * fast)) * dt));
  }
}
/** Water of the sea in the air, from 0 to 1. Only in Costa, whose sea is toward -X. */
export const sprayAt = (track: string, x: number): number => (track === 'costa' ? Math.max(0, Math.min(1, (14 - x) / 22)) : 0);

/** The camera never goes far beyond the wall, where there are hills, plants and houses: it comes closer to the kart instead. `across` is how much the kart looks to the right side of the road, from -1 to 1. */
export function roomBehind(lat: number, across: number, back: number, limit: number): number {
  const at = lat - across * back;
  if (Math.abs(at) <= limit) return back;
  const fits = (Math.sign(at) * limit - lat) / -across;
  return Math.max(3.4, Math.min(back, fits));
}
export const cameraLimit = (track: Track): number => track.half + SHOULDER + 0.9;
