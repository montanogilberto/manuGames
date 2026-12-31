import { test } from 'node:test';
import assert from 'node:assert/strict';
import { movesFor, play, startBoard, type DamasView, type LoteriaView, type MemoramaView } from '../shared/arcade/mesa.ts';
import { drop, fit, flip, follow, hop, onTable, planOf, project, ratioOf, seen, sharpness, depthOf, shownFace, slide, tablaOf, touchArea, type Man } from '../src/arcade/mesaPlan.ts';
import { Memorama } from './arcade/mesa.ts';

const loteria: LoteriaView = { play: 'loteria', me: 0, nicks: ['a', 'b'], full: false, called: [], table: Array.from({ length: 16 }, (_, i) => i), marks: Array(16).fill(false), counts: [0, 0], lockedMs: 0, winner: null };
const memorama = (n: number): MemoramaView => ({ play: 'memorama', me: 0, nicks: ['a', 'b'], turn: 0, cards: Array(n).fill(null), taken: Array(n).fill(null), scores: [0, 0], up: [], leftMs: 0, over: false });
const damas: DamasView = { play: 'damas', me: 0, nicks: ['a', 'b'], board: startBoard(), turn: 0, moves: [], last: null, leftMs: 0, winner: null, draw: false };
/** Width of the board on a phone of 375 points, and what each flat cell measured there. */
const PHONE = 371;

test('on a phone, everything is as large to touch as in the flat board', () => {
  for (const [view, flat] of [[damas, (343 - 16) / 8], [loteria, (343 - 24) / 4], [memorama(24), (343 - 40) / 6], [memorama(30), (343 - 40) / 6]] as const) {
    const plan = planOf({ ...view, board: startBoard() } as never, true);
    const frame = fit(plan, { x: 2, y: 100, w: PHONE, h: PHONE / ratioOf(plan) });
    const areas = plan.cells.map((_, i) => touchArea(plan, frame, i));
    const least = Math.min(...areas.map((a) => a.w));
    assert.ok(least >= flat - 0.5, `${view.play}: ${least} < ${flat}`);
    assert.ok(Math.min(...areas.map((a) => a.h)) >= flat - 1.2, view.play);
    for (const a of areas) assert.ok(a.x >= 2 && a.x + a.w <= 373 && a.y >= 99, 'inside the board');
  }
});
test('the areas to touch do not overlap', () => {
  const plan = planOf({ ...damas, board: startBoard() }, false);
  const frame = fit(plan, { x: 0, y: 0, w: 600, h: 520 });
  const a = plan.cells.map((_, i) => touchArea(plan, frame, i));
  for (let i = 0; i < 64; i++) for (let j = i + 1; j < 64; j++) assert.ok(a[i]!.x + a[i]!.w <= a[j]!.x + 0.8 || a[j]!.x + a[j]!.w <= a[i]!.x + 0.8 || a[i]!.y + a[i]!.h <= a[j]!.y + 1e-6);
});
test('a point of the screen comes back from the table to the same place', () => {
  const frame = fit(planOf(loteria, false), { x: 300, y: 80, w: 500, h: 480 });
  for (const [x, y] of [[310, 90], [20, 400], [700, 500]] as const) { const [u, v] = onTable(frame, x, y, 0.3); const p = project(frame, [u, 0.3, v]); assert.ok(Math.hypot(p[0] - x, p[1] - y) < 1e-6); }
});
test('nothing that is read or touched is out of focus', () => {
  for (const narrow of [true, false]) for (const v of [loteria, memorama(30), { ...damas, board: startBoard() }]) {
    const plan = planOf(v as never, narrow);
    const { at, keep } = sharpness(plan);
    for (const c of plan.cells) for (const s of [-1, 1]) for (const y of [plan.top, plan.top + 0.6]) assert.ok(Math.abs(depthOf(plan, [c.x, y, c.z + (s * c.h) / 2]) - at) <= keep);
  }
});
test('every movement ends exactly at rest', () => {
  for (const f of [flip, slide, hop, drop]) { for (const k of [1, 1.01, 9]) assert.deepEqual(f(k), { go: 1, up: 0, turn: 1, bend: 0 }); for (let k = 0; k < 1; k += 0.01) assert.ok(f(k).up >= 0 && Number.isFinite(f(k).up)); const near = f(0.9999); assert.ok(near.up < 0.01 && Math.abs(near.go - 1) < 0.01); }
});
test('a hidden card has no picture', () => {
  const game = new Memorama(['a', 'b'], 2, 12, () => 0.42);
  const v = game.view(0);
  assert.ok(v.cards.every((_, i) => shownFace(v, i) === null));
  game.act(0, { flip: 5 });
  assert.deepEqual(game.view(1).cards.map((_, i) => shownFace(game.view(1), i) !== null).flatMap((s, i) => (s ? [i] : [])), [5]);
});
test('the table that won is the one shown at the end', () => {
  const v: LoteriaView = { ...loteria, winner: { seat: 1, table: Array.from({ length: 16 }, (_, i) => 20 + i), line: [0, 1, 2, 3] } };
  assert.equal(tablaOf(v).table[0], 20); assert.deepEqual(tablaOf(v).marks.flatMap((m, i) => (m ? [i] : [])), [0, 1, 2, 3]); assert.equal(tablaOf(loteria).table[0], 0);
});
test('the pieces follow a whole match and are always where the server says', () => {
  let seed = 7; const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let match = 0; match < 40; match++) {
    let board = startBoard(); let who = 0; let only: number | null = null;
    let men: Man[] = follow([], { board, last: null }).men;
    for (let n = 0; n < 160; n++) {
      const moves = movesFor(board, who, only);
      if (!moves.length) break;
      const m = moves[Math.floor(random() * moves.length)]!;
      const r = play(board, m);
      board = r.board;
      const step = follow(men, { board, last: m });
      assert.deepEqual([step.moved?.from, step.moved?.taken?.at ?? null, step.gone.length], [m.from, m.takes, 0]);
      assert.equal(step.men.find((o) => o.id === step.moved!.id)!.at, m.to);
      const again = follow(step.men, { board, last: m });
      assert.equal(again.moved, null, 'the same view twice moves nothing');
      men = step.men;
      assert.deepEqual(men.map((o) => [o.at, 1 + o.who + (o.king ? 2 : 0)]), board.flatMap((p, at) => (p ? [[at, p]] : [])));
      assert.equal(new Set(men.map((o) => o.id)).size, men.length);
      only = r.again ? m.to : null; if (!r.again) who = 1 - who;
    }
  }
});
test('after missing some moves, the pieces are still where the server says', () => {
  const men = follow([], { board: startBoard(), last: null }).men;
  const board = startBoard().map((p, i) => (i < 20 ? 0 : p)); board[3] = 3;
  const step = follow(men, { board, last: { from: 10, to: 3, takes: null } });
  assert.deepEqual(step.men.map((m) => m.at), board.flatMap((p, i) => (p ? [i] : [])));
});
test('each player sees their pieces near them', () => { const b = startBoard(); assert.equal(b[seen(0, 56)], 1); assert.equal(b[seen(1, 63)], 0); assert.equal(b[seen(1, 56)], 2); });
