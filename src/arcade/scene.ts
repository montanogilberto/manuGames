import * as THREE from 'three';

/** What both 3D games share: the canvas, the light, the loop and cleaning up. */
export function createStage(host: HTMLElement, { sky, far, shadows }: { sky: number; far: number; shadows: boolean }) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.shadowMap.enabled = shadows;
  host.prepend(renderer.domElement);
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(sky);
  const camera = new THREE.PerspectiveCamera(60, 1, 0.1, far);
  scene.add(new THREE.HemisphereLight(0xffffff, 0x8a9a78, 1.9));
  const sun = new THREE.DirectionalLight(0xfff1d6, 2.4);
  sun.position.set(18, 34, 14);
  scene.add(sun);
  const size = () => { const { clientWidth: w, clientHeight: h } = host; if (!w || !h) return; renderer.setSize(w, h); camera.aspect = w / h; camera.updateProjectionMatrix(); };
  const watch = new ResizeObserver(size);
  watch.observe(host);
  size();
  let last = 0;
  return {
    scene, camera, renderer, sun,
    /** `dt` in seconds, never more than a tenth: a hidden tab stops and then continues. */
    loop(draw: (dt: number, now: number) => void) { renderer.setAnimationLoop((now) => { const dt = Math.min(0.1, (now - last) / 1000); last = now; draw(dt, now); renderer.render(scene, camera); }); },
    dispose() {
      renderer.setAnimationLoop(null);
      watch.disconnect();
      scene.traverse((o) => {
        const { geometry, material } = o as THREE.Mesh;
        geometry?.dispose();
        for (const m of Array.isArray(material) ? material : material ? [material] : []) { (m as THREE.MeshStandardMaterial).map?.dispose(); m.dispose(); }
      });
      renderer.dispose();
      renderer.domElement.remove();
    },
  };
}

export const paint = (color: number, rough = 0.8) => new THREE.MeshStandardMaterial({ color, roughness: rough });
export function part(geometry: THREE.BufferGeometry, material: THREE.Material, x = 0, y = 0, z = 0): THREE.Mesh { const m = new THREE.Mesh(geometry, material); m.position.set(x, y, z); m.castShadow = true; return m; }

/** A name that always faces the camera. */
export function label(text: string, color = '#fff'): THREE.Sprite {
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = [512, 96];
  const c = canvas.getContext('2d')!;
  c.font = '700 52px "Avenir Next", "Segoe UI", Roboto, sans-serif';
  c.textAlign = 'center'; c.textBaseline = 'middle';
  c.lineWidth = 12; c.lineJoin = 'round'; c.strokeStyle = '#000b'; c.fillStyle = color;
  c.strokeText(text, 256, 48, 500); c.fillText(text, 256, 48, 500);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map, depthWrite: false }));
  sprite.scale.set(4.2, 0.79, 1);
  return sprite;
}

export const turnTo = (from: number, to: number) => { const d = (to - from) % (2 * Math.PI); return d > Math.PI ? d - 2 * Math.PI : d < -Math.PI ? d + 2 * Math.PI : d; };
export const mix = (a: number, b: number, k: number) => a + (b - a) * k;
export const mixAngle = (a: number, b: number, k: number) => a + turnTo(a, b) * k;

/** Snapshots arrive unevenly; they are shown a little late, so there are always two to draw between. */
export class Timeline<T> {
  private readonly items: { at: number; v: T }[] = [];
  private readonly every: number;
  constructor(every: number) { this.every = every; }
  push(v: T): void {
    const now = performance.now();
    const last = this.items.at(-1);
    const due = last ? last.at + this.every : now;
    this.items.push({ v, at: !last || Math.abs(now - due) > 200 ? now : due + (now - due) * 0.1 });
    if (this.items.length > 20) this.items.shift();
  }
  get last(): T | undefined { return this.items.at(-1)?.v; }
  sample(): { a: T; b: T; k: number } | null {
    const at = performance.now() - this.every * 1.6;
    const { items } = this;
    if (!items.length) return null;
    for (let i = items.length - 1; i > 0; i--) {
      const [p, q] = [items[i - 1]!, items[i]!];
      if (p.at <= at) return { a: p.v, b: q.v, k: Math.min(1.5, (at - p.at) / Math.max(1, q.at - p.at)) };
    }
    return { a: items[0]!.v, b: items[0]!.v, k: 0 };
  }
}

/** Keys held right now, by their place on the keyboard. */
export function watchKeys() {
  const down = new Set<string>();
  const press = (e: KeyboardEvent) => {
    if ((e.target as HTMLElement).closest?.('button, a, input') && (e.code === 'Space' || e.code === 'Enter')) (e.target as HTMLElement).blur();
    if (/^(Arrow|Space)/.test(e.code)) e.preventDefault();
    down.add(e.code);
  };
  const free = (e: KeyboardEvent) => { down.delete(e.code); };
  const clear = () => down.clear();
  addEventListener('keydown', press); addEventListener('keyup', free); addEventListener('blur', clear);
  return {
    any: (...codes: string[]) => codes.some((c) => down.has(c)),
    stop: () => { removeEventListener('keydown', press); removeEventListener('keyup', free); removeEventListener('blur', clear); },
  };
}
