/** The arena of roboGMO. The page and the server run the same `walk`; everything else is decided by the server. */
export const STEP = 1 / 60;
export const SEND_EVERY = 3;
export const PILOTS = 4;
/** Half of each side. */
export const ARENA = 23;
export const ROBOT_R = 0.95;
export const LIFE = 100;
/** Meters that the pulse reaches. */
export const PULSE = 8;

/** Round obstacles: x, z, radius, height. To add an arena, add it here and in the settings (protocol.ts). */
export const ARENAS: Record<string, { name: string; land: 'costa' | 'desierto' | 'nieve'; posts: [number, number, number, number][] }> = {
  isla: { name: 'Isla', land: 'costa', posts: [[0, 0, 2.6, 3], [-12, -9, 1.6, 2.4], [12, 9, 1.6, 2.4], [-12, 10, 1.6, 2.4], [12, -10, 1.6, 2.4]] },
  ruinas: { name: 'Ruinas', land: 'desierto', posts: [[0, 0, 2, 3.4], [-8, 0, 1.3, 2.6], [8, 0, 1.3, 2.6], [0, -9, 1.3, 2.6], [0, 9, 1.3, 2.6], [-15, -13, 1.8, 2.2], [15, 13, 1.8, 2.2], [15, -13, 1.8, 2.2], [-15, 13, 1.8, 2.2]] },
  glaciar: { name: 'Glaciar', land: 'nieve', posts: [[0, 0, 3.2, 3], [-14, 0, 2.2, 2.6], [14, 0, 2.2, 2.6], [0, -15, 1.8, 2.4], [0, 15, 1.8, 2.4]] },
};

export interface Robot {
  x: number; z: number; /** Where it aims. */ a: number; vx: number; vz: number;
  /** Seconds left of the dash, and until the next one. */ dash: number; rest: number; dx: number; dz: number;
  /** Seconds until it stands up again; 0 when it is up. */ down: number;
  speed: number; turn: number; power: number;
}
/** Movement, where it aims, and buttons: 1 fire, 2 dash, 4 pulse. */
export type RobotInput = readonly [mx: number, mz: number, a: number, buttons: number];
export function newRobot(place: number, [speed, turn, power]: readonly [number, number, number] = [1, 1, 1]): Robot {
  const a = (place / PILOTS) * Math.PI * 2 + 0.785;
  return { x: Math.sin(a) * 7, z: Math.cos(a) * 7, a, vx: 0, vz: 0, dash: 0, rest: 0, dx: 0, dz: 0, down: 0, speed, turn, power };
}
/** Keeps something round out of the walls and the obstacles. true = it touched one. */
export function keepIn(o: { x: number; z: number }, r: number, arena: string): boolean {
  let hit = false;
  const most = ARENA - r;
  if (Math.abs(o.x) > most) { o.x = Math.sign(o.x) * most; hit = true; }
  if (Math.abs(o.z) > most) { o.z = Math.sign(o.z) * most; hit = true; }
  for (const [x, z, wide] of ARENAS[arena]!.posts) {
    const [dx, dz] = [o.x - x, o.z - z];
    const far = Math.hypot(dx, dz);
    if (far >= wide + r) continue;
    const k = (wide + r) / (far || 1);
    o.x = x + (far ? dx : 1) * k; o.z = z + dz * k; hit = true;
  }
  return hit;
}
export function walk(r: Robot, [mx, mz, a, buttons]: RobotInput, arena: string): void {
  r.dash = Math.max(0, r.dash - STEP); r.rest = Math.max(0, r.rest - STEP * r.turn);
  if (r.down > 0) { r.vx = r.vz = 0; return; }
  r.a = a;
  const size = Math.hypot(mx, mz);
  if (buttons & 2 && r.rest <= 0) { r.dash = 0.2; r.rest = 2; r.dx = size > 0.2 ? mx / size : Math.sin(a); r.dz = size > 0.2 ? mz / size : Math.cos(a); }
  const k = 1 - Math.exp(-12 * STEP);
  if (r.dash > 0) { r.vx = r.dx * 25; r.vz = r.dz * 25; } else { const top = (7.6 * r.speed) / Math.max(1, size); r.vx += (mx * top - r.vx) * k; r.vz += (mz * top - r.vz) * k; }
  r.x += r.vx * STEP; r.z += r.vz * STEP;
  keepIn(r, ROBOT_R, arena);
}

export type Foe = 0 | 1 | 2;
export interface RobotsView {
  mode: 'oleadas' | 'todos'; arena: string; me: number; nicks: string[]; /** Below zero, the countdown. */ t: number; leftMs: number;
  /** x, z, aim, life, marks (1 down, 2 dash, 4 firing, 8 just hit), points. */ k: [number, number, number, number, number, number][];
  /** id, kind (0 buzzer, 1 shooter, 2 colossus), x, z, angle, life from 0 to 1. */ foes: [number, Foe, number, number, number, number][];
  /** id, x, z, angle, seat or -1 for the foes. */ shots: [number, number, number, number, number][];
  /** x, z, 0 repair or 1 charge. */ gifts: [number, number, number, 0 | 1][];
  /** id, x, z of each pulse of the last moment. */ pulses: [number, number, number][];
  wave: number; waves: number; /** Seconds until the next wave, or 0. */ pause: number; won: boolean | null;
  mine: { ack: number; robot: Robot; /** From 0 to 1; full, the pulse can be used. */ charge: number } | null;
  over: boolean;
}
export type RobotsAct = { n: number; i: RobotInput[] };
