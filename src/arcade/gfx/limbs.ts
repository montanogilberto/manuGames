/**
 * Arms and legs that reach a point, feet that stay where they step, and parts that arrive late and swing. Only numbers: no three.js, no garbage per
 * frame. Angles are for bones that hang along -Y and bend around X, with X, Y, Z rotations applied in the order of three.js (`XYZ`).
 */
export interface Reach { /** Turn of the upper bone around X and around Z. */ x: number; z: number; /** Turn of the lower bone around X. */ bend: number; /** From 0 to 1: how stretched it ends. 1 = it did not get there. */ stretch: number }
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

/**
 * Two bones, `a` and `b` long, from the joint to a point that is at (x, y, z) from it, in the space of the parent of the upper bone. `fold` 1 bends the
 * lower bone backward (a knee), -1 forward (an elbow). Points out of reach get the limb pointing at them.
 */
export function reachFor(out: Reach, x: number, y: number, z: number, a: number, b: number, fold: 1 | -1 = 1): Reach {
  const want = Math.sqrt(x * x + y * y + z * z);
  // Never fully straight: a locked knee jumps.
  const far = clamp(want, Math.abs(a - b) + 0.02, (a + b) * 0.998);
  const k = far / (want || 1);
  const bend = Math.acos(clamp((far * far - a * a - b * b) / (2 * a * b), -1, 1)) * fold;
  const long = a + b * Math.cos(bend);
  out.z = Math.asin(clamp((x * k) / Math.max(long, 1e-3), -1, 1));
  out.x = Math.atan2(z * k, y * k) - Math.atan2(-b * Math.sin(bend), -long * Math.cos(out.z));
  if (out.x > Math.PI) out.x -= 2 * Math.PI; else if (out.x < -Math.PI) out.x += 2 * Math.PI;
  out.bend = bend; out.stretch = Math.min(1, want / (a + b));
  return out;
}

/** A value that chases another like something with weight on a spring. The same at any frame rate, and it never blows up. */
export class Spring {
  value: number; speed = 0;
  private readonly rate: number;
  private readonly damping: number;
  /** `rate`: swings per second. `damping`: 1 arrives without passing; less than 1 swings. */
  constructor(rate: number, damping = 1, value = 0) { this.rate = rate; this.damping = damping; this.value = value; }
  to(target: number, dt: number): number {
    // Implicit step: solves for the speed at the end of the frame.
    const w = this.rate * 2 * Math.PI;
    const f = 1 + 2 * dt * this.damping * w;
    const k = dt * w * w;
    this.speed = (f * this.speed + k * (target - this.value) - 2 * dt * this.damping * w * this.speed) / (f + dt * k);
    this.value += this.speed * dt;
    return this.value;
  }
  /** A blow: changes its speed at once. */
  hit(speed: number): void { this.speed += speed; }
  set(value: number): void { this.value = value; this.speed = 0; }
}

export interface Foot { /** Where it is, in the world. */ x: number; y: number; z: number; /** On the ground right now. */ down: boolean; /** From 0 to 1, through the step in the air. */ air: number; fromX: number; fromZ: number }
export interface Walk {
  /** Meters of the whole cycle, two steps, standing still and for each meter per second. */ base: number; perSpeed: number;
  /** Half of the distance between the feet. */ wide: number;
  /** How high a foot goes when walking, and at `fast` meters per second. */ lift: number; liftFast: number; fast: number;
}
/**
 * Two feet that take turns. The one on the ground does not move at all; the one in the air goes to where the body will need it. Give it where the body
 * is and how fast it goes; it gives back where to put each foot.
 */
export class Steps {
  /** Place in the cycle, from 0 to 1. The first foot lands at 0, the second one at a half. */
  phase = 0;
  readonly feet: readonly [Foot, Foot];
  /** Which foot has just landed in this frame: 0, 1, or -1. */
  landed: -1 | 0 | 1 = -1;
  private readonly walk: Walk;
  private x = NaN;
  private z = NaN;
  constructor(walk: Walk) {
    this.walk = walk;
    const foot = (): Foot => ({ x: 0, y: 0, z: 0, down: true, air: 0, fromX: 0, fromZ: 0 });
    this.feet = [foot(), foot()];
  }
  /** Both feet under the body, at once. */
  place(x: number, z: number, angle: number): void {
    const [c, s] = [Math.cos(angle), Math.sin(angle)];
    for (let i = 0; i < 2; i++) { const f = this.feet[i as 0 | 1]; const w = (i ? 1 : -1) * this.walk.wide; f.x = f.fromX = x + c * w; f.z = f.fromZ = z - s * w; f.y = 0; f.down = true; f.air = 0; }
    this.x = x; this.z = z; this.phase = 0.05;
  }
  /** `angle` is where the body looks: 0 is +Z and it grows toward +X. `vx`, `vz` in meters per second. */
  move(x: number, z: number, angle: number, vx: number, vz: number, dt: number): void {
    this.landed = -1;
    // The first time, and when the body appears somewhere else.
    if (!((x - this.x) ** 2 + (z - this.z) ** 2 < 2.25)) this.place(x, z, angle);
    this.x = x; this.z = z;
    const { base, perSpeed, wide, lift, liftFast, fast } = this.walk;
    const speed = Math.sqrt(vx * vx + vz * vz);
    const quick = Math.min(1, speed / fast);
    /** Share of the cycle that each foot spends on the ground: running, both are in the air at times. */
    const share = 0.64 - 0.3 * quick;
    const [c, s] = [Math.cos(angle), Math.sin(angle)];
    let rate = speed / (base + perSpeed * speed);
    if (speed < 0.35) {
      // Standing: only a foot that was left behind takes a step.
      let off = 0;
      for (let i = 0; i < 2; i++) { const f = this.feet[i as 0 | 1]; const w = (i ? 1 : -1) * wide; off = Math.max(off, f.down ? Math.hypot(f.x - x - c * w, f.z - z + s * w) : 1); }
      rate = off > 0.16 ? 1.5 : 0;
    }
    this.phase = (this.phase + rate * dt) % 1;
    for (let i = 0; i < 2; i++) {
      const f = this.feet[i as 0 | 1];
      const at = (this.phase + (i ? 0.5 : 0)) % 1;
      if (at < share) {
        if (!f.down) { f.down = true; f.y = 0; f.air = 0; this.landed = i as 0 | 1; }
        continue;
      }
      if (f.down) { f.down = false; f.fromX = f.x; f.fromZ = f.z; }
      f.air = (at - share) / (1 - share);
      // It lands ahead of the body, so that the body passes over it halfway through its time on the ground.
      const ahead = rate ? ((1 - at) + share / 2) / rate : 0;
      const w = (i ? 1 : -1) * wide * (1 - 0.45 * quick);
      const k = f.air * f.air * (3 - 2 * f.air);
      f.x = f.fromX + (x + vx * ahead + c * w - f.fromX) * k; f.z = f.fromZ + (z + vz * ahead - s * w - f.fromZ) * k;
      // The heel comes up early and the foot goes down softly.
      f.y = Math.sin(Math.PI * Math.pow(f.air, 0.72)) * (lift + (liftFast - lift) * quick);
    }
  }
}
