import type { Kind } from './rooms.ts';

/** Placeholder until the game is ready. */
export const patineta: Kind = {
  tick: 100, every: 1, min: 1, max: () => 6, seats: (_, people) => people, place: () => 'Muy pronto',
  create: (nicks) => ({ act() { /* nothing yet */ }, step() { /* nothing yet */ }, view: () => null, cover() { /* nothing yet */ }, results: () => nicks.map((_, seat) => ({ seat, place: 1, note: '' })) }),
};
