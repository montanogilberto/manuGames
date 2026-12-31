/** Field and messages of golGMO. Units are meters, with the center of the field at 0,0. Team 0 attacks to the right. */
export const FIELD = { x: 21, z: 12.5, goal: 3.6, deep: 2.2 };
export const PLAYER_R = 0.75;
export const BALL_R = 0.45;
export const STEP = 1 / 60;
/** Steps between one snapshot and the next. */
export const SEND_EVERY = 2;
export interface GolView {
  me: number; nicks: string[]; /** Players 0 to 2n-1 take turns between teams; then the two keepers. */
  /** x, z, angle, speed of each one. */ p: [number, number, number, number][];
  ball: [x: number, z: number, y: number]; /** Who has the ball, or -1. */ own: number;
  score: [number, number]; leftMs: number; phase: 'ready' | 'play' | 'goal' | 'over'; /** Next goal wins. */ golden: boolean;
  /** Who scored the last goal, or -1. */ scorer: number; /** Grows with every kick, for the sound. */ kicks: number;
}
export const teamOf = (i: number): 0 | 1 => (i % 2) as 0 | 1;
/** Direction of the stick from -1 to 1, and the buttons. */
export type GolAct = { x: number; z: number; shoot?: boolean; pass?: boolean };
