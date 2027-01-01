/** How a player runs: legs push only so much, so it takes time to start, to stop and to turn. Meters, seconds and radians; angle 0 looks to +Z and grows toward +X. */
export interface Runner { vx: number; vz: number; a: number; /** From 0 to 1: how long it has been running straight, which gives the last bit of speed. */ stride: number }
export const LEGS = {
  /** Meters per second gained in each second from a stand, and the share of that push lost at full speed. */ push: 27, tired: 0.6,
  /** Lost when braking, and turned to the sides: the turn is wider the faster it runs. */ brake: 32, side: 34,
  /** Seconds of running straight to reach the sprint, and how much faster it is. */ wind: 1.3, sprint: 1.1,
  /** Radians per second that the body turns, still and at full speed. */ spin: 15, spinFast: 7,
};
const turnTo = (from: number, to: number) => { const d = (to - from) % (2 * Math.PI); return d > Math.PI ? d - 2 * Math.PI : d < -Math.PI ? d + 2 * Math.PI : d; };

/** `mx`, `mz`: where it wants to go, up to 1. `max`: its speed. `face`: where to look instead of where it goes. `grip`: what the boots hold of what they hold on dry grass. */
export function run(p: Runner, mx: number, mz: number, max: number, dt: number, face?: number, grip = 1): void {
  const v = Math.hypot(p.vx, p.vz);
  const size = Math.hypot(mx, mz);
  // The way it goes now; from a stand, the way it wants.
  const [ux, uz] = v > 0.4 ? [p.vx / v, p.vz / v] : size > 0.01 ? [mx / size, mz / size] : [0, 1];
  const straight = size > 0.8 && v > 0.5 * max && (mx * ux + mz * uz) / size > 0.92;
  p.stride = Math.max(0, Math.min(1, p.stride + (straight ? dt / LEGS.wind : -dt * 4)));
  const top = max * (1 + (LEGS.sprint - 1) * p.stride);
  const [dx, dz] = [mx * top - p.vx, mz * top - p.vz];
  const [along, across] = [dx * ux + dz * uz, dx * uz - dz * ux];
  const push = LEGS.push * grip * (1 - LEGS.tired * Math.min(1, v / Math.max(max, 1)));
  const go = Math.max(-LEGS.brake * grip * dt, Math.min(push * dt, along));
  const cut = Math.max(-LEGS.side * grip * dt, Math.min(LEGS.side * grip * dt, across));
  p.vx += ux * go + uz * cut; p.vz += uz * go - ux * cut;
  const want = face ?? (size > 0.15 ? Math.atan2(mx, mz) : p.a);
  const most = (LEGS.spin + (LEGS.spinFast - LEGS.spin) * Math.min(1, v / 8.6)) * dt;
  p.a += Math.max(-most, Math.min(most, turnTo(p.a, want)));
}
