import { isKing, ownerOf, type DamasView, type LoteriaView, type MemoramaView, type MesaView } from '../../shared/arcade/mesa.ts';

/** Where everything goes on the 3D table and how it moves. No graphics here, so that it can be tested. */

export interface Cell { x: number; z: number; /** Width and depth of the area that can be touched. */ w: number; h: number }
export interface Plan {
  cells: Cell[]; /** Half of the board to each side, with its frame. */ half: [number, number]; /** Height of the surface where the pieces rest. */ top: number;
  /** Angle of the camera over the table. */ pitch: number; /** Meters from the camera to the middle of the board. */ far: number;
}
/** Shape of the cards: depth for a width of 1. */
export const CARD = 1.15;
const rad = Math.PI / 180;

/** On a narrow screen the camera looks almost straight down and the frame gets thinner, so that every square is as large as it was in the flat board. */
export function planOf(v: MesaView, narrow: boolean): Plan {
  const grid = (cols: number, count: number, w: number, h: number, gap: number, edge: number, top: number): Plan => {
    const rows = Math.ceil(count / cols);
    const [halfX, halfZ] = [(cols * (w + gap) - gap) / 2, (rows * (h + gap) - gap) / 2];
    return {
      cells: Array.from({ length: count }, (_, i) => ({ x: (i % cols) * (w + gap) + w / 2 - halfX, z: Math.floor(i / cols) * (h + gap) + h / 2 - halfZ, w: w + gap, h: h + gap })),
      half: [halfX + edge, halfZ + edge], top, pitch: (narrow ? 80 : 63) * rad, far: Math.max(halfX, halfZ) * 6.2,
    };
  };
  if (v.play === 'damas') return grid(8, 64, 1, 1, 0, narrow ? 0.2 : 0.5, 0.3);
  if (v.play === 'loteria') return grid(4, 16, 1, CARD, narrow ? 0.05 : 0.09, narrow ? 0.1 : 0.2, 0.09);
  return grid(6, v.cards.length, 1, CARD, narrow ? 0.09 : 0.14, 0.06, 0);
}

export interface Rect { x: number; y: number; w: number; h: number }
/** The camera looks at the middle of the board: `f` is pixels per meter at 1 meter, and `cx`, `cy` where that middle is drawn. */
export interface Frame { pitch: number; far: number; f: number; cx: number; cy: number }
type At = readonly [x: number, y: number, z: number];

export const depthOf = ({ pitch, far }: Pick<Frame, 'pitch' | 'far'>, [, y, z]: At): number => far - y * Math.sin(pitch) - z * Math.cos(pitch);
export function project(frame: Frame, at: At): [number, number] {
  const d = depthOf(frame, at);
  return [frame.cx + (frame.f * at[0]) / d, frame.cy - (frame.f * (at[1] * Math.cos(frame.pitch) - at[2] * Math.sin(frame.pitch))) / d];
}
/** Where a point of the screen falls on the table, at the height `y`. */
export function onTable({ pitch, far, f, cx, cy }: Frame, px: number, py: number, y = 0): [number, number] {
  const [u, v] = [(px - cx) / f, (cy - py) / f];
  const [s, c] = [Math.sin(pitch), Math.cos(pitch)];
  const t = (far * s - y) / (s - v * c);
  return [u * t, far * c + t * (-c - v * s)];
}
const corners = ({ half: [x, z], top }: Plan): At[] => [[-x, top, -z], [x, top, -z], [-x, top, z], [x, top, z], [-x, 0, z], [x, 0, z]];
const boxOf = (plan: Plan): [number, number, number, number] => {
  const p = corners(plan).map((c) => project({ ...plan, f: 1, cx: 0, cy: 0 }, c));
  const [xs, ys] = [p.map((q) => q[0]), p.map((q) => q[1])];
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
};
/** Width of the drawn board for a height of 1. */
export const ratioOf = (plan: Plan): number => { const [x0, y0, x1, y1] = boxOf(plan); return (x1 - x0) / (y1 - y0); };
/** The largest view of the board that fits in a rectangle of the screen. */
export function fit(plan: Plan, slot: Rect): Frame {
  const [x0, y0, x1, y1] = boxOf(plan);
  const f = Math.min(slot.w / (x1 - x0), slot.h / (y1 - y0));
  return { pitch: plan.pitch, far: plan.far, f, cx: slot.x + slot.w / 2 - (f * (x0 + x1)) / 2, cy: slot.y + slot.h / 2 - (f * (y0 + y1)) / 2 };
}
/** The part of the screen that touches one cell. Neighbors do not overlap. */
export function touchArea(plan: Plan, frame: Frame, i: number): Rect {
  const { x, z, w, h } = plan.cells[i]!;
  const [a, b, c, d] = ([[-1, -1], [1, -1], [-1, 1], [1, 1]] as const).map(([i, j]) => project(frame, [x + (i * w) / 2, plan.top, z + (j * h) / 2])) as [[number, number], [number, number], [number, number], [number, number]];
  const [left, right] = [(a[0] + c[0]) / 2, (b[0] + d[0]) / 2];
  return { x: left, y: a[1], w: right - left, h: c[1] - a[1] };
}
/** What must stay sharp: the distance to focus on, and how much to each side of it. `more`: other points that are read. */
export function sharpness(plan: Plan, more: At[] = []): { at: number; keep: number } {
  const all = [...corners(plan), ...plan.cells.flatMap((c): At[] => [[c.x, plan.top + 0.6, c.z - c.h / 2], [c.x, plan.top + 0.6, c.z + c.h / 2]]), ...more].map((c) => depthOf(plan, c));
  const [near, far] = [Math.min(...all), Math.max(...all)];
  return { at: (near + far) / 2, keep: (far - near) / 2 + 0.1 };
}

