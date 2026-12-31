import { useEffect, useRef, useState } from 'react';
import type { Told } from './backdropPage.ts';
import type { FromBackdrop, ToBackdrop } from './backdropWorker.ts';
import Drawer from './backdropWorker.ts?worker';
import './backdrop.css';

let send: ((message: ToBackdrop) => void) | null = null;
/** Something good happened: a burst in the backdrop, if there is one. */
export const cheer = (power = 1): void => send?.({ cheer: power });

/** A 3D scene behind the panels. The game never waits for it: it is downloaded when the page has nothing else to do and drawn apart, in a worker. Where that is not possible there is just no scene. */
export function Backdrop() {
  const host = useRef<HTMLDivElement>(null);
  const [on, setOn] = useState(false);
  const [fps, setFps] = useState('');
  /** Grows when the system took the graphics card away. */
  const [again, setAgain] = useState(0);
  useEffect(() => {
    const box = host.current!;
    let stop = () => { /* not open yet */ };
    const open = () => {
      const canvas = document.createElement('canvas');
      if (!('transferControlToOffscreen' in canvas)) return;
      const is = (query: string) => matchMedia(query).matches;
      let graphics = '{}';
      try { graphics = localStorage.getItem('manugames.graphics') || '{}'; } catch { /* automatic */ }
      const told: Told = { touch: is('(pointer: coarse)'), calm: is('(prefers-reduced-motion: reduce)'), graphics };
      const worker = new Drawer({ name: JSON.stringify(told) });
      const mine = (message: ToBackdrop) => worker.postMessage(message);
      const size = new ResizeObserver(() => mine({ size: [box.clientWidth, box.clientHeight] }));
      const hidden = () => mine({ hidden: document.hidden });
      stop = () => {
        stop = () => { /* once */ };
        if (send === mine) send = null;
        size.disconnect(); document.removeEventListener('visibilitychange', hidden);
        // It frees the graphics card and ends by itself; if it is stuck, it is ended from here.
        mine({ close: true }); setTimeout(() => worker.terminate(), 1000);
        canvas.remove(); setOn(false);
      };
      worker.onerror = (e) => { e.preventDefault(); stop(); };
      worker.onmessage = ({ data }: MessageEvent<FromBackdrop>) => {
        if (data === 'shown') { send = mine; setOn(true); }
        else if (data === 'none') stop();
        // Twice more; after that the plain background stays.
        else if (data === 'lost') { stop(); setAgain((n) => Math.min(2, n + 1)); }
        else setFps(data.fps);
      };
      box.prepend(canvas);
      const drawn = canvas.transferControlToOffscreen();
      worker.postMessage({ canvas: drawn, w: box.clientWidth, h: box.clientHeight, fps: new URLSearchParams(location.search).has('fps') } satisfies ToBackdrop, [drawn]);
      size.observe(box); document.addEventListener('visibilitychange', hidden); if (document.hidden) hidden();
    };
    // Safari has no requestIdleCallback.
    const idle = 'requestIdleCallback' in window;
    const wait = idle ? requestIdleCallback(open, { timeout: 2500 }) : setTimeout(open, 700);
    return () => { if (idle) cancelIdleCallback(wait as number); else clearTimeout(wait); stop(); };
  }, [again]);
  // The canvas has its own box, where React puts nothing.
  return <div className="backdrop" data-on={on || undefined} aria-hidden="true"><div ref={host} />{fps ? <output className="fps">{fps}</output> : null}</div>;
}
