import type { ArcadeId } from '../../shared/arcade/protocol.ts';
import { bloques } from './bloques.ts';
import { gol } from './gol.ts';
import { kart } from './kart.ts';
import { mesa } from './mesa.ts';
import type { Kind } from './rooms.ts';

export const KINDS: Record<ArcadeId, Kind> = { kartgmo: kart, golgmo: gol, bloquesgmo: bloques, mesagmo: mesa };
