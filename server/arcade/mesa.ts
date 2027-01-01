import type { EffectId } from '../../shared/arcade/effects.ts';
import { CARDS, FACES, isKing, movesFor, ownerOf, play, startBoard, winning, type Board, type DamasView, type LoteriaView, type MemoramaView, type Move } from '../../shared/arcade/mesa.ts';
import type { Kind, Match } from './rooms.ts';

const TICK = 100;
const range = (n: number) => Array.from({ length: n }, (_, i) => i);
export function shuffle<T>(list: readonly T[], random: () => number): T[] {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) { const j = Math.floor(random() * (i + 1)); [out[i], out[j]] = [out[j]!, out[i]!]; }
  return out;
}
/** Places from points: the most first, and ties share a place. */
export const ranked = (points: number[], note: (seat: number) => string, score: (seat: number) => number = (seat) => points[seat]!) => points.map((p, seat) => ({ seat, place: 1 + points.filter((o) => o > p).length, note: note(seat), score: score(seat) }));

const PACE: Record<string, number> = { lento: 6500, normal: 4500, rapido: 3000 };
/** Time to mark the last card before the match ends without a winner. */
const LAST = 10_000;
const LOCK = 5000;

export class Loteria implements Match {
  private readonly nicks: string[];
  private readonly full: boolean;
  private readonly pace: number;
  /** How late the computer is: 1 is the usual. */
  private readonly slow: number;
  private readonly random: () => number;
  private readonly deck: number[];
  private readonly tables: number[][];
  private readonly marks: boolean[][];
  private readonly locks: number[];
  private readonly bots: boolean[];
  /** What the computer will do, and when. */
  private plans: { seat: number; at: number; cell: number | null }[] = [];
  private called = 0;
  /** Whose cards are marked without touching them. */
  private readonly helped = new Set<number>();
  private time = 0;
  private next = 2500;
  private winner: LoteriaView['winner'] = null;
  private ended = false;
  constructor(nicks: string[], people: number, full: boolean, pace: number, random: () => number = Math.random, skill = 0.5) {
    this.slow = 2 - skill * 2; this.nicks = nicks; this.full = full; this.pace = pace; this.random = random;
    const cards = CARDS.map((_, i) => i);
    this.deck = shuffle(cards, random);
    this.tables = nicks.map(() => shuffle(cards, random).slice(0, 16));
    this.marks = nicks.map(() => range(16).map(() => false));
    this.locks = nicks.map(() => 0);
    this.bots = nicks.map((_, i) => i >= people);
  }
  gift(seat: number, skins: readonly EffectId[]): void {
    if (skins.includes('buho')) this.helped.add(seat);
    if (skins.includes('trebol')) this.marks[seat]![5] = true;
  }
  private plan(seat: number, cell: number | null, wait: number): void { this.plans.push({ seat, cell, at: this.time + wait }); }
  private mark(seat: number, cell: number): void {
    const card = this.tables[seat]![cell];
    if (card === undefined || !this.deck.slice(0, this.called).includes(card)) return;
    this.marks[seat]![cell] = true;
    if (this.bots[seat] && winning(this.marks[seat]!, this.full)) this.plan(seat, null, 700 + (500 + this.random() * 2500) * this.slow);
  }
  private shout(seat: number): void {
    if (this.time < this.locks[seat]!) return;
    const line = winning(this.marks[seat]!, this.full);
    if (!line) { this.locks[seat] = this.time + LOCK; return; }
    this.winner = { seat, table: this.tables[seat]!, line: [...line] };
    this.ended = true;
  }
  act(seat: number, raw: Record<string, unknown>): void {
    if (this.ended) return;
    if (Number.isInteger(raw.mark)) this.mark(seat, raw.mark as number);
    else if (raw.shout === true) this.shout(seat);
  }
  /** The computer marks what it had missed. */
  cover(seat: number, on: boolean): void {
    this.bots[seat] = on;
    this.plans = this.plans.filter((p) => p.seat !== seat);
    if (on) this.tables[seat]!.forEach((_, cell) => { if (!this.marks[seat]![cell]) this.plan(seat, cell, 1000); });
  }
  step(): void {
    if (this.ended) return;
    this.time += TICK;
    if (this.time >= this.next) {
      if (this.called === this.deck.length) { this.ended = true; return; }
      const card = this.deck[this.called++]!;
      this.next = this.time + (this.called === this.deck.length ? LAST : this.pace);
      this.tables.forEach((table, seat) => { const cell = table.indexOf(card); if (cell >= 0 && this.helped.has(seat)) this.plan(seat, cell, 500); else if (this.bots[seat] && cell >= 0) this.plan(seat, cell, 600 + (300 + this.random() * 3000) * this.slow); });
    }
    const due = this.plans.filter((p) => p.at <= this.time);
    this.plans = this.plans.filter((p) => p.at > this.time);
    for (const p of due) { if (this.ended) return; if (p.cell === null) this.shout(p.seat); else this.mark(p.seat, p.cell); }
  }
  private counts(): number[] { return this.marks.map((m) => m.filter(Boolean).length); }
  view(seat: number): LoteriaView {
    const wait = Math.max(0, (this.locks[seat] ?? 0) - this.time);
    // In seconds, so that waiting does not send a message on every step.
    return { play: 'loteria', me: seat, nicks: this.nicks, full: this.full, called: this.deck.slice(0, this.called), table: this.tables[seat] ?? [], marks: this.marks[seat] ?? [], counts: this.counts(), lockedMs: Math.ceil(wait / 1000) * 1000, winner: this.winner };
  }
  results() {
    if (!this.ended) return null;
    const counts = this.counts();
    return ranked(counts.map((c, i) => (i === this.winner?.seat ? 99 : c)), (i) => (i === this.winner?.seat ? '¡Lotería!' : `${counts[i]} marcadas`), (i) => counts[i]!);
  }
}

