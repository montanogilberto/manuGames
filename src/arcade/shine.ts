import type { CSSProperties } from 'react';
import { EFFECTS } from '../../shared/arcade/effects.ts';
import { net } from './net.ts';

/** On the pages without 3D players, the glow of a skin goes around the board or the name of whoever wears it. */
export function shine(seat: number): { 'data-shine'?: true; style?: CSSProperties } {
  const id = net.get().room?.effects[seat]?.[0];
  return id ? { 'data-shine': true, style: { '--shine': `#${EFFECTS[id].color.toString(16).padStart(6, '0')}` } as CSSProperties } : {};
}
