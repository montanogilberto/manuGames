import * as THREE from 'three';
import { SunLight } from 'three/addons/lights/SunLight.js';
import { baker, type Surface } from './gfx/bake.ts';
import { particles } from './gfx/particles.ts';
import { pipeline, type Grade, type Volume } from './gfx/post.ts';
import { Governor, qualityFor, type Quality } from './gfx/quality.ts';
import { installFog, makeSky, type Weather } from './gfx/sky.ts';

export interface Setting {
  weather: Weather; grade: Grade; volume: (quality: Quality) => Volume | null; near: number; far: number;
  /** Light of the sky on everything. */ ambient: number;
  /** A field that is always in view uses one shadow map, this wide and deep. Without it, two that follow the camera: a sharp one near and one for the distance. */ field?: [number, number];
  /** What the ground and the walls are made of. */ surfaces: readonly Surface[];
  /** At least this many pixels per point of the screen, where there is small text to read and few things to draw. */ sharp?: number;
}
/** The 3D needs WebGL 2, and some old devices do not have it. */
export class NoGraphics extends Error {}

/** What both 3D games share: the sky, the light, the final image, the loop and cleaning up. */
export function createStage(host: HTMLElement, { weather, grade, volume, near, far, ambient, field, surfaces, sharp = 0 }: Setting) {
  let renderer: THREE.WebGLRenderer;
  // The scene is drawn apart, with its own smoothing of edges.
  try { renderer = new THREE.WebGLRenderer({ antialias: false, depth: false, stencil: false, powerPreference: 'high-performance' }); } catch { throw new NoGraphics(); }
  const gl = renderer.getContext();
  const debug = gl.getExtension('WEBGL_debug_renderer_info');
  const quality = qualityFor(String(gl.getParameter(debug ? debug.UNMASKED_RENDERER_WEBGL : gl.RENDERER)));
  renderer.setPixelRatio(Math.min(devicePixelRatio, Math.max(sharp, quality.ratio)));
  renderer.shadowMap.enabled = quality.shadow > 0;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = grade.exposure;
  renderer.info.autoReset = false;
  // Asking for errors makes the page wait for each shader. In development they are still reported.
  renderer.debug.checkShaderErrors = import.meta.env.DEV;
  host.prepend(renderer.domElement);

  installFog(weather);
  const bake = baker(renderer, quality.texture, surfaces);
  const sky = makeSky(renderer, bake, weather, quality);
  const scene = new THREE.Scene();
  scene.background = sky.cube;
  scene.environment = sky.env;
  scene.environmentIntensity = ambient;
  // Only turns the haze on; its numbers are in `installFog`.
  scene.fog = new THREE.Fog(0xffffff);
  const camera = new THREE.PerspectiveCamera(60, 1, near, far);
  // Light from the sun, in the same units as the sky.
  const power = 20 * weather.power;
  const sun = field ? new THREE.DirectionalLight(sky.light, power) : new SunLight(sky.light, power);
  sun.position.copy(sky.sun).multiplyScalar(60);
  if (quality.shadow) {
    sun.castShadow = true;
    sun.shadow.mapSize.set(quality.shadow, quality.shadow);
    sun.shadow.normalBias = 0.05; sun.shadow.bias = -0.0004; sun.shadow.radius = 2.5;
    if (field) Object.assign(sun.shadow.camera, { left: -field[0], right: field[0], top: field[1], bottom: -field[1], near: 1, far: 130 });
    else sun.shadow.camera.far = quality.reach;
  }
  scene.add(sun);
  const sparks = particles(quality.particles, sky.light.clone().multiplyScalar(power / Math.PI), new THREE.Color(0.36, 0.42, 0.52).multiplyScalar(ambient * 0.7), bake);
  scene.add(sparks.mesh);
  const post = pipeline(renderer, quality, grade, sky.sun, sky.light, bake, volume(quality));

  const governor = new Governor(quality.tier);
  /** The canvas was emptied, or the last frame was drawn. */
  let [stale, drawn] = [true, false];
  const size = () => {
    const { clientWidth: w, clientHeight: h } = host;
    if (!w || !h) return;
    renderer.setSize(w, h); camera.aspect = w / h; camera.updateProjectionMatrix();
    const real = renderer.getDrawingBufferSize(new THREE.Vector2());
    post.size(real.x, real.y, governor.scale);
    stale = true;
  };
  const watch = new ResizeObserver(size);
  watch.observe(host);
  size();

  // With ?fps in the address: how it is running, for testing on any device.
  const board = new URLSearchParams(location.search).has('fps') ? document.createElement('output') : null;
  if (board) { board.className = 'fps'; host.append(board); }
  let [frames, since, busy] = [0, 0, 0];
  const report = (now: number, seen: { calls: number; triangles: number }) => {
    frames++;
    if (now - since < 500) return;
    const { memory } = renderer.info;
    board!.textContent = `${quality.tier} · ${Math.round((frames * 1000) / (now - since))} fps · CPU ${(busy / frames).toFixed(1)} ms · ${Math.round(governor.scale * 100)}%${governor.shed ? ` −${governor.shed}` : ''} · ${post.target.width}×${post.target.height} · ${seen.calls} dibujos · ${Math.round(seen.triangles / 1000)}k triángulos · ${memory.geometries} geo · ${memory.textures} tex`;
    [frames, since, busy] = [0, now, 0];
  };
  /** Other things to free at the end, such as textures made by hand. */
  const owned: { dispose(): void }[] = [];
  let last = 0;
  let closed = false;
  const lost = (e: Event) => { e.preventDefault(); renderer.setAnimationLoop(null); onLost?.(); };
  let onLost: (() => void) | undefined;
  renderer.domElement.addEventListener('webglcontextlost', lost);
  return {
    scene, camera, renderer, sun, sky, quality, bake, post, sparks, owned,
    /** Seconds since it opened, for the shaders. */ time: sparks.uTime,
    /** The system took the graphics card away: everything has to be made again. */
    lost(again: () => void) { onLost = again; },
    /** `dt` in seconds, never more than a tenth: a hidden tab stops and then continues. When `draw` returns false nothing has moved, and the image stays as it is, which saves battery. */
    loop(draw: (dt: number, now: number) => boolean | void, ready?: () => void) {
      const frame = (now: number) => {
        const begin = performance.now();
        const dt = Math.min(0.1, (now - last) / 1000);
        if (last && drawn && governor.frame(now - last)) size();
        last = now;
        drawn = draw(dt, now) !== false || stale;
        if (!drawn) { [frames, since, busy] = [0, now, 0]; return; }
        stale = false;
        sparks.flush((sparks.uTime.value + dt));
        post.time.value = sparks.uTime.value;
        renderer.info.reset();
        const seen = post.render(scene, camera, governor.shed);
        busy += performance.now() - begin;
        if (board) report(now, seen);
        ready?.(); ready = undefined;
      };
      // All the shaders at once, in the background, instead of one by one in the first image.
      renderer.setRenderTarget(post.target);
      const compiled = renderer.compileAsync(scene, camera);
      renderer.setRenderTarget(null);
      // If that takes too long, the first image waits for what is missing.
      void Promise.race([compiled, new Promise((done) => setTimeout(done, 6000))]).then(() => { if (!closed) renderer.setAnimationLoop(frame); });
    },
    dispose() {
      closed = true;
      renderer.setAnimationLoop(null);
      renderer.domElement.removeEventListener('webglcontextlost', lost);
      watch.disconnect();
      scene.traverse((o) => {
        const { geometry, material } = o as THREE.Mesh;
        geometry?.dispose();
        for (const m of Array.isArray(material) ? material : material ? [material] : []) { (m as THREE.MeshStandardMaterial).map?.dispose(); m.dispose(); }
        (o as THREE.InstancedMesh).isInstancedMesh && (o as THREE.InstancedMesh).dispose();
        (o as THREE.SkinnedMesh).isSkinnedMesh && (o as THREE.SkinnedMesh).skeleton.dispose();
      });
      for (const o of owned) o.dispose();
      sun.dispose(); post.dispose(); bake.dispose(); sky.dispose();
      renderer.dispose();
      // Browsers allow few of these at a time, and free them late.
      renderer.forceContextLoss();
      renderer.domElement.remove(); board?.remove();
    },
  };
}
export type Stage = ReturnType<typeof createStage>;

/** Darkens the ground right under something. Without shadows, it is also its shadow. */
export function contact(width: number, long: number, strength = 0.5): THREE.Mesh {
  const g = new THREE.PlaneGeometry(width, long).rotateX(-Math.PI / 2);
  const m = new THREE.Mesh(g, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { uK: { value: strength } }, vertexShader: 'varying vec2 vAt; void main() { vAt = uv * 2. - 1.; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }', fragmentShader: 'uniform float uK; varying vec2 vAt; void main() { gl_FragColor = vec4(vec3(0.), uK * smoothstep(1., .15, length(vAt))); }' }));
  m.position.y = 0.025; m.renderOrder = 2;
  return m;
}
export const CALM = matchMedia('(prefers-reduced-motion: reduce)').matches;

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
