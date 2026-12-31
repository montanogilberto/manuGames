/** What the menu and its server say to each other about who is connected. */
import type { Privacy } from './lobby.ts';
import type { SkinId } from './skins.ts';

export interface Room { game: string; /** Only its owner sees it; anyone else gets it by joining, once the server has checked there is a seat. */ code: string | null; /** Whether there is a seat. */ open: boolean; players: number; max: number; /** Relative, so a wrong clock on the device does not matter. */ closesInMs: number }
export interface Person { id: string; nick: string; skin: SkinId; me: boolean; /** Game opened from the menu. */ game: string | null; room: Room | null }
export interface Group { group: string; nick: string; /** Tells a registered game who is playing, without giving it the session. */ ticket: string; privacy: Privacy; people: Person[] }
export interface Connected extends Group { token: string }
export type FriendsError = 'BAD_REQUEST' | 'GROUP_INVALID' | 'GROUP_FULL' | 'SERVER_BUSY' | 'RATE_LIMITED' | 'GONE' | 'NOT_FOUND';

/** Room codes of every game look like this. */
export const ROOM_CODE = /^[A-Z0-9]{6}$/;

// Nicknames are only built from these words: nobody can write a real name, an insult or a message in one.
const ANIMALS = ['Jaguar', 'Halcón', 'Lobo', 'Tigre', 'Zorro', 'Delfín', 'Búho', 'Colibrí', 'Axolote', 'Quetzal', 'Coyote', 'Puma', 'Tucán', 'Mapache', 'Tortuga', 'Iguana', 'Cangrejo', 'Pulpo', 'Venado', 'Armadillo'];
const TRAITS = ['Veloz', 'Valiente', 'Feliz', 'Audaz', 'Gigante', 'Brillante', 'Elegante', 'Genial', 'Fuerte', 'Ágil', 'Rebelde', 'Invisible', 'Amable', 'Tenaz', 'Celeste', 'Radiante'];

const pick = <T>(list: readonly T[]): T => list[crypto.getRandomValues(new Uint32Array(1))[0]! % list.length]!;
const NUMBERS = Array.from({ length: 90 }, (_, i) => i + 10);
export const randomNick = (): string => `${pick(ANIMALS)} ${pick(TRAITS)} ${pick(NUMBERS)}`;
export function isNick(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const [animal, trait, number, ...rest] = value.split(' ');
  return rest.length === 0 && ANIMALS.includes(animal!) && TRAITS.includes(trait!) && NUMBERS.some((n) => String(n) === number);
}

// Without 0, O, 1, I or L, which are easy to confuse when someone reads the code aloud.
const LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const GROUP_LENGTH = 8;
/** The last letter depends on the others, so a mistyped code is refused instead of leaving someone alone in an empty group. */
const checkLetter = (body: string): string => LETTERS[[...body].reduce((sum, c, i) => sum + LETTERS.indexOf(c) * (i + 1), 0) % LETTERS.length]!;
export function newGroup(): string {
  const body = Array.from({ length: GROUP_LENGTH - 1 }, () => pick([...LETTERS])).join('');
  return body + checkLetter(body);
}
export const cleanGroup = (text: string): string => text.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, GROUP_LENGTH);
export const isGroup = (value: unknown): value is string =>
  typeof value === 'string' && value.length === GROUP_LENGTH && [...value].every((c) => LETTERS.includes(c)) && checkLetter(value.slice(0, -1)) === value.at(-1);
