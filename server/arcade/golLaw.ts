import { FIELD, inArea, offsideLine } from '../../shared/arcade/gol.ts';

/** The rules of the referee of golGMO. Only numbers; `gol.ts` stops the match and puts the players in their places. */
interface Man { x: number; z: number; a: number; team: 0 | 1; keeper: boolean; /** Seconds left of being sent off. */ out: number }
export type Card = 0 | 1 | 2;
export interface Foul { by: number; on: number; x: number; z: number; penalty: boolean; /** What it deserves by itself, without counting the ones before. */ card: Card }

const turn = (from: number, to: number) => { const d = (to - from) % (2 * Math.PI); return d > Math.PI ? d - 2 * Math.PI : d < -Math.PI ? d + 2 * Math.PI : d; };
/** From the front or from the side a slide is clean. Behind this angle, in radians from where the rival looks, it is a foul; behind the second one, also a card. */
export const BEHIND = { foul: 2.3, card: 2.95 };
/** From 0, in front of `on`, to PI, right behind. */
export const behind = (by: Man, on: Man): number => Math.abs(turn(on.a, Math.atan2(by.x - on.x, by.z - on.z)));
/** Only the keeper was left to beat, near the goal. */
export function clear(men: readonly Man[], on: number, by: number): boolean {
  const p = men[on]!;
  const goal = (p.team === 0 ? 1 : -1) * FIELD.x;
  if (Math.abs(goal - p.x) > 12 || Math.abs(p.z) > 7) return false;
  return !men.some((o, i) => i !== by && o.team !== p.team && !o.keeper && o.out <= 0 && Math.abs(goal - o.x) < Math.abs(goal - p.x));
}
/** A slide reaches a rival: null when it is clean. `had`: the rival had the ball; `ball`: meters from whoever slides to the ball. */
export function judge(men: readonly Man[], by: number, on: number, had: boolean, ball: number): Foul | null {
  const [p, o] = [men[by]!, men[on]!];
  const back = behind(p, o);
  // Two that go for the same ball can crash.
  if (had ? back < BEHIND.foul : ball < 1.5) return null;
  const penalty = inArea(o.x, o.z, p.team);
  const last = had && clear(men, on, by);
  return { by, on, x: o.x, z: o.z, penalty, card: last && !penalty ? 2 : last || (had ? back > BEHIND.card : ball > 4) ? 1 : 0 };
}
/** Who is offside when `by` plays the ball from `x`. They can stay there; it is only a fault if they play it. */
export function offside(men: readonly Man[], by: number, x: number): number[] {
  const { team } = men[by]!;
  const s = team === 0 ? 1 : -1;
  const line = offsideLine(men.map((o) => (o.out > 0 ? null : o)), team, x);
  // Half a meter of doubt goes to whoever attacks.
  return men.flatMap((o, i) => (i !== by && o.team === team && !o.keeper && o.out <= 0 && o.x * s > line * s + 0.5 ? [i] : []));
}
