/** The arena of roboGMO. The page and the server run the same `walk`; everything else is decided by the server. */
export const STEP = 1 / 60;
export const SEND_EVERY = 3;
export const PILOTS = 4;
export const START_MS = 4000;
/** Half of each side. */
export const ARENA = 23;
export const ROBOT_R = 0.95;
export const LIFE = 100;
/** Meters that the pulse reaches, and seconds that it takes to charge. */
export const PULSE = 8;
export const CHARGE = 16;
/** Seconds from one shot to the next. */
export const FIRE_REST = 0.17;
/** Meters per second of a shot, its seconds, and how high it flies (only for the eyes). */
export const BOLT = { v: 34, life: 0.95, high: 1.25, r: 0.25 } as const;
/** What a shot of the foes and of the colossus flies per second: slow enough to walk away from it. */
export const FOE_BOLT = 14;
/** Free for all: robots to take down, and the longest it lasts. */
export const GOAL = 10;
export const TODOS_MS = 150_000;

/** Round obstacles: x, z, radius, height. To add an arena, add it here and in the settings (protocol.ts). */
export const ARENAS: Record<string, { name: string; land: 'costa' | 'desierto' | 'nieve'; posts: [number, number, number, number][] }> = {
  isla: { name: 'Isla', land: 'costa', posts: [[0, 0, 2.6, 3], [-12, -9, 1.6, 2.4], [12, 9, 1.6, 2.4], [-12, 10, 1.6, 2.4], [12, -10, 1.6, 2.4]] },
  ruinas: { name: 'Ruinas', land: 'desierto', posts: [[0, 0, 2, 3.4], [-8, 0, 1.3, 2.6], [8, 0, 1.3, 2.6], [0, -9, 1.3, 2.6], [0, 9, 1.3, 2.6], [-15, -13, 1.8, 2.2], [15, 13, 1.8, 2.2], [15, -13, 1.8, 2.2], [-15, 13, 1.8, 2.2]] },
  glaciar: { name: 'Glaciar', land: 'nieve', posts: [[0, 0, 3.2, 3], [-14, 0, 2.2, 2.6], [14, 0, 2.2, 2.6], [0, -15, 1.8, 2.4], [0, 15, 1.8, 2.4]] },
};

export interface Robot {
  x: number; z: number; /** Where it aims. */ a: number; vx: number; vz: number;
  /** Seconds left of the dash, and until the next one. */ dash: number; rest: number; dx: number; dz: number;
  /** Seconds until the next shot. */ cool: number; /** From 0 to 1; full, the pulse can be used. */ charge: number;
  /** Seconds until it stands up again; 0 when it is up. */ down: number;
  speed: number; turn: number; power: number;
}
/** Movement, where it aims, and buttons: 1 fire, 2 dash, 4 pulse. */
export type RobotInput = readonly [mx: number, mz: number, a: number, buttons: number];
/** `far`: meters from the center. */
export function newRobot(place: number, [speed, turn, power]: readonly [number, number, number] = [1, 1, 1], far = 7): Robot {
  const a = (place / PILOTS) * Math.PI * 2 + 0.785;
  return { x: Math.sin(a) * far, z: Math.cos(a) * far, a, vx: 0, vz: 0, dash: 0, rest: 0, dx: 0, dz: 0, cool: 0, charge: 0.4, down: 0, speed, turn, power };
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
/** One step. Returns what it did, with the same numbers as the buttons: 1 fired, 2 dashed, 4 pulse. */
export function walk(r: Robot, [mx, mz, a, buttons]: RobotInput, arena: string): number {
  r.dash = Math.max(0, r.dash - STEP); r.rest = Math.max(0, r.rest - STEP * r.turn); r.cool = Math.max(0, r.cool - STEP);
  if (r.down > 0) { r.vx = r.vz = 0; return 0; }
  r.charge = Math.min(1, r.charge + STEP / CHARGE);
  r.a = a;
  let did = 0;
  const size = Math.hypot(mx, mz);
  if (buttons & 2 && r.rest <= 0) { r.dash = 0.2; r.rest = 2; r.dx = size > 0.2 ? mx / size : Math.sin(a); r.dz = size > 0.2 ? mz / size : Math.cos(a); did |= 2; }
  if (buttons & 1 && r.cool <= 0 && r.dash <= 0) { r.cool = FIRE_REST; did |= 1; }
  if (buttons & 4 && r.charge >= 1) { r.charge = 0; did |= 4; }
  const k = 1 - Math.exp(-12 * STEP);
  if (r.dash > 0) { r.vx = r.dx * 25; r.vz = r.dz * 25; } else { const top = (7.6 * r.speed) / Math.max(1, size); r.vx += (mx * top - r.vx) * k; r.vz += (mz * top - r.vz) * k; }
  r.x += r.vx * STEP; r.z += r.vz * STEP;
  keepIn(r, ROBOT_R, arena);
  return did;
}
/** Nothing solid between two points, for something `r` wide. */
export function clear(ax: number, az: number, bx: number, bz: number, arena: string, r: number = BOLT.r): boolean {
  const [dx, dz] = [bx - ax, bz - az];
  const long = dx * dx + dz * dz || 1;
  return ARENAS[arena]!.posts.every(([x, z, wide]) => { const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / long)); return Math.hypot(ax + dx * t - x, az + dz * t - z) >= wide + r; });
}
/** Where to aim so that a shot meets something that moves. */
export function lead(x: number, z: number, tx: number, tz: number, vx: number, vz: number, speed: number): number {
  const t = Math.min(0.9, Math.hypot(tx - x, tz - z) / speed);
  return Math.atan2(tx + vx * t - x, tz + vz * t - z);
}

