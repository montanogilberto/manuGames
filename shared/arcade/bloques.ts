/** Rules of bloquesGMO: fit pieces in an 8×8 board; full rows and columns disappear. Both the page and the server follow them. */
export const SIDE = 8;
export const PER_LEVEL = 6;
/** Cells of each piece as [column, row]. */
export type Piece = readonly (readonly [number, number])[];
const draw = (...rows: string[]): Piece => rows.flatMap((row, y) => [...row].flatMap((c, x) => (c === '#' ? [[x, y] as const] : [])));
export const PIECES: readonly Piece[] = [
  draw('#'), draw('##'), draw('#', '#'), draw('###'), draw('#', '#', '#'), draw('####'), draw('#', '#', '#', '#'),
  draw('##', '##'), draw('###', '###'), draw('##', '##', '##'), draw('###', '###', '###'),
  draw('#.', '##'), draw('.#', '##'), draw('##', '#.'), draw('##', '.#'),
  draw('#..', '###'), draw('..#', '###'), draw('###', '#..'), draw('###', '..#'), draw('##', '#.', '#.'), draw('##', '.#', '.#'), draw('#.', '#.', '##'), draw('.#', '.#', '##'),
  draw('.#.', '###'), draw('###', '.#.'), draw('#.', '##', '#.'), draw('.#', '##', '.#'), draw('.##', '##.'), draw('##.', '.##'),
  draw('#..', '#..', '###'), draw('###', '..#', '..#'),
];
/** 0 = empty; otherwise the color, 1 to 7. */
export type Grid = number[];
export const emptyGrid = (): Grid => Array.from({ length: SIDE * SIDE }, () => 0);
export const colorOf = (piece: number): number => (piece % 7) + 1;

export const fits = (grid: Grid, piece: number, x: number, y: number): boolean =>
  PIECES[piece]!.every(([dx, dy]) => x + dx >= 0 && y + dy >= 0 && x + dx < SIDE && y + dy < SIDE && grid[(y + dy) * SIDE + x + dx] === 0);
export const fitsAnywhere = (grid: Grid, piece: number): boolean => grid.some((_, i) => fits(grid, piece, i % SIDE, Math.floor(i / SIDE)));

export function put(grid: Grid, piece: number, x: number, y: number): { grid: Grid; lines: number; cleared: number[] } {
  const next = [...grid];
  for (const [dx, dy] of PIECES[piece]!) next[(y + dy) * SIDE + x + dx] = colorOf(piece);
  const each = Array.from({ length: SIDE }, (_, i) => i);
  const rows = each.filter((r) => each.every((c) => next[r * SIDE + c]));
  const columns = each.filter((c) => each.every((r) => next[r * SIDE + c]));
  const cleared = next.flatMap((_, i) => (rows.includes(Math.floor(i / SIDE)) || columns.includes(i % SIDE) ? [i] : []));
  for (const i of cleared) next[i] = 0;
  return { grid: next, lines: rows.length + columns.length, cleared };
}
/** Lines that fill the power. Then it can be a bomb, or three new pieces. */
export const POWER = 5;
/** The squares that a bomb takes: 3×3 around one. */
export const blastAt = (x: number, y: number): number[] => [-1, 0, 1].flatMap((dy) => [-1, 0, 1].flatMap((dx) => (x + dx >= 0 && y + dy >= 0 && x + dx < SIDE && y + dy < SIDE ? [(y + dy) * SIDE + x + dx] : [])));
export function blast(grid: Grid, x: number, y: number): { grid: Grid; broken: number[] } {
  const broken = blastAt(x, y).filter((i) => grid[i]);
  return { grid: grid.map((c, i) => (broken.includes(i) ? 0 : c)), broken };
}
export const levelOf = (lines: number): number => 1 + Math.floor(lines / PER_LEVEL);
/** Several lines at once are worth much more, and so is every level. */
export const pointsFor = (piece: number, lines: number, level: number): number => PIECES[piece]!.length + lines * lines * 10 * level;

export interface BloquesView {
  me: number; leftMs: number;
  /** Seconds before it starts. */ inMs: number;
  /** null for who only watches. */ mine: { grid: Grid; hand: (number | null)[]; /** Grows with every piece, so the page knows what the server has seen. */ moves: number; /** Times it ran out of space. */ falls: number; /** Lines toward the power, up to POWER. */ power: number } | null;
  all: { nick: string; score: number; lines: number; grid: Grid }[];
  over: boolean;
}
export type BloquesAct = { slot: number; x: number; y: number } | { power: 'bomba'; x: number; y: number } | { power: 'cambio' };
