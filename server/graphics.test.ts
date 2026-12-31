import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Governor } from '../src/arcade/gfx/quality.ts';

Object.assign(globalThis, { document: { hidden: false }, localStorage: { getItem: () => null, setItem() { /* nothing to keep */ } } });
/** Plays `seconds` where each frame takes what `ms` says. Returns the governor and how many times it changed something. */
function play(seconds: number, ms: (g: Governor, second: number) => number) {
  const g = new Governor('high'); let time = 0; let changes = 0;
  while (time < seconds * 1000) { const frame = ms(g, time / 1000); time += frame; if (g.frame(frame)) changes++; }
  return { g, changes };
}
test('a slow start does not lower the graphics', () => { assert.equal(play(60, (_, s) => (s < 3 ? 100 : 16.7)).changes, 0); });
test('after a slow moment, the graphics go back up', () => { const { g } = play(150, (_, s) => (s > 10 && s < 13 ? 60 : 16.7)); assert.deepEqual([g.scale, g.shed], [1, 0]); });
test('a card that is a little slow finds its resolution without changing all the time', () => { const { g, changes } = play(180, (g) => Math.max(16.7, 30 * g.scale ** 2)); assert.ok(g.scale >= 0.6 && g.scale < 0.85 && changes < 10, `${g.scale} ${changes}`); });
test('a device that cannot keep up ends at the least', () => { for (const ms of [50, 400]) { const { g } = play(30, () => ms); assert.deepEqual([g.scale, g.shed], [0.6, 2]); } });
