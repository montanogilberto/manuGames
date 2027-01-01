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
/** Penalty area: meters from the goal line, half of its width, and where the ball is put for a penalty. */
export const AREA = { x: 6, z: 6.5, spot: 5 };
/** Inside the area that `team` defends. */
export const inArea = (x: number, z: number, team: number): boolean => (team === 0 ? -x : x) > FIELD.x - AREA.x && Math.abs(z) < AREA.z;
/** Whoever of `team` is ahead of this X is offside: the last rival but one, the ball, or the middle of the field, whatever is farther. */
export function offsideLine(men: readonly ({ x: number; team: number } | null)[], team: number, ball: number): number {
  const s = team === 0 ? 1 : -1;
  const last = men.flatMap((o) => (o && o.team !== team ? [o.x * s] : [])).sort((a, b) => b - a)[1] ?? -Infinity;
  return Math.max(last, ball * s, 0) * s;
}
/** What the referee called: a foul, a penalty or an offside. */
export interface Call { kind: 'falta' | 'penal' | 'fuera'; /** Who did it, and to whom; -1 when to nobody. */ by: number; on: number; x: number; z: number; /** 0 none, 1 yellow, 2 red, 3 red for the second yellow. */ card: 0 | 1 | 2 | 3; /** Who kicks. */ kicker: number }
export interface GolView {
  me: number; nicks: string[]; /** The last two are the keepers. */ team: (0 | 1)[];
  /** x, z, angle, speed of each one. */ p: [number, number, number, number][];
  ball: [x: number, z: number, y: number]; /** Radians per second around x, y, z. Only when it does not just roll. */ spin?: [number, number, number]; /** Who has the ball, or -1. */ own: number;
  score: [number, number]; leftMs: number; phase: 'ready' | 'play' | 'goal' | 'over' | /** The referee has stopped it. */ 'foul' | /** Free kick or penalty, about to be taken. */ 'set'; /** Next goal wins. */ golden: boolean;
  /** Who scored the last goal, or -1. */ scorer: number; /** Grows with every kick, for the sound. */ kicks: number;
  /** What each one is doing: 0 nothing special, 1 sliding for the ball, 2 on the ground after it, 3 and 4 diving to its left and to its right, 5 with the ball in its hands, 6 sent off. */ act: number[];
  /** How far this person has loaded the shot or the pass, from 0 to 1. */ charge: number;
  /** Who a super pass is flying to, or -1. */ guided: number;
  /** null when it is played without them. */ powers: PowersView | null;
  /** null when it is played without one. */ law: { call: Call | null; /** Grows each time that the referee lets it go on after a foul. */ advantage: number; /** Yellow cards of each one. */ yellow: number[]; /** Seconds until this person comes back, if they were sent off. */ out: number; offside: boolean } | null;
}
/** Direction of the stick from -1 to 1, and the buttons. */
export type GolAct = { x: number; z: number; shoot?: boolean; pass?: boolean; /** Which button is still down: 1 shoot, 2 pass. It goes stronger, or higher, when it is let go. */ hold?: 0 | 1 | 2; power?: boolean; /** Slides to take the ball. */ attack?: boolean };
