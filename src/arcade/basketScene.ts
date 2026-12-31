import { SETTING } from './stadium.ts';
import type { Fill } from './warm.ts';

/** Placeholder until the game is ready. */
export const fill = (): Fill => ({ setting: SETTING, add: () => { /* nothing yet */ } });
