import type { ArcadeId } from '../../shared/arcade/protocol.ts';
import { aviones } from './aviones.ts';
import { basket } from './basket.ts';
import { bloques } from './bloques.ts';
import { gol } from './gol.ts';
import { kart } from './kart.ts';
import { mesa } from './mesa.ts';
import { pajaros } from './pajaros.ts';
import type { Kind } from './rooms.ts';

export const KINDS: Record<ArcadeId, Kind> = { kartgmo: kart, golgmo: gol, basketgmo: basket, avionesgmo: aviones, pajarosgmo: pajaros, bloquesgmo: bloques, mesagmo: mesa };
