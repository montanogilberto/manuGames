import { useRef, useState, type PointerEvent, type ReactNode } from 'react';

export const TOUCH = matchMedia('(pointer: coarse)').matches;

/** A button that counts while it is held, with any finger. */
export function Hold({ className = '', label, on, children }: { className?: string; label: string; on: (down: boolean) => void; children: ReactNode }) {
  const [down, setDown] = useState(false);
  const change = (next: boolean) => { setDown(next); on(next); };
  return (
    <button type="button" className={`pad ${className}`} aria-label={label} data-down={down || undefined}
      onPointerDown={(e) => { e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId); change(true); }}
      onPointerUp={() => change(false)} onPointerCancel={() => change(false)} onContextMenu={(e) => e.preventDefault()}>{children}</button>
  );
}

const REACH = 56;
/** The stick appears where the finger lands. */
export function Stick({ on }: { on: (x: number, y: number) => void }) {
  const from = useRef<{ id: number; x: number; y: number } | null>(null);
  const [at, setAt] = useState<{ x: number; y: number; dx: number; dy: number } | null>(null);
  const move = (e: PointerEvent) => {
    const f = from.current;
    if (!f || f.id !== e.pointerId) return;
    const [dx, dy] = [e.clientX - f.x, e.clientY - f.y];
    const k = Math.min(1, REACH / (Math.hypot(dx, dy) || 1));
    setAt({ x: f.x, y: f.y, dx: dx * k, dy: dy * k });
    on((dx * k) / REACH, (dy * k) / REACH);
  };
  const end = (e: PointerEvent) => { if (from.current?.id !== e.pointerId) return; from.current = null; setAt(null); on(0, 0); };
  return (
    <div className="stick" onContextMenu={(e) => e.preventDefault()} onPointerMove={move} onPointerUp={end} onPointerCancel={end}
      onPointerDown={(e) => { if (from.current) return; e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId); from.current = { id: e.pointerId, x: e.clientX, y: e.clientY }; setAt({ x: e.clientX, y: e.clientY, dx: 0, dy: 0 }); }}>
      {at ? <i style={{ left: at.x, top: at.y }}><b style={{ transform: `translate(${at.dx}px, ${at.dy}px)` }} /></i> : <span>Mueve aquí</span>}
    </div>
  );
}
