/** GMUs: the coins of manuGames. They are won by playing and only buy skins: they cannot be bought, sold or given away. */
import type { SkinId } from './skins.ts';

/** For finishing a match, and for winning it against someone. */
export const FINISHED = 10;
export const WON = 30;

/** `wallet` is kept by the browser and signed by the server, so its content cannot be changed. */
export interface Purse { wallet: string; coins: number; owned: SkinId[] }
export type CoinsAnswer = ({ on: true } & Purse) | { on: false };
export type CoinsError = 'BAD_REQUEST' | 'BAD_WALLET' | 'PRIZE_GONE' | 'NOT_ENOUGH' | 'OFF' | 'RATE_LIMITED' | 'NOT_FOUND' | 'SERVER_ERROR';
