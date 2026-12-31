import { useEffect, useRef, useState, type RefObject } from 'react';
import type { Grid } from '../../shared/arcade/bloques.ts';
import type { Board } from './bloquesScene.ts';
import { paintOf } from './looks.ts';

/** `loading`: the flat board is in use while the 3D gets ready. `flat`: there will be no 3D, so another thing may use the graphics card. */
export type Mode = 'loading' | 'solid' | 'flat';
const KEY = 'manugames.bloques.flat';
const saved = () => { try { return localStorage.getItem(KEY) === '1'; } catch { return false; } };
interface Seen { grid: Grid; hand: readonly (number | null)[]; stuck: readonly boolean[] }

/**
 * Puts the 3D board (bloquesScene.ts) under the flat one, which keeps listening to the mouse, the fingers, the keyboard and the screen reader. The flat one
 * is what is seen until the first image is ready, and also without WebGL 2, after losing the graphics card, or if the person prefers it.
 */
export function useBoard(grid: RefObject<HTMLElement | null>, playing: boolean, seat: number) {
  const host = useRef<HTMLDivElement>(null);
  const board = useRef<Board | null>(null);
  const seen = useRef<Seen | null>(null);
  const [want, setWant] = useState(() => !saved());
  const [mode, setMode] = useState<Mode>(want ? 'loading' : 'flat');
  useEffect(() => {
    if (!want || !playing) { setMode('flat'); return; }
    let off = false;
    const close = () => { board.current?.dispose(); board.current = null; };
    setMode('loading');
    // It comes apart, so that the page and the flat board do not wait for three.js.
    void import('./bloquesScene.ts').then(({ createBoard }) => {
      if (off || !host.current || !grid.current) return;
      const places = { host: host.current, grid: grid.current, slots: () => [...(host.current?.parentElement?.querySelectorAll<HTMLElement>('.hand button') ?? [])] };
      board.current = createBoard(places, paintOf(seat)?.main ?? null, { ready: () => { if (!off) setMode('solid'); }, lost: () => { if (off) return; close(); setMode('flat'); } });
      if (seen.current) board.current.sync(seen.current.grid, seen.current.hand, seen.current.stuck);
    }).catch(() => { if (off) return; close(); setMode('flat'); });
    return () => { off = true; close(); };
  }, [want, playing, seat, grid]);
  return {
    host, mode, want,
    /** null until it exists. */ get now() { return board.current; },
    sync(s: Seen) { seen.current = s; board.current?.sync(s.grid, s.hand, s.stuck); },
    prefer(solid: boolean) { try { localStorage.setItem(KEY, solid ? '' : '1'); } catch { /* only now */ } setWant(solid); },
  };
}
