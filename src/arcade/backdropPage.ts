/** The backdrop is drawn in a worker, so that getting it ready never stops the game. Workers have no page: this puts in place the little of it that `createStage` asks for. It has to be imported before anything else. */

/** What the page knows and the worker cannot ask. It travels in the name of the worker, because it is needed from the first line. */
export interface Told { touch: boolean; calm: boolean; /** Choice of graphics, as `gfx/quality.ts` saves it. */ graphics: string }
export const told = JSON.parse(self.name) as Told;

/** The canvas of the page, for when three.js asks for one. */
let canvas: OffscreenCanvas;
export const lend = (c: OffscreenCanvas): void => { canvas = Object.assign(c, { style: {}, remove() { /* the page does it */ } }); };
const page = Object.assign(new EventTarget(), { hidden: false, createElementNS: () => canvas });
export const hide = (hidden: boolean): void => { page.hidden = hidden; page.dispatchEvent(new Event('visibilitychange')); };

Object.assign(self, {
  document: page, devicePixelRatio: 1,
  matchMedia: (query: string) => ({ matches: query.includes('coarse') ? told.touch : query.includes('reduced-motion') && told.calm }),
  localStorage: { getItem: () => told.graphics, setItem() { /* only the page saves */ } },
  // The page says when the size changes.
  ResizeObserver: class { observe() { /* nothing */ } disconnect() { /* nothing */ } },
});
