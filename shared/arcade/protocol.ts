import type { SkinId } from '../skins.ts';

/** What the games that live inside manuGames say to their server, over the WebSocket /api/arcade. Every game shares the rooms. */

import type { EffectId } from './effects.ts';
import type { LookId } from './progress.ts';

export type ArcadeId = 'kartgmo' | 'golgmo' | 'basketgmo' | 'avionesgmo' | 'pajarosgmo' | 'bicigmo' | 'motogmo' | 'patinetagmo' | 'robogmo' | 'bloquesgmo' | 'mesagmo';

/** A setting of a room. The first value is the default. */
export interface Setting { label: string; values: Record<string, string>; /** Only matters when another setting has this value. */ when?: [setting: string, value: string] }
export type Options = Record<string, string>;

const MAP: Setting = { label: 'Lugar', values: { islas: 'Islas', canon: 'Cañón', glaciar: 'Glaciar' } };
const BOTS: Setting = { label: 'Lugares vacíos', values: { si: 'Juega la computadora', no: 'Solo personas' } };

export const SETTINGS: Record<ArcadeId, Record<string, Setting>> = {
  kartgmo: {
    track: { label: 'Pista', values: { costa: 'Costa', desierto: 'Desierto', nieve: 'Nieve' } },
    laps: { label: 'Vueltas', values: { 3: '3', 2: '2', 5: '5' } },
    bots: BOTS,
  },
  golgmo: {
    size: { label: 'Equipos', values: { 2: '2 contra 2', 1: '1 contra 1', 3: '3 contra 3' } },
    sides: { label: 'Las personas juegan', values: { contra: 'Unas contra otras', juntas: 'En el mismo equipo' } },
    minutes: { label: 'Duración', values: { 2: '2 minutos', 3: '3 minutos', 5: '5 minutos' } },
    referee: { label: 'Árbitro', values: { faltas: 'Faltas y tarjetas', todo: 'También fuera de lugar', no: 'Sin árbitro' } },
    weather: { label: 'Clima', values: { despejado: 'Despejado', lluvia: 'Lluvia' } },
    powers: { label: 'Poderes', values: { si: 'Con poderes', no: 'Sin poderes' } },
    bots: BOTS,
  },
  basketgmo: {
    size: { label: 'Equipos', values: { 2: '2 contra 2', 1: '1 contra 1', 3: '3 contra 3' } },
    sides: { label: 'Las personas juegan', values: { contra: 'Unas contra otras', juntas: 'En el mismo equipo' } },
    minutes: { label: 'Duración', values: { 2: '2 minutos', 3: '3 minutos', 5: '5 minutos' } },
    powers: { label: 'Poderes', values: { si: 'Con poderes', no: 'Sin poderes' } },
    bots: BOTS,
  },
  avionesgmo: {
    map: MAP,
    play: { label: 'Juego', values: { carrera: 'Carrera de aros', combate: 'Combate de pintura' } },
    laps: { label: 'Vueltas', values: { 3: '3', 2: '2', 1: '1' }, when: ['play', 'carrera'] },
    minutes: { label: 'Duración', values: { 2: '2 minutos', 3: '3 minutos', 5: '5 minutos' }, when: ['play', 'combate'] },
    bots: BOTS,
  },
  pajarosgmo: {
    map: MAP,
    minutes: { label: 'Duración', values: { 2: '2 minutos', 3: '3 minutos', 5: '5 minutos' } },
    bots: BOTS,
  },
  bicigmo: {
    track: { label: 'Ruta', values: { bahia: 'Bahía', canon: 'Cañón', fiordo: 'Fiordo', costa: 'Costa', desierto: 'Desierto', nieve: 'Nieve' } },
    laps: { label: 'Vueltas', values: { 2: '2', 1: '1', 3: '3' } },
    bots: BOTS,
  },
  motogmo: {
    track: { label: 'Pista', values: { canon: 'Cañón', bahia: 'Bahía', fiordo: 'Fiordo' } },
    laps: { label: 'Vueltas', values: { 3: '3', 2: '2', 5: '5' } },
    bots: BOTS,
  },
  patinetagmo: {
    park: { label: 'Parque', values: { playa: 'Playa', oasis: 'Oasis', hielo: 'Hielo' } },
    minutes: { label: 'Duración', values: { 2: '2 minutos', 1: '1 minuto', 3: '3 minutos' } },
    powers: { label: 'Poderes', values: { si: 'Con poderes', no: 'Sin poderes' } },
    bots: BOTS,
  },
  robogmo: {
    mode: { label: 'Juego', values: { oleadas: 'Juntos contra oleadas', todos: 'Todos contra todos' } },
    arena: { label: 'Arena', values: { isla: 'Isla', ruinas: 'Ruinas', glaciar: 'Glaciar' } },
    bots: BOTS,
  },
  bloquesgmo: {
    minutes: { label: 'Duración', values: { 3: '3 minutos', 2: '2 minutos', 5: '5 minutos' } },
  },
  mesagmo: {
    play: { label: 'Juego', values: { loteria: 'Lotería', memorama: 'Memorama', damas: 'Damas' } },
    win: { label: 'Se gana con', values: { linea: 'Línea o esquinas', llena: 'Tabla llena' }, when: ['play', 'loteria'] },
    pace: { label: 'Velocidad', values: { normal: 'Normal', lento: 'Lenta', rapido: 'Rápida' }, when: ['play', 'loteria'] },
    pairs: { label: 'Pares', values: { 12: '12', 8: '8', 15: '15' }, when: ['play', 'memorama'] },
    bots: BOTS,
  },
};
export const isArcade = (value: unknown): value is ArcadeId => typeof value === 'string' && Object.hasOwn(SETTINGS, value);