/** What can be picked up: 0 repair, 1 charge, 2 stronger shots, 3 armor, 4 ice for the foes (only with waves). */
export type Gift = 0 | 1 | 2 | 3 | 4;
export const GIFTS: Record<Gift, { name: string; color: number }> = { 0: { name: 'Reparación', color: 0x57ff8e }, 1: { name: 'Pulso listo', color: 0x5fc8ff }, 2: { name: '¡Súper disparo!', color: 0xff7a2e }, 3: { name: '¡Armadura!', color: 0xc58bff }, 4: { name: '¡Máquinas congeladas!', color: 0xe8fbff } };
/** Seconds of stronger shots, what an armor takes, and seconds of ice. */
export const STRONG = 8;
export const ARMOR = 60;
export const FROZEN = 3.5;

export type Foe = 0 | 1 | 2;
/** Radius, life and meters per second of each kind of foe. */
export const FOES: Record<Foe, { r: number; life: number; speed: number }> = { 0: { r: 0.85, life: 30, speed: 5.8 }, 1: { r: 1, life: 50, speed: 3.4 }, 2: { r: 2.6, life: 2800, speed: 2.4 } };
/** Meters that the stomp of the colossus reaches, from its center. */
export const STOMP = 7.5;

export interface RobotsView {
  mode: 'oleadas' | 'todos'; arena: string; me: number; nicks: string[]; /** Below zero, the countdown. */ t: number; /** Free for all: what is left. */ leftMs: number;
  /** x, z, aim, life, marks (1 down, 2 dash, 4 firing, 8 just hit, 16 with its shield or armor, 32 with stronger shots), points. */ k: [number, number, number, number, number, number][];
  /** id, kind (0 buzzer, 1 shooter, 2 colossus), x, z, angle, life from 0 to 1, marks (1 about to shoot, 2 about to stomp, 4 just hit, 8 arriving, 16 frozen). */ foes: [number, Foe, number, number, number, number, number][];
  /** id, x, z, angle, seat or -1 for the foes. */ shots: [number, number, number, number, number][];
  /** x, z and kind. */ gifts: [number, number, Gift][];
  /** id, x, z, and seat or -1 for the colossus, of each pulse of the last moment. */ pulses: [number, number, number, number][];
  wave: number; waves: number; /** Seconds until the next wave, or 0. */ pause: number; /** Foes of this wave still to beat. */ left: number; /** Times that the team can still stand up. */ spares: number;
  /** In waves, whether the arena was defended; null until it is known. */ won: boolean | null;
  mine: { ack: number; robot: Robot } | null;
  /** The last moments, when nothing counts anymore. */ ended: boolean; over: boolean;
}
export type RobotsAct = { n: number; i: RobotInput[] };
