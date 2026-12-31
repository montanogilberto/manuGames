/** GMUs: the coins of manuGames. They are won by playing and only buy skins: they cannot be bought, sold or given away. */
import type { News, Progress } from './arcade/progress.ts';
import type { ArcadeId } from './arcade/protocol.ts';
import type { SkinId } from './skins.ts';

/** For finishing a match, and for winning it against someone. */
export const FINISHED = 10;
export const WON = 30;

/** `wallet` is kept by the browser and signed by the server, so its content cannot be changed. */
export interface Purse { wallet: string; coins: number; owned: SkinId[]; /** Progress in each game that was played. */ games: Partial<Record<ArcadeId, Progress>>; /** What the last match brought. */ news?: News }
export type CoinsAnswer = ({ on: true } & Purse) | { on: false };
export type CoinsError = 'BAD_REQUEST' | 'BAD_WALLET' | 'PRIZE_GONE' | 'NOT_ENOUGH' | 'OFF' | 'RATE_LIMITED' | 'NOT_FOUND' | 'SERVER_ERROR';
