import type { ArcadeId } from '../../shared/arcade/protocol.ts';
import { aviones } from './aviones.ts';
import { basket } from './basket.ts';
import { bici } from './bici.ts';
import { bloques } from './bloques.ts';
import { gol } from './gol.ts';
import { kart } from './kart.ts';
import { mesa } from './mesa.ts';
import { moto } from './moto.ts';
import { pajaros } from './pajaros.ts';
import { patineta } from './patineta.ts';
import { robo } from './robo.ts';
import type { Kind } from './rooms.ts';

export const KINDS: Record<ArcadeId, Kind> = { kartgmo: kart, golgmo: gol, basketgmo: basket, avionesgmo: aviones, pajarosgmo: pajaros, bicigmo: bici, motogmo: moto, patinetagmo: patineta, robogmo: robo, bloquesgmo: bloques, mesagmo: mesa };