const CHOOSE = 20_000;
const SHOWN = 1400;

export class Memorama implements Match {
  private readonly nicks: string[];
  private readonly random: () => number;
  /** Share of the cards that the computer remembers. */
  private readonly recall: number;
  private readonly cards: number[];
  private readonly taken: (number | null)[];
  private readonly bots: boolean[];
  private readonly scores: number[];
  /** Cards that the computer remembers. It forgets some, so that it can be beaten. */
  private readonly memory = new Set<number>();
  private up: number[] = [];
  private turn = 0;
  private left = CHOOSE;
  private wait = 0;
  /** Who can still miss once without losing the turn. */
  private readonly spare = new Set<number>();
  private think = 1500;
  private over = false;
  constructor(nicks: string[], people: number, pairs: number, random: () => number = Math.random, skill = 0.5) {
    this.recall = 0.25 + skill * 0.6;
    this.nicks = nicks; this.random = random;
    const faces = shuffle(range(FACES.length), random).slice(0, pairs);
    this.cards = shuffle([...faces, ...faces], random);
    this.taken = this.cards.map(() => null);
    this.bots = nicks.map((_, i) => i >= people);
    this.scores = nicks.map(() => 0);
  }
  gift(seat: number, skins: readonly EffectId[]): void {
    if (skins.includes('buho')) this.spare.add(seat);
    if (skins.includes('trebol')) { const one = this.taken.indexOf(null); const pair = this.cards.indexOf(this.cards[one]!, one + 1); this.taken[one] = this.taken[pair] = seat; this.scores[seat]!++; }
  }
  private open(i: number): boolean { return this.taken[i] === null && !this.up.includes(i); }
  private flip(i: number): void {
    if (this.wait > 0 || this.up.length > 1 || !Number.isInteger(i) || i < 0 || i >= this.cards.length || !this.open(i)) return;
    this.up.push(i);
    if (this.random() < this.recall) this.memory.add(i);
    this.think = 900;
    if (this.up.length === 2) this.wait = SHOWN;
  }
  private pass(): void { this.up = []; this.turn = (this.turn + 1) % this.nicks.length; this.left = CHOOSE; this.think = 1100; }
  private settle(): void {
    const [a, b] = this.up as [number, number];
    if (this.cards[a] !== this.cards[b]) {
      if (!this.spare.delete(this.turn)) return this.pass();
      this.up = []; this.left = CHOOSE;
      return;
    }
    this.taken[a] = this.taken[b] = this.turn;
    this.scores[this.turn]!++;
    this.up = [];
    this.left = CHOOSE;
    this.over = this.taken.every((t) => t !== null);
  }
  private choose(): number {
    const free = range(this.cards.length).filter((i) => this.open(i));
    const known = free.filter((i) => this.memory.has(i));
    const [first] = this.up;
    const pair = first !== undefined ? known.find((i) => this.cards[i] === this.cards[first]) : known.find((i) => known.some((o) => o !== i && this.cards[o] === this.cards[i]));
    const unknown = free.filter((i) => !this.memory.has(i));
    const from = unknown.length ? unknown : free;
    return pair ?? from[Math.floor(this.random() * from.length)]!;
  }
  act(seat: number, raw: Record<string, unknown>): void { if (seat === this.turn && !this.over) this.flip(raw.flip as number); }
  cover(seat: number, on: boolean): void { this.bots[seat] = on; }
  step(): void {
    if (this.over) return;
    if (this.wait > 0) { this.wait -= TICK; if (this.wait <= 0) this.settle(); return; }
    if (this.bots[this.turn]) { this.think -= TICK; if (this.think <= 0) this.flip(this.choose()); return; }
    this.left -= TICK;
    if (this.left <= 0) this.pass();
  }
  view(seat: number): MemoramaView {
    return { play: 'memorama', me: seat, nicks: this.nicks, turn: this.turn, cards: this.cards.map((c, i) => (this.taken[i] !== null || this.up.includes(i) ? c : null)), taken: this.taken, scores: this.scores, up: this.up, leftMs: Math.ceil(this.left / 1000) * 1000, over: this.over };
  }
  results() { return this.over ? ranked(this.scores, (i) => (this.scores[i] === 1 ? '1 par' : `${this.scores[i]} pares`)) : null; }
}

