import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import type { MesaView } from '../../shared/arcade/mesa.ts';
import { CHOICES, choiceOf, choose, type Choice } from './gfx/quality.ts';
import type { Table } from './mesaScene.ts';
import './mesa.css';

/** While the 3D table is on, it makes its own sounds. */
export const solid = { on: false };

const KEY = 'manugames.mesa.flat';
const readFlat = () => { try { return localStorage.getItem(KEY) === '1'; } catch { return false; } };
const saveFlat = (flat: boolean) => { try { localStorage.setItem(KEY, flat ? '1' : ''); } catch { /* only for this match */ } };
type Look = Choice | 'flat';

/**
 * Puts the 3D table under the flat board (`children`). The flat board is there from the first moment and can be played; the 3D is downloaded after,
 * and without WebGL 2, or if the system takes the graphics card away twice, the flat one stays.
 */
export function MesaTable({ v, behind, children }: { v: MesaView; /** Another 3D scene for the background, shown only while this table is not. */ behind: ReactNode; children: ReactNode }) {
  const host = useRef<HTMLDivElement>(null);
  const table = useRef<Table | null>(null);
  const latest = useRef(v);
  const [look, setLook] = useState<Look>(() => (readFlat() ? 'flat' : choiceOf()));
  const [state, setState] = useState<'loading' | 'on' | 'none'>('loading');
  /** Times that the graphics card was lost. */
  const [again, setAgain] = useState(0);
  const [bar] = useState(() => document.querySelector('.bar'));
  // Whoever only watches a lotería has no table of their own.
  const empty = v.play === 'loteria' && !v.table.length;
  const wanted = look !== 'flat' && !empty && again < 2;
  useEffect(() => {
    if (!wanted) { setState('none'); return; }
    let off = false;
    let stop = () => { /* not open yet */ };
    setState('loading');
    // One frame later, so that the flat board is already on the screen.
    const wait = requestAnimationFrame(() => {
      void Promise.all([import('./mesaScene.ts'), import('./gfx/space.ts')]).then(([{ mesaTable }, { createSpace }]) => {
        if (off) return;
        const space = createSpace('room');
        stop = () => space.dispose();
        const mine = mesaTable(host.current!, latest.current, {
          ready: () => { if (!off) { solid.on = true; setState('on'); } },
          lost: () => { if (!off) { setState('none'); setAgain((n) => n + 1); } },
          // Paper is a short rustle. The measures of the table are widths of a card, not meters, so everything is near.
          hit: (what, x, y, z, strength) => space.hit(what === 'paper' ? 'grass' : what, x, y, z, strength * (what === 'paper' ? 0.5 : 0.8), { near: 60, gone: 400 }),
          frame: (stage, dt) => space.frame(stage.camera, dt),
        });
        stop = () => { mine.dispose(); space.dispose(); };
        table.current = mine;
        mine.show(latest.current);
      }).catch(() => { if (!off) setState('none'); });
    });
    return () => { off = true; cancelAnimationFrame(wait); solid.on = false; table.current = null; stop(); };
  }, [look, wanted, again]);
  useEffect(() => { latest.current = v; table.current?.show(v); }, [v]);
  // The page changed its measures: the table goes to its new place before anything is seen.
  useLayoutEffect(() => { if (state === 'on') table.current?.look(); }, [state]);
  return (
    <div className="mesa3d" data-solid={state === 'on' || undefined}>
      {state === 'none' && behind}
      <div className="under" ref={host} aria-hidden="true" />
      {children}
      {bar && createPortal(
        <label className="graphics"><span>Gráficos</span>
          <select value={look} aria-label="Gráficos" onChange={(e) => { const next = e.target.value as Look; saveFlat(next === 'flat'); if (next !== 'flat') choose(next); setAgain(0); setLook(next); e.target.blur(); }}>
            {Object.entries(CHOICES).map(([id, text]) => <option key={id} value={id}>{text}</option>)}
            <option value="flat">Tablero plano</option>
          </select>
        </label>, bar)}
    </div>
  );
}
