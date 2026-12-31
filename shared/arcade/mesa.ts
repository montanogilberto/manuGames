/** Rules and views of the table games: lotería, memorama and damas. */

// Lotería

/** Traditional names; the pictures are our own. */
export const CARDS: readonly (readonly [picture: string, name: string])[] = [
  ['🐓', 'El gallo'], ['😈', 'El diablito'], ['💃', 'La dama'], ['🎩', 'El catrín'], ['☂️', 'El paraguas'], ['🧜‍♀️', 'La sirena'], ['🪜', 'La escalera'], ['🍾', 'La botella'],
  ['🛢️', 'El barril'], ['🌳', 'El árbol'], ['🍈', 'El melón'], ['💪', 'El valiente'], ['🧢', 'El gorrito'], ['💀', 'La calavera'], ['🍐', 'La pera'], ['🚩', 'La bandera'],
  ['🎻', 'El violín'], ['🦩', 'La garza'], ['🐦', 'El pájaro'], ['✋', 'La mano'], ['👢', 'La bota'], ['🌙', 'La luna'], ['🦜', 'El cotorro'], ['❤️', 'El corazón'],
  ['🍉', 'La sandía'], ['🥁', 'El tambor'], ['🦐', 'El camarón'], ['🏹', 'Las jaras'], ['🎸', 'El músico'], ['🕷️', 'La araña'], ['⭐', 'La estrella'], ['🌎', 'El mundo'],
  ['🌵', 'El nopal'], ['🦂', 'El alacrán'], ['🌹', 'La rosa'], ['🔔', 'La campana'], ['🏺', 'El cantarito'], ['🦌', 'El venado'], ['☀️', 'El sol'], ['👑', 'La corona'],
  ['🛶', 'La chalupa'], ['🌲', 'El pino'], ['🐟', 'El pescado'], ['🌴', 'La palma'], ['🪴', 'La maceta'], ['🐸', 'La rana'],
];
const range = (n: number) => Array.from({ length: n }, (_, i) => i);
const LINES: readonly number[][] = [
  ...range(4).map((r) => range(4).map((c) => r * 4 + c)),
  ...range(4).map((c) => range(4).map((r) => r * 4 + c)),
  range(4).map((i) => i * 5), range(4).map((i) => 3 + i * 3), [0, 3, 12, 15],
];
/** The cells that win, or null. */
export function winning(marks: readonly boolean[], full: boolean): readonly number[] | null {
  if (full) return marks.every(Boolean) ? range(16) : null;
  return LINES.find((line) => line.every((i) => marks[i])) ?? null;
}
export interface LoteriaView { play: 'loteria'; me: number; nicks: string[]; full: boolean; /** Cards called, the newest last. */ called: number[]; /** Each player has a table of 16 cards. */ table: number[]; marks: boolean[]; /** How many cells each player has marked. */ counts: number[]; /** Called it wrong: must wait. */ lockedMs: number; winner: { seat: number; table: number[]; line: number[] } | null }

// Memorama

export const FACES = ['🐆', '🦅', '🐺', '🦊', '🐬', '🦉', '🐢', '🦀', '🐙', '🦌', '🌮', '🌵', '🍉', '🎸', '⚽', '🚀', '🏎️', '👑'];
export interface MemoramaView { play: 'memorama'; me: number; nicks: string[]; turn: number; /** Index of FACES when face up, null when face down. */ cards: (number | null)[]; /** Who took each card. */ taken: (number | null)[]; scores: number[]; /** The two cards of this turn. */ up: number[]; /** Time left to choose. */ leftMs: number; over: boolean }

// Damas: capturing is mandatory, men go forward and kings fly.

/** 0 empty, 1 and 2 men of each player, 3 and 4 their kings. Row 0 is the far side of player 0. */
export type Board = number[];
export interface Move { from: number; to: number; /** The piece that is captured. */ takes: number | null }
export const ownerOf = (piece: number): number => (piece === 0 ? -1 : (piece - 1) % 2);
export const isKing = (piece: number): boolean => piece > 2;
export const startBoard = (): Board => range(64).map((i) => { const r = i >> 3; const dark = (r + i) % 2 === 1; return !dark ? 0 : r < 3 ? 2 : r > 4 ? 1 : 0; });

function movesOf(board: Board, from: number): Move[] {
  const piece = board[from]!;
  const who = ownerOf(piece);
  const king = isKing(piece);
  const steps: Move[] = [];
  const takes: Move[] = [];
  for (const dr of king ? [-1, 1] : [who === 0 ? -1 : 1]) for (const dc of [-1, 1]) {
    let prey: number | null = null;
    for (let n = 1; ; n++) {
      const [r, c] = [(from >> 3) + dr * n, (from & 7) + dc * n];
      if (r < 0 || r > 7 || c < 0 || c > 7) break;
      const at = r * 8 + c;
      if (board[at] !== 0) {
        if (prey !== null || ownerOf(board[at]!) === who) break;
        prey = at;
        continue;
      }
      if (prey !== null) takes.push({ from, to: at, takes: prey });
      else steps.push({ from, to: at, takes: null });
      // A man moves one square, or two when it captures.
      if (!king && (prey !== null || n === 1)) break;
    }
  }
  return takes.length ? takes : steps;
}
/** Every move that `who` may make now. `only` = the piece that is in the middle of capturing several. */
export function movesFor(board: Board, who: number, only: number | null = null): Move[] {
  const all = (only === null ? range(64).filter((i) => ownerOf(board[i]!) === who) : [only]).flatMap((i) => movesOf(board, i));
  const takes = all.filter((m) => m.takes !== null);
  return takes.length || only !== null ? takes : all;
}
/** `again` = the same piece must keep capturing. */
export function play(board: Board, move: Move): { board: Board; again: boolean } {
  const next = [...board];
  const piece = next[move.from]!;
  const crowned = !isKing(piece) && move.to >> 3 === (ownerOf(piece) === 0 ? 0 : 7);
  next[move.from] = 0;
  next[move.to] = crowned ? piece + 2 : piece;
  if (move.takes !== null) next[move.takes] = 0;
  return { board: next, again: move.takes !== null && !crowned && movesFor(next, ownerOf(piece), move.to).length > 0 };
}
export interface DamasView { play: 'damas'; me: number; nicks: string[]; board: Board; turn: number; moves: Move[]; last: Move | null; leftMs: number; winner: number | null; draw: boolean }

export type MesaView = LoteriaView | MemoramaView | DamasView;
export type MesaAct = { mark: number } | { shout: true } | { flip: number } | { from: number; to: number };
