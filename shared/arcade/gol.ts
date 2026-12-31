/** Field and messages of golGMO. Units are meters, with the center of the field at 0,0. Team 0 attacks to the right. */
export const FIELD = { x: 21, z: 12.5, goal: 3.6, deep: 2.2 };
/** Height of the crossbar. */
export const TALL = 2.4;
export const PLAYER_R = 0.75;
export const BALL_R = 0.45;
export const STEP = 1 / 60;
/** Steps between one snapshot and the next. */
export const SEND_EVERY = 2;
export interface GolView {
  me: number; nicks: string[]; /** The last two are the keepers. */ team: (0 | 1)[];
  /** x, z, angle, speed of each one. */ p: [number, number, number, number][];
  ball: [x: number, z: number, y: number]; /** Radians per second around x, y, z. Only when it does not just roll. */ spin?: [number, number, number]; /** Who has the ball, or -1. */ own: number;
  score: [number, number]; leftMs: number; phase: 'ready' | 'play' | 'goal' | 'over'; /** Next goal wins. */ golden: boolean;
  /** Who scored the last goal, or -1. */ scorer: number; /** Grows with every kick, for the sound. */ kicks: number;
}
/** Direction of the stick from -1 to 1, and the buttons. */
export type GolAct = { x: number; z: number; shoot?: boolean; pass?: boolean };
