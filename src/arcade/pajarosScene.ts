import type { MapId } from '../../shared/arcade/vuelo.ts';
import { islandSetting } from './skyWorld.ts';
import type { Fill } from './warm.ts';

/** Placeholder until the game is ready. */
export const fill = (_map: MapId): Fill => ({ setting: islandSetting(_map), add: () => { /* nothing yet */ } });