const TURN = 60_000;
/** Moves of kings, by both players, without capturing: nobody will win. */
const QUIET = 40;

/** Good for the first player when positive. */
const worth = (board: Board): number => board.reduce((sum, p, i) => {
  if (!p) return sum;
  const who = ownerOf(p);
  const forward = who === 0 ? 7 - (i >> 3) : i >> 3;
  return sum + (who === 0 ? 1 : -1) * (isKing(p) ? 32 : 10 + forward * 0.4);
}, 0);
function look(board: Board, who: number, only: number | null, depth: number, low: number, high: number): number {
  if (depth <= 0 && only === null) return worth(board) * (who === 0 ? 1 : -1);
  const moves = movesFor(board, who, only);
  if (!moves.length) return -1000 - depth;
  for (const m of moves) {
    const { board: next, again } = play(board, m);
    const value = again ? look(next, who, m.to, depth, low, high) : -look(next, 1 - who, null, depth - 1, -high, -low);
    if (value > low) low = value;
    if (low >= high) break;
  }
  return low;
}

export class Damas implements Match {
  private readonly nicks: string[];
  private readonly random: () => number;
  private readonly bots: boolean[];
  private board: Board = startBoard();
  private turn = 0;
  private only: number | null = null;
  private moves: Move[] = movesFor(this.board, 0);
  private last: Move | null = null;
  private left = TURN;
  private think = 1200;
  private quiet = 0;
  private winner: number | null = null;
  private draw = false;
  /** Moves that the computer looks ahead, and how much it leaves to chance. */
  private depth: number;
  private luck: number;
  constructor(nicks: string[], people: number, random: () => number = Math.random, skill = 0.5) { this.depth = 1 + Math.round(skill * 4); this.luck = 3 + Math.max(0, 0.5 - skill) * 24; this.nicks = nicks; this.random = random; this.bots = nicks.map((_, i) => i >= people); }

