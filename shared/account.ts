/** What the menu and its server say to each other about accounts. An account holds a profile and no personal data. */
import { isNick } from './friends.ts';
import { isSkin, type SkinId } from './skins.ts';

export interface Profile { nick: string; skin: SkinId; favorites: string[]; recent: string[] }
export type AccountError = 'BAD_REQUEST' | 'BAD_CODE' | 'RATE_LIMITED' | 'UNAVAILABLE';

const MAX_GAMES = 30;
/** Ids of games. The list of the menu changes, so an unknown one is kept: only its shape is checked. */
const isGames = (v: unknown): v is string[] => Array.isArray(v) && v.length <= MAX_GAMES && v.every((id) => typeof id === 'string' && /^[a-z0-9-]{1,24}$/.test(id));

/** Copies only the known fields. null = not a valid profile. */
export function profileOf(raw: unknown): Profile | null {
  const { nick, skin, favorites, recent } = (raw ?? {}) as Record<string, unknown>;
  return isNick(nick) && isSkin(skin) && isGames(favorites) && isGames(recent) ? { nick, skin, favorites, recent } : null;
}

// Without 0, O, 1, I or L, which are easy to confuse when copying by hand. 16 letters are about 79 bits: they cannot be guessed.
const LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const LENGTH = 16;
export function newCode(): string {
  let code = '';
  // Bytes from 248 up are left out, so that every letter is equally likely.
  while (code.length < LENGTH) for (const b of crypto.getRandomValues(new Uint8Array(LENGTH))) if (b < 248 && code.length < LENGTH) code += LETTERS[b % LETTERS.length];
  return code;
}
export const cleanCode = (text: string): string => text.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, LENGTH);
export const isCode = (v: unknown): v is string => typeof v === 'string' && v.length === LENGTH && [...v].every((c) => LETTERS.includes(c));
/** ABCD-EFGH-JKMN-PQRS */
export const prettyCode = (code: string): string => code.match(/.{1,4}/g)?.join('-') ?? '';