/** Unknown or missing settings take `base`, or the default. */
export function optionsOf(game: ArcadeId, raw: unknown, base: Options = {}): Options {
  const given = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  return Object.fromEntries(Object.entries(SETTINGS[game]).map(([name, { values }]) => {
    const ok = (v: unknown): v is string => typeof v === 'string' && Object.hasOwn(values, v);
    // Number-like keys are sorted by JavaScript, so the default of those is written here.
    const first = { laps: game === 'bicigmo' ? '2' : '3', size: '2', minutes: game === 'bloquesgmo' ? '3' : '2', pairs: '12' }[name] ?? Object.keys(values)[0]!;
    return [name, ok(given[name]) ? given[name] : ok(base[name]) ? base[name] : first];
  }));
}

export interface RoomPlayer { nick: string; me: boolean; host: boolean; /** Connected right now. */ here: boolean; /** In this game; null when it is not known. */ level: number | null; /** Skins of their powers for this game. */ effects: EffectId[] }
/** One line of the final table, already sorted. */
export interface Result { nick: string; me: boolean; place: number; note: string }
export interface RoomView {
  t: 'room'; game: ArcadeId; code: string; phase: 'lobby' | 'playing' | 'over'; options: Options;
  players: RoomPlayer[]; /** People that this game takes; the rest watch. */ max: number;
  /** Why it cannot start yet, or null. */ missing: 'PLAYERS' | null;
  /** Number of the match in this room: a new one starts from zero. */ n: number;
  results: Result[] | null;
  /** Stage of the campaign that is being played, or null for a free match. */ stage: number | null;
  /** At the end of a stage: whether this person passed it. */ passed: boolean | null;
  /** Look of each seat of the match (see progress.ts). */ looks: LookId[];
  /** Looks of the powers of each seat (see effects.ts). */ effects: EffectId[][];
}

/** Someone of the group with the menu open, who can be invited without sharing the code. */
export interface Mate { id: string; nick: string; skin: SkinId; /** Game they are in. */ game: string | null; /** Invited a moment ago: not again yet. */ invited: boolean }

export type ArcadeError = 'LOCKED' | 'BAD_REQUEST' | 'NO_ROOM' | 'ROOM_FULL' | 'SERVER_BUSY' | 'RATE_LIMITED' | 'NOT_HOST' | 'PLAYERS' | 'ELSEWHERE' | 'NOT_HERE' | 'SLOW_DOWN';
export type ToArcade =
  | { t: 'create'; game: ArcadeId; nick: string; ticket: string; options: Options }
  | { t: 'enter'; game: ArcadeId; code: string; nick: string; ticket: string }
  /** Takes back a seat after a reload or a cut. */
  | { t: 'back'; code: string; key: string }
  | { t: 'options'; options: Options }
  /** Shows the wallet, to know their level and look. */
  | { t: 'card'; wallet: string }
  /** With a stage, it is played instead of the options of the room. */
  | { t: 'start'; stage?: number }
  | { t: 'lobby' | 'leave' }
  /** Sends an invitation to the menu of someone of the group. */
  | { t: 'invite'; to: string }
  | { t: 'do'; a: unknown };
export type FromArcade =
  | RoomView
  /** Who the host can invite. null = not the host, or not connected in the menu. */
  | { t: 'mates'; mates: Mate[] | null }
  /** Proves who is in this seat. Only its owner gets it. */
  | { t: 'seat'; code: string; key: string }
  | { t: 'state'; n: number; s: unknown }
  /** GMUs won in the match that just ended. `prize` is what collects them, once. */
  | { t: 'prize'; coins: number; prize: string }
  | { t: 'refused'; ask: string; code: ArcadeError };
