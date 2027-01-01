import type { PowersView } from './powers.ts';

/** Court and messages of basketGMO. Units are meters, with the center of the court at 0,0. Team 0 attacks to the right. */
export const COURT = { x: 14, z: 7.6, /** Where the ball bounces back. */ fenceX: 15.5, fenceZ: 8.9 };
/** Center of the ring, its size, and the board behind it. */
export const HOOP = { x: 12.35, y: 3.05, r: 0.31 };
export const BOARD = { x: 12.86, low: 2.88, high: 4, half: 0.95 };
/** Distance to the ring of the line of 3, and how far to the side it is near the corners. */
export const ARC = { r: 6.75, z: 6.55 };
export const PLAYER_R = 0.5;
export const BALL_R = 0.17;
export const STEP = 1 / 60;
/** Steps between one snapshot and the next. */
export const SEND_EVERY = 2;
/** Seconds that the bar of a shot takes to fill, and the part of it where the green is centered. */
export const CHARGE = 0.85;
export const GREEN = 0.76;
/** Letting go before this is only a feint. */
export const FEINT = 0.2;
/** Closer than this there is no bar: it goes up to the ring at once. */
export const CLOSE = 2.7;
/** The same, with the power of the great jump. */
export const LEAP_FROM = 6;
/** Seconds to shoot. */
export const SHOT_CLOCK = 20;

export const toHoop = (team: number, x: number, z: number): number => Math.hypot((team === 0 ? 1 : -1) * HOOP.x - x, z);
export const worthOf = (team: number, x: number, z: number): 2 | 3 => (toHoop(team, x, z) > ARC.r || Math.abs(z) > ARC.z ? 3 : 2);
/** Half of the green part of the bar: from far away it is harder. The page draws it and the server judges with it. */
export const greenHalf = (far: number): number => Math.max(0.055, 0.12 - far * 0.0065);

/** What the body is doing: nothing special, filling the bar, going up to the ring, or jumping to block or rebound. */
export type Move = 0 | 1 | 2 | 3;
export type Call = 'two' | 'three' | 'dunk' | 'block' | 'steal' | 'clock';
export interface BasketView {
  me: number; nicks: string[]; team: (0 | 1)[];
  /** x, z, angle, speed, height of the feet and `Move` of each one. */ p: [number, number, number, number, number, Move][];
  ball: [x: number, z: number, y: number]; /** Who has the ball, or -1. */ own: number;
  /** How full the bar of this person is, or -1. */ charge: number;
  score: [number, number]; leftMs: number; phase: 'ready' | 'play' | 'end' | 'over'; /** Next basket wins. */ golden: boolean;
  /** Whole seconds left to shoot. */ clock: number;
  /** The last thing worth saying: its number, what, and who did it, or -1. */ call: [n: number, what: Call, who: number] | null;
  /** They grow with every pass or shot, and every time the ball touches the ring or the board. For the sounds. */ thrown: number; rim: number;
  /** The last slap at the ball: its number, and who. */ slap: [n: number, who: number] | null;
  /** null when it is played without them. */ powers: PowersView | null;
}
/** Direction of the stick from -1 to 1. `shoot` is whether the button is down; `pass`, that it was just pressed. */
export type BasketAct = { x: number; z: number; shoot: boolean; pass?: boolean; power?: boolean; /** Slaps at the ball of a rival. */ attack?: boolean };
