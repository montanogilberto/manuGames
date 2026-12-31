import { useEffect, useRef, useState, type CSSProperties, type PointerEvent } from 'react';
import { colorOf, fits, fitsAnywhere, levelOf, PIECES, pointsFor, put, SIDE, type BloquesAct, type BloquesView, type Grid } from '../../shared/arcade/bloques.ts';
import { Backdrop, cheer } from './Backdrop.tsx';
import { net, useNet } from './net.ts';
import { sound } from './sound.ts';

const BEST = 'manugames.bloques.best';
const best = { get: () => { try { return Number(localStorage.getItem(BEST)) || 0; } catch { return 0; } }, set: (n: number) => { try { localStorage.setItem(BEST, String(n)); } catch { /* not saved */ } } };
/** Fingers cover the piece, so it is drawn this far above them. */
const LIFT = 70;

interface Drag { slot: number; piece: number; /** Pointer. */ px: number; py: number; lift: number; cell: number; /** Where it would fall, or null. */ at: { x: number; y: number } | null }

function PieceView({ piece, size }: { piece: number; size: string }) {
  const cells = PIECES[piece]!;
  const [w, h] = [Math.max(...cells.map(([x]) => x)) + 1, Math.max(...cells.map(([, y]) => y)) + 1];
  return <span className="piece" style={{ '--cell': size, gridTemplateColumns: `repeat(${w}, var(--cell))`, gridTemplateRows: `repeat(${h}, var(--cell))` } as CSSProperties}>{cells.map(([x, y]) => <i key={`${x}${y}`} data-c={colorOf(piece)} style={{ gridColumn: x + 1, gridRow: y + 1 }} />)}</span>;
}

