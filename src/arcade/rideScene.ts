import type { Options } from '../../shared/arcade/protocol.ts';
import { SETTING } from './stadium.ts';
import type { Fill } from './warm.ts';

/** Placeholder until biciGMO and motoGMO are ready. */
export const fill = (_machine: 'bici' | 'moto', _options: Options): Fill => ({ setting: SETTING, add: () => { /* nothing yet */ } });
