import { hide, lend } from './backdropPage.ts';
import { lagoon } from './backdrop.ts';

export type ToBackdrop = { canvas: OffscreenCanvas; w: number; h: number; fps: boolean } | { size: [w: number, h: number] } | { hidden: boolean } | { cheer: number } | { close: true };
/** `lost`: the system took the graphics card away. `fps`: how it is running, with ?fps in the address. */
export type FromBackdrop = 'shown' | 'none' | 'lost' | { fps: string };

const say = (message: FromBackdrop) => (self as unknown as { postMessage(m: FromBackdrop): void }).postMessage(message);
let scene: ReturnType<typeof lagoon> | null = null;
self.onmessage = ({ data }: MessageEvent<ToBackdrop>) => {
  if ('canvas' in data) {
    lend(data.canvas);
    // Without WebGL 2, or with any other problem, the plain background stays.
    try { scene = lagoon(data.w, data.h, data.fps ? (fps) => say({ fps }) : null); } catch { say('none'); return; }
    scene.lost(() => say('lost'));
    scene.shown.then(() => say('shown'), () => say('none'));
  } else if ('size' in data) scene?.resize(...data.size);
  else if ('hidden' in data) hide(data.hidden);
  else if ('cheer' in data) scene?.cheer(data.cheer);
  else { scene?.dispose(); self.close(); }
};