export default function Bloques() {
  const v = useNet((s) => s.view) as BloquesView;
  const board = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  /** A drag also ends in a click, which must not choose the piece. */
  const dragged = useRef(false);
  /** Piece chosen with the keyboard or a touch, and the cell where it goes. */
  const [chosen, setChosen] = useState<number | null>(null);
  const [cursor, setCursor] = useState({ x: 0, y: 0 });
  /** Moves already drawn that the server has not confirmed. */
  const [ahead, setAhead] = useState<{ grid: Grid; hand: (number | null)[]; moves: number } | null>(null);
  const [flash, setFlash] = useState<{ cells: number[]; text: string; n: number } | null>(null);
  const [record] = useState(best.get);
  const { mine } = v;
  const now = mine && ahead && ahead.moves > mine.moves ? ahead : mine;
  const own = v.all[v.me];
  const open = v.inMs === 0 && !v.over && now !== null;

  const falls = mine?.falls ?? 0;
  const seen = useRef(falls);
  useEffect(() => { if (falls > seen.current) { seen.current = falls; setAhead(null); setFlash({ cells: [], text: 'Sin espacio: tablero nuevo', n: Date.now() }); sound.bad(); } }, [falls]);
  // If the server refused a move, or it was lost, its board is the good one.
  useEffect(() => { if (!ahead) return; const t = setTimeout(() => setAhead(null), 1500); return () => clearTimeout(t); }, [ahead]);
  useEffect(() => { if (!flash) return; const t = setTimeout(() => setFlash(null), 1000); return () => clearTimeout(t); }, [flash]);
  const score = own?.score ?? 0;
  useEffect(() => { if (v.over && score > record) best.set(score); }, [v.over, score, record]);
  useEffect(() => { if (v.inMs > 0) sound.tone(440, 440, 0.1); else if (!v.over) sound.tone(880, 880, 0.2); }, [v.inMs, v.over]);

  const first = own ? v.all.every((p) => p.score <= own.score) : false;
  useEffect(() => { if (v.over && first) cheer(3); }, [v.over, first]);

  const drop = (slot: number, x: number, y: number): boolean => {
    const piece = now?.hand[slot];
    if (!open || piece === null || piece === undefined || !fits(now.grid, piece, x, y)) return false;
    const message: BloquesAct = { slot, x, y };
    if (!net.act(message)) return false;
    const { grid, lines, cleared } = put(now.grid, piece, x, y);
    setAhead({ grid, hand: now.hand.map((h, i) => (i === slot ? null : h)), moves: now.moves + 1 });
    if (lines) { setFlash({ cells: cleared, text: `+${pointsFor(piece, lines, levelOf(own?.lines ?? 0))}${lines > 1 ? ` · ¡${lines} a la vez!` : ''}`, n: Date.now() }); cheer(lines); sound.tune([523, 659, 784, 1047].slice(0, lines + 1), 0.08); } else sound.tone(260, 200, 0.07);
    return true;
  };

  const place = (d: Omit<Drag, 'at'>): Drag['at'] => {
    const box = board.current!.getBoundingClientRect();
    const cells = PIECES[d.piece]!;
    const [w, h] = [Math.max(...cells.map(([x]) => x)) + 1, Math.max(...cells.map(([, y]) => y)) + 1];
    const x = Math.round((d.px - box.left) / d.cell - w / 2);
    const y = Math.round((d.py - d.lift - box.top) / d.cell - h / 2);
    return now && fits(now.grid, d.piece, x, y) ? { x, y } : null;
  };
  const grab = (e: PointerEvent, slot: number, piece: number) => {
    if (!open || e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const base = { slot, piece, px: e.clientX, py: e.clientY, lift: e.pointerType === 'mouse' ? 0 : LIFT, cell: board.current!.getBoundingClientRect().width / SIDE };
    dragged.current = false;
    setDrag({ ...base, at: null });
  };
  const pull = (e: PointerEvent) => { if (drag) { if (Math.hypot(e.clientX - drag.px, e.clientY - drag.py) > 3) dragged.current = true; const d = { ...drag, px: e.clientX, py: e.clientY }; setDrag({ ...d, at: place(d) }); } };
  const release = () => { if (drag?.at && dragged.current) { drop(drag.slot, drag.at.x, drag.at.y); setChosen(null); } setDrag(null); };

  const keys = (e: React.KeyboardEvent) => {
    const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (step) { e.preventDefault(); setCursor((c) => ({ x: Math.max(0, Math.min(SIDE - 1, c.x + step[0]!)), y: Math.max(0, Math.min(SIDE - 1, c.y + step[1]!)) })); }
    else if ((e.key === 'Enter' || e.key === ' ') && chosen !== null) { e.preventDefault(); if (drop(chosen, cursor.x, cursor.y)) setChosen(null); else sound.bad(); }
  };
  const picked = chosen !== null ? now?.hand[chosen] : null;
  const ghostPiece = drag ? drag.piece : picked;
  const ghostAt = drag ? drag.at : picked !== null && picked !== undefined && now && fits(now.grid, picked, cursor.x, cursor.y) ? cursor : null;
  const ghost = new Set(ghostAt && ghostPiece !== null && ghostPiece !== undefined ? PIECES[ghostPiece]!.map(([x, y]) => (ghostAt.y + y) * SIDE + ghostAt.x + x) : []);
  const ranking = v.all.map((p, i) => ({ ...p, i })).sort((a, b) => b.score - a.score);
  const time = `${Math.floor(v.leftMs / 60_000)}:${String((v.leftMs / 1000) % 60).padStart(2, '0')}`;

  return (
    <>
    <Backdrop />
    <main className="bloques">
      <div className="counters">
        <div><span>Tiempo</span><b data-hurry={v.leftMs <= 15_000 || undefined}>{time}</b></div>
        {own && <><div><span>Puntos</span><b>{score.toLocaleString('es-MX')}</b></div><div><span>Nivel</span><b>{levelOf(own.lines)}</b></div><div><span>Récord</span><b>{Math.max(record, score).toLocaleString('es-MX')}</b></div></>}
      </div>
      {now ? (
        <div className="mine">
          <div className="grid" ref={board} tabIndex={0} role="application" aria-label="Tablero. Elige una pieza, muévete con las flechas y colócala con Enter." onKeyDown={keys}>
            {now.grid.map((c, i) => <i key={i} data-c={c || undefined} data-ghost={ghost.has(i) ? colorOf(ghostPiece!) : undefined} data-flash={flash?.cells.includes(i) || undefined}
              onClick={() => { const at = { x: i % SIDE, y: Math.floor(i / SIDE) }; setCursor(at); if (chosen !== null && drop(chosen, at.x, at.y)) setChosen(null); }} />)}
            {v.inMs > 0 && <strong className="count">{v.inMs / 1000}</strong>}
            {flash && <strong className="gain" key={flash.n}>{flash.text}</strong>}
          </div>
          <div className="hand">
            {now.hand.map((p, slot) => (
              <button type="button" key={slot} disabled={p === null || !open} aria-pressed={chosen === slot} aria-label={p === null ? 'Vacío' : `Pieza ${slot + 1}`} data-stuck={(p !== null && !fitsAnywhere(now.grid, p)) || undefined} data-held={drag?.slot === slot || undefined}
                onPointerDown={(e) => p !== null && grab(e, slot, p)} onPointerMove={pull} onPointerUp={release} onPointerCancel={() => setDrag(null)} onClick={() => { if (!dragged.current) setChosen(chosen === slot ? null : slot); dragged.current = false; }}>{p !== null && <PieceView piece={p} size="clamp(14px, 4.200vw, 22px)" />}</button>
            ))}
          </div>
        </div>
      ) : <p className="note flat">Estás mirando esta partida. Juegas en la siguiente.</p>}
      {v.all.length > 1 && <ol className="rivals">{ranking.map((p) => (
        <li key={p.nick} data-me={p.i === v.me || undefined}><div className="mini" aria-hidden="true">{p.grid.map((c, i) => <i key={i} data-c={c || undefined} />)}</div><div><span>{p.i === v.me ? 'Tú' : p.nick}</span><b>{p.score.toLocaleString('es-MX')}</b></div></li>
      ))}</ol>}
      {drag && <div className="dragged" style={{ left: drag.px, top: drag.py - drag.lift }}><PieceView piece={drag.piece} size={`${drag.cell}px`} /></div>}
    </main>
    </>
  );
}
