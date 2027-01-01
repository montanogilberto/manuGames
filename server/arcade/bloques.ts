import type { EffectId } from '../../shared/arcade/effects.ts';
import { blast, emptyGrid, fits, fitsAnywhere, levelOf, PIECES, pointsFor, POWER, put, SIDE, type BloquesView, type Grid } from '../../shared/arcade/bloques.ts';
import { ranked } from './mesa.ts';
import type { Kind, Match } from './rooms.ts';

const TICK = 100;
const START = 3000;

interface Player { grid: Grid; hand: (number | null)[]; /** Pieces received: everyone gets the same ones, in the same order. */ got: number; moves: number; falls: number; score: number; lines: number; /** Lines toward the next power. */ power: number }

/** Everyone plays the same pieces at the same time. The most points win. */
export class Bloques implements Match {
  private readonly nicks: string[];
  private readonly length: number;
  private readonly random: () => number;
  private readonly queue: number[] = [];
  private readonly players: Player[];
  private readonly skins: (readonly EffectId[])[] = [];
  private time = -START;
  constructor(nicks: string[], ms: number, random: () => number = Math.random) {
    this.nicks = nicks; this.length = ms; this.random = random;
    this.players = nicks.map(() => { const p: Player = { grid: emptyGrid(), hand: [], got: 0, moves: 0, falls: 0, score: 0, lines: 0, power: 0 }; this.deal(p); return p; });
  }
  private deal(p: Player): void {
    p.hand = [0, 1, 2].map(() => { while (this.queue.length <= p.got) this.queue.push(Math.floor(this.random() * PIECES.length)); return this.queue[p.got++]!; });
  }
  gift(seat: number, skins: readonly EffectId[]): void { this.skins[seat] = skins; if (skins.includes('fiesta')) this.players[seat]!.power = POWER; }
  private get over(): boolean { return this.time >= this.length; }
  act(seat: number, { slot, x, y, power }: Record<string, unknown>): void {
    const p = this.players[seat]!;
    if (this.over || this.time < 0) return;
    if (power !== undefined) { this.use(p, power, x, y); return; }
    if (!Number.isInteger(slot) || !Number.isInteger(x) || !Number.isInteger(y)) return;
    const piece = p.hand[slot as number];
    if (piece === null || piece === undefined || !fits(p.grid, piece, x as number, y as number)) return;
    const { grid, lines } = put(p.grid, piece, x as number, y as number);
    p.score += pointsFor(piece, lines, levelOf(p.lines));
    p.lines += lines;
    p.power = Math.min(POWER, p.power + lines * (this.skins[seat]?.includes('mago') ? 2 : 1));
    p.grid = grid;
    p.hand[slot as number] = null;
    p.moves++;
    if (p.hand.every((h) => h === null)) this.deal(p);
    this.check(p);
  }
  private use(p: Player, power: unknown, x: unknown, y: unknown): void {
    if (p.power < POWER) return;
    if (power === 'bomba') {
      if (!Number.isInteger(x) || !Number.isInteger(y) || (x as number) < 0 || (y as number) < 0 || (x as number) >= SIDE || (y as number) >= SIDE) return;
      const { grid, broken } = blast(p.grid, x as number, y as number);
      if (!broken.length) return;
      p.grid = grid; p.score += broken.length;
    } else if (power === 'cambio') this.deal(p); else return;
    p.power = 0; p.moves++;
    this.check(p);
  }
  /** Out of space: the board is emptied, and a level is lost. With a power ready there is still a way out. */
  private check(p: Player): void {
    if (p.power < POWER && !p.hand.some((h) => h !== null && fitsAnywhere(p.grid, h))) { p.grid = emptyGrid(); p.falls++; p.lines = Math.max(0, p.lines - 6); }
  }
  // Without a person, their board just waits.
  cover(): void { /* nothing to do */ }
  step(): void { if (!this.over) this.time += TICK; }
  view(seat: number): BloquesView {
    const p = this.players[seat];
    const seconds = (ms: number) => Math.max(0, Math.ceil(ms / 1000) * 1000);
    return {
      me: seat, leftMs: seconds(Math.min(this.length, this.length - this.time)), inMs: seconds(-this.time), over: this.over,
      mine: p ? { grid: p.grid, hand: p.hand, moves: p.moves, falls: p.falls, power: p.power } : null,
      all: this.players.map((o, i) => ({ nick: this.nicks[i]!, score: o.score, lines: o.lines, grid: o.grid })),
    };
  }
  results() { return this.over ? ranked(this.players.map((p) => p.score), (i) => `${this.players[i]!.score.toLocaleString('es-MX')} puntos`, (i) => this.players[i]!.lines) : null; }
}

export const bloques: Kind = {
  tick: TICK, every: 1, min: 1,
  max: () => 6,
  seats: (_, people) => people,
  place: (o) => `Partida de ${o.minutes} minutos`,
  create: (nicks, _, o) => new Bloques(nicks, Number(o.minutes) * 60_000),
};
