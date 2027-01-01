import { BALL, PUDDLE, WET, type Soil } from './ball.ts';
import type { PowersView } from './powers.ts';

/** Field and messages of golGMO. Units are meters, with the center of the field at 0,0. Team 0 attacks to the right. */
export const FIELD = { x: 21, z: 12.5, goal: 3.6, deep: 2.2 };
/** Height of the crossbar. */
export const TALL = 2.4;
export const PLAYER_R = 0.75;
export const BALL_R = 0.45;
export const STEP = 1 / 60;
/** Steps between one snapshot and the next. */
export const SEND_EVERY = 2;
/** Puddles when it rains: x, z and radius. Each has its pair on the other side, so that no team has more. */
export const PUDDLES: readonly (readonly [x: number, z: number, r: number])[] = [[7, -6, 2.1], [-7, 6, 2.1], [12.5, 4.5, 1.7], [-12.5, -4.5, 1.7], [2.5, 8.8, 1.5], [-2.5, -8.8, 1.5]];
export const inPuddle = (x: number, z: number): boolean => PUDDLES.some(([px, pz, r]) => (x - px) ** 2 + (z - pz) ** 2 < r * r);
export const soilAt = (x: number, z: number, rain: boolean): Soil => (!rain ? BALL : inPuddle(x, z) ? PUDDLE : WET);
export interface GolView {
  me: number; nicks: string[]; /** The last two are the keepers. */ team: (0 | 1)[];
  /** x, z, angle, speed of each one. */ p: [number, number, number, number][];
  ball: [x: number, z: number, y: number]; /** Radians per second around x, y, z. Only when it does not just roll. */ spin?: [number, number, number]; /** Who has the ball, or -1. */ own: number;
  score: [number, number]; leftMs: number; phase: 'ready' | 'play' | 'goal' | 'over'; /** Next goal wins. */ golden: boolean;
  /** Who scored the last goal, or -1. */ scorer: number; /** Grows with every kick, for the sound. */ kicks: number;
  /** What each one is doing: 0 nothing special, 1 sliding for the ball, 2 on the ground after it, 3 and 4 diving to its left and to its right, 5 with the ball in its hands. */ act: number[];
  /** How far this person has loaded the shot or the pass, from 0 to 1. */ charge: number;
  /** Who a super pass is flying to, or -1. */ guided: number;
  /** null when it is played without them. */ powers: PowersView | null;
}
/** Direction of the stick from -1 to 1, and the buttons. */
export type GolAct = { x: number; z: number; shoot?: boolean; pass?: boolean; /** Which button is still down: 1 shoot, 2 pass. It goes stronger, or higher, when it is let go. */ hold?: 0 | 1 | 2; power?: boolean; /** Slides to take the ball. */ attack?: boolean };
