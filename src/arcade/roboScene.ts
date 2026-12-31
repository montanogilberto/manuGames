import type { Options } from '../../shared/arcade/protocol.ts';
import { SETTING } from './stadium.ts';
import type { Fill } from './warm.ts';

/** Placeholder until the game is ready. */
export const fill = (_options: Options): Fill => ({ setting: SETTING, add: () => { /* nothing yet */ } });