  gift(_seat: number, skins: readonly EffectId[]): void {
    if (skins.includes('buho')) this.depth = Math.max(0, this.depth - 2);
    if (skins.includes('trebol')) this.luck += 10;
  }
  private move(m: Move): void {
    const quiet = m.takes === null && isKing(this.board[m.from]!);
    const { board, again } = play(this.board, m);
    this.board = board;
    this.last = m;
    this.quiet = quiet ? this.quiet + 1 : 0;
    this.only = again ? m.to : null;
    if (!again) { this.turn = 1 - this.turn; this.left = TURN; }
    this.think = again ? 600 : 1000;
    this.moves = movesFor(board, this.turn, this.only);
    if (!this.moves.length) this.winner = 1 - this.turn;
    else if (this.quiet >= QUIET) this.draw = true;
  }
  private best(): Move {
    const scored = this.moves.map((m) => {
      const { board, again } = play(this.board, m);
      // A little chance, so that no two matches are the same.
      return { m, value: (again ? look(board, this.turn, m.to, this.depth, -Infinity, Infinity) : -look(board, 1 - this.turn, null, this.depth, -Infinity, Infinity)) + this.random() * this.luck };
    });
    return scored.reduce((a, b) => (b.value > a.value ? b : a)).m;
  }
  private get over(): boolean { return this.winner !== null || this.draw; }
  act(seat: number, raw: Record<string, unknown>): void {
    if (this.over || seat !== this.turn) return;
    const m = this.moves.find((o) => o.from === raw.from && o.to === raw.to);
    if (m) this.move(m);
  }
  cover(seat: number, on: boolean): void { this.bots[seat] = on; }
  step(): void {
    if (this.over) return;
    if (this.bots[this.turn]) { this.think -= TICK; if (this.think <= 0) this.move(this.best()); return; }
    this.left -= TICK;
    // Out of time: the computer moves for them, so that the other person is not left waiting.
    if (this.left <= 0) this.move(this.best());
  }
  view(seat: number): DamasView {
    return { play: 'damas', me: seat, nicks: this.nicks, board: this.board, turn: this.turn, moves: seat === this.turn && !this.over ? this.moves : [], last: this.last, leftMs: Math.ceil(this.left / 1000) * 1000, winner: this.winner, draw: this.draw };
  }
  results() {
    if (!this.over) return null;
    return [0, 1].map((seat) => ({ seat, place: this.draw || this.winner === seat ? 1 : 2, note: this.draw ? 'Empate' : this.winner === seat ? 'Ganó' : 'Perdió', score: 12 - this.board.filter((p) => ownerOf(p) === 1 - seat).length }));
  }
}

const NAMES: Record<string, string> = { loteria: 'Lotería', memorama: 'Memorama', damas: 'Damas' };
const MAX: Record<string, number> = { loteria: 8, memorama: 4, damas: 2 };
/** With the computer, at least this many play. */
const FILL: Record<string, number> = { loteria: 4, memorama: 2, damas: 2 };

export const mesa: Kind = {
  tick: TICK, every: 1, min: 2,
  max: (o) => MAX[o.play!]!,
  seats: (o, people) => (o.bots === 'si' ? Math.max(people, FILL[o.play!]!) : people),
  place: (o) => NAMES[o.play!]!,
  create: (nicks, people, o, skill) => (o.play === 'damas' ? new Damas(nicks, people, Math.random, skill) : o.play === 'memorama' ? new Memorama(nicks, people, Number(o.pairs), Math.random, skill) : new Loteria(nicks, people, o.win === 'llena', PACE[o.pace!]!, Math.random, skill)),
};
