/** What the menu and its server say to each other about the chat room, over a WebSocket. */
import type { SkinId } from './skins.ts';

/** Who may join the matches of a person. Everyone starts in 'private': only people they invite. */
export type Privacy = 'public' | 'group' | 'private';
export const PRIVACIES: readonly Privacy[] = ['private', 'group', 'public'];
export const isPrivacy = (value: unknown): value is Privacy => PRIVACIES.includes(value as Privacy);

export type Channel = 'all' | 'group';

/** The only things that can be said: nobody can ask for, or give, personal details. The server refuses anything else. */
export const PHRASES = {
  hi: '¡Hola! 👋', who: '¿Quién juega?', joinme: '¡Únete a mi partida!', me: '¡Yo juego!', wait: 'Espérenme un momento', ready: '¡Listo!',
  super: 'Vamos a superGMO', fight: 'Vamos a fightGMO', quinto: 'Vamos a Quinto Asalto', kart: 'Vamos a kartGMO', gol: 'Vamos a golGMO', bloques: 'Vamos a bloquesGMO', mesa: 'Vamos a mesaGMO', again: '¿Otra partida?',
  gg: '¡Buena partida! 🏆', nice: '¡Bien hecho! 👏', thanks: '¡Gracias!', yes: 'Sí 👍', no: 'No, gracias', bye: '¡Adiós!',
} as const;
export type PhraseId = keyof typeof PHRASES;
export const isPhrase = (value: unknown): value is PhraseId => typeof value === 'string' && Object.hasOwn(PHRASES, value);

export interface Match { game: string; players: number; max: number; /** This person may enter now. */ open: boolean }
export interface LobbyPerson {
  id: string; nick: string; skin: SkinId; me: boolean; /** Of the same group. */ mate: boolean;
  state: 'online' | 'playing' | 'away';
  game: string | null;
  /** World, level or arena, when the game says it. */ place: string | null;
  /** null = no match, or not for this person. */ match: Match | null;
}
export interface Line { n: number; channel: Channel; person: string; nick: string; skin: SkinId; me: boolean; phrase: PhraseId; /** Relative, so a wrong clock on the device does not matter. */ ago: number }

export type LobbyError = 'BAD_REQUEST' | 'GONE' | 'LOBBY_FULL' | 'NOT_INSIDE' | 'SLOW_DOWN' | 'MATCH_FULL' | 'MATCH_CLOSED' | 'NO_MATCH' | 'NOT_HERE';
export type Ask = 'hello' | 'enter' | 'exit' | 'say' | 'privacy' | 'invite' | 'join' | 'away';

export type ToServer =
  | { t: 'hello'; token: string }
  | { t: 'enter' | 'exit' }
  | { t: 'away'; away: boolean }
  | { t: 'say'; channel: Channel; phrase: PhraseId }
  | { t: 'privacy'; privacy: Privacy }
  | { t: 'invite'; to: string }
  | { t: 'join'; host: string };

export type ToClient =
  | { t: 'room'; inside: boolean; /** People in the room, also for who is outside. */ count: number; privacy: Privacy; people: LobbyPerson[] }
  /** Sent on entering with what was said lately, and then line by line. */
  | { t: 'lines'; fresh: boolean; lines: Line[] }
  | { t: 'invited'; from: string; nick: string; game: string }
  | { t: 'joined'; nick: string; game: string }
  | { t: 'sent'; to: string }
  | { t: 'go'; game: string; code: string }
  | { t: 'refused'; ask: Ask; code: LobbyError };