// What the server says, for the pieces

/** The table that is shown: at the end, the one that won. */
export function tablaOf(v: LoteriaView): { table: number[]; marks: boolean[]; line: readonly number[] } {
  const line = v.winner?.line ?? [];
  return v.winner && v.winner.seat !== v.me ? { table: v.winner.table, marks: v.winner.table.map((_, i) => line.includes(i)), line } : { table: v.table, marks: v.marks, line };
}
/** The picture of a card of the memorama, only if everyone sees it. */
export const shownFace = (v: MemoramaView, i: number): number | null => v.cards[i] ?? null;

export interface Man { id: number; who: number; king: boolean; /** Square of the board. */ at: number }
export interface Step { men: Man[]; /** What moved, and over which piece it jumped. */ moved: { id: number; from: number; taken: Man | null; crowned: boolean } | null; /** Pieces that left without a move that explains it. */ gone: Man[] }
/** Follows each piece from one board to the next. If a move was missed, for example after losing the connection, whatever does not fit is simply placed where the server says. */
export function follow(men: readonly Man[], v: Pick<DamasView, 'board' | 'last'>): Step {
  const { board, last } = v;
  const next: Man[] = [];
  let moved: Step['moved'] = null;
  const mover = last && men.find((m) => m.at === last.from && ownerOf(board[last.to]!) === m.who);
  // Only new if the piece is still where it was.
  if (last && mover && !men.some((m) => m.at === last.to)) {
    const crowned = isKing(board[last.to]!) && !mover.king;
    moved = { id: mover.id, from: last.from, taken: men.find((m) => m.at === last.takes && m.who !== mover.who) ?? null, crowned };
  }
  let free = Math.max(-1, ...men.map((m) => m.id)) + 1;
  const used = new Set<number>();
  for (let at = 0; at < 64; at++) {
    const p = board[at]!;
    if (!p) continue;
    const old = moved && last!.to === at ? mover! : men.find((m) => m.at === at && m.who === ownerOf(p) && m !== (moved ? mover : null));
    const id = old && !used.has(old.id) ? old.id : free++;
    used.add(id);
    next.push({ id, who: ownerOf(p), king: isKing(p), at });
  }
  return { men: next, moved, gone: men.filter((m) => !used.has(m.id) && m !== moved?.taken) };
}
/** The square of the board that is drawn in each place: everyone sees their own pieces near them. */
export const seen = (me: number, i: number): number => (me === 1 ? 63 - i : i);

// Movement. Each one goes from 0 to 1 and ends exactly at rest, whatever happened before.

const ease = (k: number) => k * k * (3 - 2 * k);
const { sin, cos, abs, exp, PI, max } = Math;
export interface Lift { /** Share of the way. */ go: number; /** Height over the place of rest. */ up: number; /** Share of the turn. */ turn: number; /** How much a card bends in the air. */ bend: number }
const REST: Lift = { go: 1, up: 0, turn: 1, bend: 0 };
/** A card is picked up by one side, turns in the air, and slaps down. */
export function flip(k: number): Lift {
  if (k >= 1) return REST;
  const t = ease(Math.min(1, k / 0.82));
  const land = k > 0.82 ? (k - 0.82) / 0.18 : 0;
  return { go: t, up: 0.95 * sin(PI * t) ** 0.8 + 0.035 * sin(PI * land), turn: t, bend: 0.2 * sin(PI * t) - 0.05 * sin(PI * land) };
}
/** A checker is pushed: quick at the start, and the wood stops it. */
export const slide = (k: number): Lift => (k >= 1 ? REST : { go: 1 - (1 - k) ** 2.6, up: 0, turn: 1 - (1 - k) ** 2.6, bend: 0 });
/** It jumps over another one, lands, and rattles a little. */
export function hop(k: number): Lift {
  if (k >= 1) return REST;
  const t = Math.min(1, k / 0.72);
  const land = k > 0.72 ? (k - 0.72) / 0.28 : 0;
  return { go: ease(t), up: 1.15 * 4 * t * (1 - t) + 0.07 * abs(sin(PI * 2 * land)) * (1 - land), turn: ease(t), bend: 0 };
}
/** A bean falls from `high`, bounces twice, each time less, and rolls until it stops. */
export function drop(k: number, high = 2.4): Lift {
  if (k >= 1) return REST;
  const [a, b, c] = [0.42, 0.74, 0.93];
  const bounce = (from: number, to: number, h: number) => { const t = (k - from) / (to - from); return h * 4 * t * (1 - t); };
  const up = k < a ? high * (1 - (k / a) ** 2) : k < b ? bounce(a, b, high * 0.13) : k < c ? bounce(b, c, high * 0.025) : 0;
  return { go: ease(k), up: max(0, up), turn: 1 - exp(-4 * k) * (1 - k) * cos(k * 9), bend: 0 };
}
/** Moments of the fall in which it touches the card, for the sounds. */
export const TOUCHES: readonly (readonly [at: number, strength: number])[] = [[0.42, 1], [0.74, 0.35], [0.93, 0.12]];
export const jitter = (seed: number): number => { const s = sin(seed * 127.1 + 311.7) * 43758.5453; return (s - Math.floor(s)) * 2 - 1; };
