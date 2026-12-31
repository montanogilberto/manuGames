import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { CARDS, FACES, type DamasView, type LoteriaView, type MemoramaView, type MesaView } from '../../shared/arcade/mesa.ts';
import type { Surface } from './gfx/bake.ts';
import { Bodies } from './gfx/bodies.ts';
import { at, dye, join, picture, plain, varnished } from './gfx/shapes.ts';
import { paintOf } from './looks.ts';
import { CARD, drop, fit, flip, follow, hop, jitter, onTable, planOf, ratioOf, seen, sharpness, shownFace, slide, tablaOf, TOUCHES, touchArea, type Frame, type Lift, type Man, type Plan } from './mesaPlan.ts';
import { CALM, contact, createStage, type Setting, type Stage } from './scene.ts';
import { TOUCH } from './touch.tsx';

/** Late afternoon on a terrace. The sun comes from behind the table, to the left, so the shadows fall toward the person. */
export const settingOf = (play: MesaView['play']): Setting => ({
  surfaces: (play === 'damas' ? ['wood', 'metal'] : ['wood']) satisfies Surface[],
  weather: { height: 40, turn: 218, haze: 2.2, power: 0.62, clouds: 0.42, fog: 0, thin: 0.02, ground: 0x6b4a2e },
  grade: { exposure: 0.62, saturation: 1.06, contrast: 1.04, dark: [1.03, 0.99, 0.95], light: [1.03, 1, 0.95], bloom: 0.05, glow: 3, rays: 0, heat: 0 },
  volume: () => null, near: 2, far: 200, ambient: 1.1, field: [13, 11], sharp: TOUCH ? 2 : 1.5,
});

const RED = '#a8241c';
const HALF_TURN = Math.PI;
/** Measured in widths of a card. */
const THICK = 0.026;

/** Where something is. `roll` turns a card over: 0 is face up. */
interface Pose { x: number; y: number; z: number; yaw: number; roll: number; size: number }
const pose = (x = 0, y = 0, z = 0, yaw = 0, roll = 0, size = 1): Pose => ({ x, y, z, yaw, roll, size });
/** Takes something from where it is now to its place. Another order in the middle starts from there, so nothing is ever waited for. */
class Mover {
  readonly now: Pose; rest: Pose; bend = 0;
  private from: Pose; private curve: (k: number) => Lift = slide; private k = 1; private seconds = 1; private wait = 0;
  private marks: [at: number, run: () => void][] = [];
  constructor(rest: Pose) { this.rest = rest; this.now = { ...rest }; this.from = rest; }
  get moving(): boolean { return this.k < 1; }
  /** `marks`: things that happen on the way, such as a sound. They always happen, even if it is interrupted. */
  go(rest: Pose, curve: (k: number) => Lift, seconds: number, marks: [number, () => void][] = [], wait = 0): void {
    this.end();
    this.from = { ...this.now }; this.rest = rest; this.curve = curve; this.seconds = seconds; this.marks = marks; this.wait = wait; this.k = 0;
    if (CALM) this.put();
  }
  private end(): void { const left = this.marks; this.marks = []; for (const [, run] of left) run(); }
  /** At once, without moving. */
  put(rest = this.rest): void { this.rest = rest; Object.assign(this.now, rest); this.bend = 0; this.k = 1; this.end(); }
  step(dt: number): boolean {
    if (this.k >= 1) return false;
    if (this.wait > 0) { this.wait -= dt; return true; }
    this.k += dt / this.seconds;
    if (this.k >= 1) { this.put(); return true; }
    const { from: a, rest: b, now } = this;
    const { go, up, turn, bend } = this.curve(this.k);
    const mix = (p: number, q: number, k: number) => p + (q - p) * k;
    now.x = mix(a.x, b.x, go); now.z = mix(a.z, b.z, go); now.y = mix(a.y, b.y, go) + up * b.size; now.size = mix(a.size, b.size, go);
    now.yaw = mix(a.yaw, b.yaw, turn); now.roll = mix(a.roll, b.roll, turn); this.bend = bend;
    while (this.marks.length && this.marks[0]![0] <= this.k) this.marks.shift()![1]();
    return true;
  }
}
/** Lifts a little what the mouse, the finger or the keyboard is on. */
class Raised {
  readonly now: number[] = []; private readonly want: number[] = [];
  set(i: number, much: number): void { this.want[i] = much; }
  step(dt: number): boolean {
    let moving = false;
    this.want.forEach((w, i) => { const v = this.now[i] ?? 0; if (Math.abs(w - v) < 0.002) { if (v !== w) { this.now[i] = w; moving = true; } } else { this.now[i] = CALM ? w : v + (w - v) * (1 - Math.exp(-20 * dt)); moving = true; } });
    return moving;
  }
}

/** Many equal things in one draw. They are written again, in order, on every image where something moves; there are never more than a hundred. */
class Batch {
  readonly mesh: THREE.InstancedMesh; private n = 0;
  private readonly m = new THREE.Matrix4(); private readonly q = new THREE.Quaternion(); private readonly e = new THREE.Euler(0, 0, 0, 'YXZ'); private readonly p = new THREE.Vector3(); private readonly s = new THREE.Vector3(); private readonly c = new THREE.Color();
  constructor(geometry: THREE.BufferGeometry, material: THREE.Material, most: number, shadow = true) {
    this.mesh = new THREE.InstancedMesh(geometry, material, most);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage); this.mesh.frustumCulled = false; this.mesh.castShadow = this.mesh.receiveShadow = shadow;
    this.mesh.setColorAt(0, this.c);
  }
  begin(): void { this.n = 0; }
  /** Returns its number, or -1 if there is no more room. */
  put(p: Pose, sx: number, sy: number, sz: number, color: THREE.ColorRepresentation = 0xffffff, tip = 0): number {
    if (this.n >= this.mesh.instanceMatrix.count) return -1;
    this.m.compose(this.p.set(p.x, p.y, p.z), this.q.setFromEuler(this.e.set(tip, p.yaw, p.roll)), this.s.set(sx * p.size, sy * p.size, sz * p.size));
    this.mesh.setMatrixAt(this.n, this.m); this.mesh.setColorAt(this.n, this.c.set(color));
    return this.n++;
  }
  /** One of the loose ones, whose matrix is worked out elsewhere. */
  loose(bodies: Bodies, i: number, scale: number, color: THREE.ColorRepresentation): void {
    if (this.n >= this.mesh.instanceMatrix.count) return;
    bodies.write(i, this.mesh.instanceMatrix.array, this.n, scale); this.mesh.setColorAt(this.n++, this.c.set(color));
  }
  end(): void { this.mesh.count = this.n; this.mesh.visible = this.n > 0; this.mesh.instanceMatrix.needsUpdate = true; this.mesh.instanceColor!.needsUpdate = true; }
}

/** Gives a piece the grain of the wood: along X, or along Z. Every board is cut from another part of the tree. */
function grain(g: THREE.BufferGeometry, seed: number, scale = 7, along: 'x' | 'z' = 'x'): THREE.BufferGeometry {
  const p = g.getAttribute('position');
  const uv = new Float32Array(p.count * 2);
  const [a, b] = [jitter(seed) * 9, jitter(seed + 50) * 9];
  for (let i = 0; i < p.count; i++) { const [x, z] = [p.getX(i), p.getZ(i) + p.getY(i) * 0.7]; uv[i * 2] = (along === 'x' ? x : z) / scale + a; uv[i * 2 + 1] = (along === 'x' ? z : x) / scale + b; }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return g;
}
const box = (w: number, h: number, d: number, x: number, y: number, z: number, r = 0.03) => at(new RoundedBoxGeometry(w, h, d, 2, r), x, y, z);
const lathe = (points: [number, number][], sides = 40) => new THREE.LatheGeometry(points.map(([x, y]) => new THREE.Vector2(x, y)), sides);
const tone = (hex: string, k: number) => new THREE.Color(hex).multiplyScalar(k);

/** A sheet of thick paper, 1 wide, with round corners and enough points to bend. `part` says which side each point is on: 0 the picture, 1 the back, 2 the edge. */
function paper(): THREE.BufferGeometry {
  const [w, d, r] = [0.5, CARD / 2, 0.075];
  const line = (half: number) => { const inner = Array.from({ length: 7 }, (_, i) => -half + r + ((half - r) * 2 * i) / 6); return [-half, -half + r * 0.3, ...inner, half - r * 0.3, half]; };
  const [xs, zs] = [line(w), line(d)];
  const n = xs.length;
  const spot = (i: number, j: number): [number, number] => {
    const [x, z] = [xs[i]!, zs[j]!];
    const [dx, dz] = [Math.max(0, Math.abs(x) - w + r), Math.max(0, Math.abs(z) - d + r)];
    const k = Math.min(1, r / (Math.hypot(dx, dz) || 1));
    return [Math.sign(x) * (Math.abs(x) - dx + dx * k), Math.sign(z) * (Math.abs(z) - dz + dz * k)];
  };
  const [p, normal, uv, part, index]: number[][] = [[], [], [], [], []];
  const add = (x: number, y: number, z: number, nx: number, ny: number, nz: number, u: number, v: number, side: number) => { p!.push(x, y, z); normal!.push(nx, ny, nz); uv!.push(u, v); part!.push(side); return part!.length - 1; };
  for (const side of [0, 1]) {
    const s = side ? -1 : 1;
    const first = part!.length;
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const [x, z] = spot(i, j); add(x, (s * THICK) / 2, z, 0, s, 0, 0.5 + s * x, 0.5 - z / CARD, side); }
    for (let j = 0; j < n - 1; j++) for (let i = 0; i < n - 1; i++) { const [a, b, c, e] = [first + j * n + i, first + j * n + i + 1, first + (j + 1) * n + i, first + (j + 1) * n + i + 1]; index!.push(...(side ? [a, b, c, b, e, c] : [a, c, b, b, c, e])); }
  }
  const round = [...xs.map((_, i) => spot(i, 0)), ...zs.slice(1).map((_, j) => spot(n - 1, j + 1)), ...xs.slice(1).map((_, i) => spot(n - 2 - i, n - 1)), ...zs.slice(1).map((_, j) => spot(0, n - 2 - j))];
  const start = part!.length;
  for (const [x, z] of round) { const l = Math.hypot(x, z); for (const y of [THICK / 2, -THICK / 2]) add(x, y, z, x / l, 0, z / l, 0.5, 0.5, 2); }
  for (let i = 0; i < round.length - 1; i++) { const a = start + i * 2; index!.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
  const g = new THREE.BufferGeometry();
  for (const [name, list, size] of [['position', p, 3], ['normal', normal, 3], ['uv', uv, 2], ['part', part, 1]] as const) g.setAttribute(name, new THREE.Float32BufferAttribute(list!, size));
  g.setIndex(index!);
  return g;
}

/** Every picture of the game in one texture, plus the back and a blank. It is the whole public list, so it says nothing about which card is where. */
function printed(play: MesaView['play'], width: number, back: string) {
  const list: readonly (readonly [string, string])[] = play === 'loteria' ? CARDS : FACES.map((f) => [f, ''] as const);
  const [cols, rows] = [8, Math.ceil((list.length + 2) / 8)];
  const [w, h] = [width, Math.round(width * CARD)];
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = [cols * w, rows * h];
  const c = canvas.getContext('2d')!;
  c.fillStyle = '#fbf3df'; c.fillRect(0, 0, canvas.width, canvas.height);
  c.textAlign = 'center'; c.textBaseline = 'middle';
  const font = (size: number, weight = 400) => { c.font = `${weight} ${size}px "Avenir Next", "Segoe UI", Roboto, sans-serif`; };
  const cell = (i: number, draw: () => void) => { c.save(); c.translate((i % cols) * w, Math.floor(i / cols) * h); draw(); c.restore(); };
  list.forEach(([face, name], i) => cell(i, () => {
    c.strokeStyle = name ? '#c9392f' : '#d8c79f'; c.lineWidth = w * 0.014; c.beginPath(); c.roundRect(w * 0.045, w * 0.045, w * 0.91, h - w * 0.09, w * 0.05); c.stroke();
    font(w * (name ? 0.56 : 0.66)); c.fillStyle = '#2b2118'; c.fillText(face, w / 2, h * (name ? 0.42 : 0.53));
    if (!name) return;
    let size = w * 0.165; font(size, 700);
    const wide = c.measureText(name).width; if (wide > w * 0.86) { size *= (w * 0.86) / wide; font(size, 700); }
    c.fillText(name, w / 2, h * 0.86);
  }));
  cell(list.length, () => {
    c.fillStyle = back; c.beginPath(); c.roundRect(w * 0.06, w * 0.06, w * 0.88, h - w * 0.12, w * 0.05); c.fill(); c.clip();
    c.strokeStyle = '#ffffff3d'; c.lineWidth = w * 0.022;
    for (let i = -9; i < 20; i++) { c.beginPath(); c.moveTo(i * w * 0.115, 0); c.lineTo(i * w * 0.115 + h, h); c.moveTo(i * w * 0.115, 0); c.lineTo(i * w * 0.115 - h, h); c.stroke(); }
    c.fillStyle = back; c.beginPath(); c.arc(w / 2, h / 2, w * 0.19, 0, 7); c.fill(); c.strokeStyle = '#fbf3df'; c.lineWidth = w * 0.02; c.stroke();
    c.fillStyle = '#fbf3df'; c.beginPath(); for (let i = 0; i < 16; i++) { const [r, a] = [w * (i % 2 ? 0.06 : 0.15), (i * Math.PI) / 8]; c.lineTo(w / 2 + Math.sin(a) * r, h / 2 - Math.cos(a) * r); } c.fill();
  });
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 8;
  return { map, cols, rows, back: list.length, blank: list.length + 1 };
}
/** The cards, in one draw: each one has its picture and how much it bends. */
function deckOf(play: MesaView['play'], width: number, back: string, most: number) {
  const print = printed(play, width, back);
  const material = picture(print.map, 0.58, 0.1);
  const geometry = paper();
  const more = new THREE.InstancedBufferAttribute(new Float32Array(most * 2), 2).setUsage(THREE.DynamicDrawUsage);
  geometry.setAttribute('aCard', more);
  material.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float part; attribute vec2 aCard;')
      .replace('#include <uv_vertex>', `#include <uv_vertex>
        float cell = part < .5 ? aCard.x : part < 1.5 ? ${print.back}. : ${print.blank}.;
        vMapUv = vEmissiveMapUv = (vec2(mod(cell, ${print.cols}.), ${print.rows - 1}. - floor(cell / ${print.cols}.)) + uv) / vec2(${print.cols}., ${print.rows}.);`)
      // The corners are never flat: paper keeps the shape that the hands gave it.
      .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\n float curl = .055 + aCard.y; if (part < 1.5) objectNormal = normalize(objectNormal - objectNormal.y * vec3(position.x * 2. * curl, 0., position.z * .7 * curl));')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n transformed.y += curl * position.x * position.x + .35 * curl * position.z * position.z;');
  };
  const batch = new Batch(geometry, material, most);
  return {
    batch, blank: print.blank,
    put(p: Pose, face: number | null, bend: number, color?: THREE.ColorRepresentation, wide = 1) { const i = batch.put(p, wide, 1, wide, color); if (i >= 0) more.setXY(i, face ?? print.blank, bend); },
    end() { batch.end(); more.needsUpdate = true; },
  };
}

/** A pinto bean, 1 long. */
function bean(): THREE.BufferGeometry {
  const g = new THREE.SphereGeometry(0.5, 22, 14).scale(1, 0.58, 0.66);
  const p = g.getAttribute('position');
  for (let i = 0; i < p.count; i++) p.setZ(i, p.getZ(i) + p.getX(i) ** 2 * 0.5 - 0.06);
  g.computeVertexNormals();
  const color = new THREE.Color();
  return dye(g, (x, y, z) => { const s = Math.sin(x * 23 + Math.sin(z * 19) * 2) * Math.sin(z * 27 + y * 11 + Math.sin(x * 13) * 2); return color.set('#a9713f').lerp(new THREE.Color('#4a2412'), THREE.MathUtils.smoothstep(s, 0.05, 0.4) * 0.85); });
}
/** A crown, lying flat: seen from above it says at once which pieces are kings. */
function crown(): THREE.BufferGeometry {
  const s = new THREE.Shape();
  for (const [i, [x, y]] of ([[-0.42, -0.34], [0.42, -0.34], [0.5, 0.3], [0.22, 0.02], [0, 0.44], [-0.22, 0.02], [-0.5, 0.3]] as const).entries()) if (i) s.lineTo(x, y); else s.moveTo(x, y);
  s.closePath();
  return dye(new THREE.ExtrudeGeometry(s, { depth: 0.12, bevelEnabled: true, bevelSize: 0.03, bevelThickness: 0.03, bevelSegments: 2 }).rotateX(-Math.PI / 2), '#e8b44a');
}
/** Turned on a lathe, with grooves, and measured to fill a box of 1 on each side. */
function checker(): THREE.BufferGeometry {
  const rim: [number, number][] = [[0, -0.5], [0.44, -0.5], [0.485, -0.4], [0.5, -0.2], [0.5, 0.2], [0.485, 0.4], [0.45, 0.49], [0.4, 0.5], [0.375, 0.4], [0.35, 0.38], [0.325, 0.4], [0.3, 0.44], [0.22, 0.44], [0.2, 0.36], [0.18, 0.36], [0.16, 0.42], [0, 0.42]];
  return dye(lathe(rim, 44), (x, y, z) => { const r = Math.hypot(x, z); const groove = (r > 0.33 && r < 0.38 && y > 0.3) || (r > 0.175 && r < 0.21 && y > 0.3); return tone('#ffffff', groove ? 0.42 : 1); });
}

/** Darkens what is right under each piece. The same as `contact`, for many. */
function shades(most: number): Batch {
  const one = contact(1, 1, 1);
  const m = one.material as THREE.ShaderMaterial;
  // How dark it is travels in the height, which a flat thing does not need.
  m.vertexShader = m.vertexShader.replace('varying vec2 vAt;', 'varying vec2 vAt; varying float vK;').replace('vAt =', 'vK = instanceMatrix[1][1]; vAt =').replace('modelViewMatrix * vec4', 'modelViewMatrix * instanceMatrix * vec4');
  m.fragmentShader = m.fragmentShader.replace('varying vec2 vAt;', 'varying vec2 vAt; varying float vK;').replace('uK *', 'uK * vK *');
  m.polygonOffset = true; m.polygonOffsetFactor = -2;
  const b = new Batch(one.geometry, m, most, false);
  b.mesh.renderOrder = 2;
  return b;
}

/** What hits what. `space.ts` makes the sound. */
export type Hit = (what: 'wood' | 'ceramic' | 'metal' | 'paper', x: number, y: number, z: number, strength: number) => void;
export interface Table { /** Each view of the server. */ show(v: MesaView): void; /** Something of the page changed: the selection, or its size. */ look(): void; dispose(): void }

/**
 * The table under the buttons of the page. The buttons are the ones of the flat board: they are only made transparent and placed over what is drawn, so
 * touching, the keyboard and what is read aloud do not change. What the person has selected is read from them.
 */
export function mesaTable(host: HTMLElement, first: MesaView, on: { ready(): void; lost(): void; hit: Hit; frame?(stage: Stage, dt: number): void }): Table {
  const { play } = first;
  const page = host.parentElement!;
  const stage = createStage(host, settingOf(play));
  stage.lost(on.lost);
  const { scene, camera, quality, bake } = stage;
  const boardOf = () => page.querySelector<HTMLElement>('.tabla, .memo, .damas');
  const buttons = () => [...boardOf()?.querySelectorAll<HTMLElement>(':scope > button') ?? []];
  const wood = bake.surface('wood');
  const worn = { map: wood.map, normalMap: wood.normal, roughnessMap: wood.orm, aoMap: wood.orm, vertexColors: true };
  const table = new THREE.MeshStandardMaterial({ ...worn, roughness: 1.05, normalScale: new THREE.Vector2(1.3, 1.3) });
  // Boards of the table, each from another part of the tree, with a gap between them.
  const planks = Array.from({ length: 13 }, (_, i) => grain(dye(box(70, 0.5, 3.36, 0, -0.25, (i - 6) * 3.4 + 0.7, 0.05), tone('#c08a5e', 0.78 + 0.16 * jitter(i * 3 + 2))), i, 8));
  const floor = new THREE.Mesh(join(planks), table);
  floor.receiveShadow = true;
  scene.add(floor);

  const varnish = new THREE.MeshPhysicalMaterial({ ...worn, roughness: 0.72, clearcoat: quality.tier === 'low' ? 0 : 0.55, clearcoatRoughness: 0.16 });
  const metal = play === 'damas' ? bake.surface('metal') : null;
  // Its `metalness` is a number: the maps do not carry it.
  const brass = metal ? new THREE.MeshStandardMaterial({ map: metal.map, normalMap: metal.normal, roughnessMap: metal.orm, vertexColors: true, metalness: 1, roughness: 0.95 }) : plain(0.3, 1);
  const glaze = varnished(0.22, quality.tier === 'low' ? 0.4 : 1);
  const dark = shades(140);
  scene.add(dark.mesh);

  // The board: rebuilt only when the page changes between narrow and wide.
  let plan: Plan = planOf(first, false);
  let narrow: boolean | null = null;
  const board = new THREE.Group();
  scene.add(board);
  const build = () => {
    for (const m of board.children) (m as THREE.Mesh).geometry.dispose();
    board.clear();
    const [hx, hz] = plan.half;
    const add = (g: THREE.BufferGeometry, m: THREE.Material) => { const mesh = new THREE.Mesh(g, m); mesh.castShadow = mesh.receiveShadow = true; board.add(mesh); };
    if (play === 'damas') {
      const edge = hx - 4;
      const parts = [grain(dye(box(8.02, 0.2, 8.02, 0, 0.1, 0), '#3a2415'), 3)];
      for (let i = 0; i < 64; i++) {
        const [r, c] = [i >> 3, i & 7];
        const black = (r + c) % 2 === 1;
        parts.push(grain(dye(box(0.994, 0.1, 0.994, c - 3.5, plan.top - 0.05, r - 3.5, 0.012), tone(black ? '#8a4f2e' : '#ffe2b0', (black ? 0.62 : 1.5) * (1 + 0.1 * jitter(i)))), i + 20, 5, black ? 'x' : 'z'));
      }
      for (const s of [-1, 1]) parts.push(grain(dye(box(hx * 2, 0.36, edge, 0, 0.18, s * (4 + edge / 2), 0.05), '#6b3d22'), 90 + s, 5), grain(dye(box(edge, 0.36, 8, s * (4 + edge / 2), 0.18, 0, 0.05), '#6b3d22'), 95 + s, 5, 'z'));
      add(join(parts), varnish);
      // A thread of brass around the squares.
      const t = 0.045;
      add(join([-1, 1].flatMap((s) => [grain(dye(box(8 + t * 2, 0.03, t, 0, 0.355, s * (4 + t / 2), 0.01), '#e0a944'), s, 3), grain(dye(box(t, 0.03, 8, s * (4 + t / 2), 0.355, 0, 0.01), '#e0a944'), s + 5, 3, 'z')])), brass);
    } else if (play === 'loteria') add(dye(box(hx * 2, plan.top, hz * 2, 0, plan.top / 2, 0, 0.04), RED), glaze);
  };

  let v = first;
  let frame: Frame | null = null;
  let dirty = true;
  const raised = new Raised();
  const shake: number[] = [];

  // Cards, for the lotería and the memorama
  const paint = paintOf(first.me);
  const back = paint ? `#${paint.main.toString(16).padStart(6, '0')}` : play === 'loteria' ? '#9c2b23' : '#2f5fb8';
  const cards = play === 'damas' ? null : deckOf(play, { low: 192, medium: 256, high: 320 }[quality.tier], back, 60);
  if (cards) { scene.add(cards.batch.mesh); stage.owned.push({ dispose: () => cards.batch.mesh.geometry.dispose() }); }
  const lay = plan.cells.map(() => new Mover(pose()));
  const faces: (number | null)[] = lay.map(() => null);
  /** Height of a card that rests on the board. */
  const rest = (i: number, roll = 0): Pose => pose(plan.cells[i]!.x, plan.top + THICK / 2 + (roll ? 0.02 : 0.004), plan.cells[i]!.z, jitter(i + 1) * (play === 'loteria' ? 0.012 : 0.03), roll);
  // Beans
  const beans = play === 'loteria' ? new Batch(bean(), varnished(0.42, 0.45), 16) : null;
  const marks: (Mover | null)[] = [];
  // The cards that were called
  const pile: { card: number; m: Mover }[] = [];
  let called = 0;
  let spot = { x: 0, z: 0, size: 0 };
  if (beans) scene.add(beans.mesh);

  // Checkers
  const men = play === 'damas' ? new Batch(checker(), glaze, 96) : null;
  const crowns = play === 'damas' ? new Batch(grain(crown(), 1, 1), brass, 24) : null;
  const light = new THREE.MeshBasicMaterial({ color: new THREE.Color('#ffc23d').multiplyScalar(1.5), transparent: true, opacity: 0.95, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4 });
  const glow = new THREE.MeshBasicMaterial({ color: '#ffb52e', transparent: true, opacity: 0.38, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3 });
  const rings = play === 'damas' ? new Batch(new THREE.RingGeometry(0.43, 0.485, 48).rotateX(-Math.PI / 2), light, 24, false) : null;
  const dots = play === 'damas' ? new Batch(new THREE.CircleGeometry(0.5, 40).rotateX(-Math.PI / 2), light, 16, false) : null;
  const tiles = play === 'damas' ? new Batch(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), glow, 4, false) : null;
  for (const b of [men, crowns, rings, dots, tiles]) if (b) scene.add(b.mesh);
  if (rings) rings.mesh.renderOrder = dots!.mesh.renderOrder = 4;
  if (tiles) tiles.mesh.renderOrder = 3;
  const [WIDE, TALL] = [0.8, 0.19];
  const COLORS = ['#f6ead0', '#b01e16'];
  let line: Man[] = [];
  const placed = new Map<number, { m: Mover; crown: Mover }>();
  const bodies = new Bodies(56, { floor: 0, gravity: 26 });
  const loose: { i: number; who: number; size: number; rest: number }[] = [];
  let solid = -1;
  bodies.onHit = (i, speed) => { const b = i * 3; if (speed > 0.8) on.hit('ceramic', bodies.at[b]!, bodies.at[b + 1]!, bodies.at[b + 2]!, Math.min(0.7, speed / 14)); };
  const square = (i: number): Pose => { const c = plan.cells[seen(v.me, i)]!; return pose(c.x, plan.top + TALL / 2, c.z, 0); };
  /** A captured piece leaves the board, pushed by the one that jumped over it. */
  const knock = (man: Man, by: Pose) => {
    const p = placed.get(man.id)?.m.now;
    placed.delete(man.id);
    if (!p || CALM) return;
    const side = p.x === 0 ? 1 : Math.sign(p.x);
    const [dx, dz] = [p.x - by.x, p.z - by.z];
    const l = Math.hypot(dx, dz) || 1;
    // Enough to pass over the others and the frame.
    const reach = plan.half[0] + 1.2 + Math.random() * 1.1 - Math.abs(p.x);
    for (let n = 0; n < (man.king ? 2 : 1); n++) {
      const rise = 8.6 + Math.random() * 1.2 + n;
      const i = bodies.add({ at: [p.x, p.y + 0.08 + n * TALL * 1.1, p.z], half: [WIDE / 2, TALL / 2, WIDE / 2], go: [(side * reach) / ((2 * rise) / 26), rise, (dz / l) * 1.6], spin: [Math.random() * 6 - 3, Math.random() * 4, -side * (5 + Math.random() * 5)], bounce: 0.28, friction: 0.55 });
      if (i >= 0) loose.push({ i, who: man.who, size: 1, rest: 0 });
    }
    on.hit('ceramic', p.x, p.y, p.z, 0.75);
  };

  const showDamas = (d: DamasView, fresh: boolean) => {
    const step = follow(line, d);
    if (!fresh && step.moved) {
      const { id, taken, crowned } = step.moved;
      const mine = placed.get(id)!;
      const to = square(d.last!.to);
      const far = Math.hypot(to.x - mine.m.now.x, to.z - mine.m.now.z);
      if (taken) mine.m.go(to, hop, 0.46 + far * 0.025, [[0.34, () => knock(taken, mine.m.now)], [0.72, () => on.hit('wood', to.x, to.y, to.z, 0.95)], [0.86, () => on.hit('ceramic', to.x, to.y, to.z, 0.2)]]);
      else { on.hit('wood', mine.m.now.x, to.y, mine.m.now.z, 0.22); mine.m.go(to, slide, 0.26 + far * 0.05, [[0.8, () => on.hit('wood', to.x, to.y, to.z, 0.5)]]); }
      if (crowned) { mine.crown.put({ ...pose(0, 2.6), size: 1 }); mine.crown.go(pose(), drop, 0.7, [[0.42, () => on.hit('metal', to.x, to.y, to.z, 0.8)], [0.74, () => on.hit('metal', to.x, to.y, to.z, 0.25)]], 0.3); }
    }
    for (const m of step.gone) placed.delete(m.id);
    line = step.men;
    for (const m of line) {
      const old = placed.get(m.id);
      if (!old) placed.set(m.id, { m: new Mover(square(m.at)), crown: new Mover(pose()) });
      else if (step.moved?.id !== m.id || fresh) { const s = square(m.at); if (old.m.rest.x !== s.x || old.m.rest.z !== s.z || fresh) old.m.put(s); }
    }
  };
  const showMemorama = (d: MemoramaView, fresh: boolean, before: MemoramaView | null) => {
    lay.forEach((m, i) => {
      const face = shownFace(d, i);
      const old = before ? shownFace(before, i) : null;
      const { x, z } = plan.cells[i]!;
      if (face !== null) faces[i] = face;
      if (fresh) { if (face === null) faces[i] = null; m.put(rest(i, face === null ? HALF_TURN : 0)); return; }
      if ((face === null) !== (old === null)) {
        // Once it is face down again, its picture is no longer in the scene.
        m.go(rest(i, face === null ? HALF_TURN : 0), flip, 0.44, [[0.12, () => on.hit('paper', x, 0, z, 0.25)], [0.82, () => on.hit('paper', x, 0, z, 0.7)], [1, () => { if (shownFace(v as MemoramaView, i) === null) faces[i] = null; }]], face === null ? 0.05 * (d.cards.length ? i % 3 : 0) : 0);
      } else if (d.taken[i] !== null && before?.taken[i] === null) m.go(rest(i), hop, 0.4, [[0.72, () => on.hit('paper', x, 0, z, 0.6)]]);
    });
  };
  const showLoteria = (d: LoteriaView, fresh: boolean, before: LoteriaView | null) => {
    const shown = tablaOf(d);
    const swapped = before !== null && tablaOf(before).table[0] !== shown.table[0];
    shown.table.forEach((card, i) => { faces[i] = card; });
    if (fresh || swapped) lay.forEach((m, i) => m.put(rest(i)));
    if (d.winner && !before?.winner && !fresh) for (const [n, i] of shown.line.entries()) lay[i]?.go(rest(i), hop, 0.5, [[0.72, () => on.hit('paper', plan.cells[i]!.x, 0, plan.cells[i]!.z, 0.6)]], n * 0.07);
    shown.marks.forEach((marked, i) => {
      if (!marked) { marks[i] = null; return; }
      if (marks[i]) return;
      const { x, z } = plan.cells[i]!;
      const seed = i * 7 + shown.table[i]!;
      const end = pose(x + jitter(seed) * 0.07, 0, z - 0.06 + jitter(seed + 1) * 0.07, jitter(seed + 2) * 1.3, 0, 0.5);
      const m = new Mover(end);
      marks[i] = m;
      if (fresh || swapped) return;
      m.now.x += jitter(seed + 3) * 0.3; m.now.z += 0.25; m.now.yaw += 2.4 * Math.sign(jitter(seed + 4));
      m.go(end, (k) => drop(k, 4.4), 0.62, TOUCHES.map(([at, strength]) => [at, () => on.hit('wood', x, 0, z, 0.45 * strength)]));
    });
    // The card that is called leaves the deck, turns over and lands on the others.
    for (const card of d.called.slice(Math.max(called, d.called.length - 5))) {
      const m = new Mover(pose());
      pile.push({ card, m });
      if (pile.length > 5) pile.shift();
      pile.forEach((p, n) => { p.m.rest = heap(p.card, n); if (!p.m.moving) p.m.put(); });
      if (fresh || !spot.size) { m.put(heap(card, pile.length - 1)); continue; }
      m.put(pose(spot.x - spot.size * 1.3, 0.24 * spot.size, spot.z, 0, HALF_TURN, spot.size));
      m.go(heap(card, pile.length - 1), flip, 0.55, [[0.1, () => on.hit('paper', spot.x - spot.size, 0, spot.z, 0.3)], [0.82, () => on.hit('paper', spot.x, 0, spot.z, 0.85)]]);
    }
    called = d.called.length;
  };
  const heap = (card: number, n: number): Pose => pose(spot.x + jitter(card) * 0.03 * spot.size, (0.02 + n * (THICK + 0.012)) * spot.size, spot.z + jitter(card + 9) * 0.03 * spot.size, jitter(card + 5) * 0.05, 0, spot.size);

  /** Reads the page: where the board goes and what is selected. */
  const layout = () => {
    const slot = boardOf();
    const [w, h] = [host.clientWidth, host.clientHeight];
    if (!slot || !w || !h) return;
    const thin = w <= 600;
    if (thin !== narrow) {
      narrow = thin; plan = planOf(v, thin); build();
      if (solid >= 0) { bodies.remove(solid); solid = -1; }
      if (play === 'damas') solid = bodies.add({ at: [0, 0.18, 0], half: [plan.half[0], 0.18, plan.half[1]], mass: 0 });
      frame = null;
    }
    slot.style.aspectRatio = String(ratioOf(plan));
    const zero = host.getBoundingClientRect();
    const rect = (e: Element) => { const r = e.getBoundingClientRect(); return { x: r.x - zero.x, y: r.y - zero.y, w: r.width, h: r.height }; };
    const next = fit(plan, rect(slot));
    const card = page.querySelector('.card.big');
    const seat = card && rect(card);
    const changed = !frame || Object.keys(next).some((k) => Math.abs(next[k as keyof Frame] - frame![k as keyof Frame]) > 0.01) || camera.aspect !== w / h;
    frame = next;
    camera.fov = (Math.atan(h / 2 / next.f) * 360) / Math.PI;
    camera.aspect = w / h;
    camera.near = next.far * 0.4; camera.far = next.far * 5;
    camera.position.set(0, next.far * Math.sin(next.pitch), next.far * Math.cos(next.pitch));
    camera.lookAt(0, 0, 0);
    // The middle of the board goes where the page has its place.
    camera.setViewOffset(w, h, w / 2 - next.cx, h / 2 - next.cy, w, h);
    if (play === 'loteria' && seat) {
      const [a, b] = [onTable(next, seat.x, seat.y + seat.h / 2), onTable(next, seat.x + seat.w, seat.y + seat.h / 2)];
      spot = { x: (a[0] + b[0]) / 2, z: a[1], size: (b[0] - a[0]) * 0.96 };
      pile.forEach((p, n) => p.m.put(heap(p.card, n)));
    }
    const { at: focus, keep } = sharpness(plan, spot.size ? [[spot.x, 0, spot.z - spot.size], [spot.x, 0, spot.z + spot.size]] : []);
    stage.post.focus(focus, keep, 0.005);
    if (changed) { place(rect(slot)); if (v.play === 'damas') for (const m of line) placed.get(m.id)?.m.put(square(m.at)); else lay.forEach((m, i) => m.put(rest(i, m.rest.roll))); }
    dirty = true;
  };
  /** Puts each button over what it touches. */
  const place = (slot: { x: number; y: number }) => {
    buttons().forEach((b, i) => { if (!frame || !plan.cells[i]) return; const r = touchArea(plan, frame, i); Object.assign(b.style, { left: `${(r.x - slot.x).toFixed(2)}px`, top: `${(r.y - slot.y).toFixed(2)}px`, width: `${r.w.toFixed(2)}px`, height: `${r.h.toFixed(2)}px` }); });
  };
  const mirror = () => { buttons().forEach((b, i) => { if (b.dataset.missed && !shake[i]) shake[i] = 0.36; }); dirty = true; };

  const watch = new ResizeObserver(layout);
  watch.observe(host);
  const spy = new MutationObserver((list) => {
    // New buttons have to be placed too.
    if (list.some((m) => m.type === 'childList')) { const slot = boardOf(); if (slot) { watch.observe(slot); frame = null; layout(); } }
    mirror();
  });
  spy.observe(page, { subtree: true, childList: true, attributes: true, attributeFilter: ['data-from', 'data-goal', 'data-can', 'data-missed', 'data-solid'] });
  const over = (e: Event) => {
    const i = buttons().findIndex((b) => b.contains(e.target as Node));
    if (i < 0) return;
    const b = buttons()[i] as HTMLButtonElement;
    const much = b.disabled ? 0 : { pointerover: TOUCH ? 0 : 0.07, focusin: b.matches(':focus-visible') ? 0.07 : 0, pointerdown: 0.16, pointerup: 0.07 }[e.type] ?? 0;
    raised.set(i, much); dirty = true;
  };
  const KINDS = ['pointerover', 'pointerout', 'pointerdown', 'pointerup', 'pointercancel', 'focusin', 'focusout'] as const;
  for (const k of KINDS) page.addEventListener(k, over);

  /** Writes where everything is now. */
  const draw = () => {
    dark.begin();
    const shade = (x: number, y: number, z: number, wide: number, long: number, high: number, power = 0.55) => dark.put(pose(x, y, z), wide * (1 + high * 0.5), power / (1 + high * 2.2), long * (1 + high * 0.5));
    if (cards) {
      cards.batch.begin();
      lay.forEach((m, i) => {
        const p = { ...m.now };
        const lift = raised.now[i] ?? 0;
        if (shake[i]) p.x += Math.sin(shake[i]! * 52) * 0.05;
        p.y += lift;
        const won = v.play === 'loteria' && tablaOf(v).line.includes(i);
        const taken = v.play === 'memorama' ? v.taken[i] : null;
        const color = won ? '#ffcf4d' : shake[i] ? '#ff9d92' : v.play === 'loteria' && marks[i] ? '#c9c2b4' : taken === null || taken === undefined ? '#ffffff' : taken === v.me ? '#8fe0b0' : '#a9aeb6';
        cards.put(p, faces[i] ?? null, m.bend + lift * 0.4, color);
        shade(p.x, plan.top + 0.004, p.z, 1.16, CARD * 1.14, Math.max(0, p.y - plan.top - 0.03), 0.6);
      });
      if (v.play === 'loteria' && spot.size) {
        // What is left of the deck, face down.
        const left = Math.ceil(((CARDS.length - called) / CARDS.length) * 8);
        const x = spot.x - spot.size * 1.3;
        for (let n = 0; n < left; n++) cards.put(pose(x + jitter(n) * 0.015, (0.025 + n * 0.034) * spot.size, spot.z + jitter(n + 20) * 0.015, jitter(n + 40) * 0.02, HALF_TURN, spot.size), null, 0);
        if (left) shade(x, 0.004, spot.z, spot.size * 1.25, spot.size * CARD * 1.22, 0, 0.7);
        for (const { card, m } of pile) cards.put(m.now, card, m.bend);
        const top = pile.at(-1);
        if (top) shade(spot.x, 0.004, spot.z, spot.size * 1.22, spot.size * CARD * 1.2, 0, 0.65);
      }
      cards.end();
    }
    if (beans) {
      beans.begin();
      marks.forEach((m, i) => {
        if (!m) return;
        const under = lay[i]!.now.y + (raised.now[i] ?? 0) + THICK / 2;
        beans.put({ ...m.now, y: m.now.y + under + 0.14 }, 1, 1, 1, tone('#ffffff', 1 + 0.18 * jitter(i + 60)), m.moving ? (1 - m.now.yaw / (m.rest.yaw || 1)) * 0.9 : 0);
        shade(m.now.x, under + 0.02, m.now.z, 0.62, 0.46, m.now.y, 0.75);
      });
      beans.end();
    }
    if (men && crowns && rings && dots && tiles && v.play === 'damas') {
      for (const b of [men, crowns, rings, dots, tiles]) b.begin();
      for (const { id, who, king, at: s } of line) {
        const { m, crown: c } = placed.get(id)!;
        const lift = raised.now[seen(v.me, s)] ?? 0;
        const p = { ...m.now, y: m.now.y + lift, yaw: jitter(id) * 3 };
        men.put(p, WIDE, TALL, WIDE, COLORS[who]);
        shade(p.x, plan.top + 0.004, p.z, 1.02, 1.02, Math.max(0, p.y - plan.top - TALL / 2), 0.7);
        if (!king) continue;
        men.put({ ...p, y: p.y + TALL }, WIDE * 0.98, TALL, WIDE * 0.98, COLORS[who]);
        crowns.put(pose(p.x, p.y + TALL * 1.45 + c.now.y, p.z + 0.02), 0.44, 0.5, 0.44);
      }
      for (const l of loose) { men.loose(bodies, l.i, l.size, COLORS[l.who]!); const b = l.i * 3; const y = bodies.at[b + 1]!; if (Math.abs(bodies.at[b]!) > plan.half[0]) shade(bodies.at[b]!, 0.004, bodies.at[b + 2]!, 1.1 * l.size, 1.1 * l.size, Math.max(0, y - TALL), 0.6); }
      const y = plan.top + 0.006;
      buttons().forEach((b, i) => {
        const c = plan.cells[i]!;
        if ('goal' in b.dataset) { dots.put(pose(c.x, y, c.z), 0.36, 1, 0.36); rings.put(pose(c.x, y, c.z), 0.74, 1, 0.74); }
        if ('from' in b.dataset) tiles.put(pose(c.x, y, c.z), 1, 1, 1);
        if (b.querySelector('[data-can]')) rings.put(pose(c.x, y, c.z), 1, 1, 1);
      });
      if (v.last) for (const s of [v.last.from, v.last.to]) { const c = plan.cells[seen(v.me, s)]!; tiles.put(pose(c.x, y - 0.002, c.z), 1, 1, 1); }
      for (const b of [men, crowns, rings, dots, tiles]) b.end();
    }
    dark.end();
  };
  const step = (dt: number): boolean => {
    let moving = raised.step(dt);
    for (const m of lay) if (m.step(dt)) moving = true;
    for (const m of marks) if (m?.step(dt)) moving = true;
    for (const { m } of pile) if (m.step(dt)) moving = true;
    for (const { m, crown: c } of placed.values()) { if (m.step(dt)) moving = true; if (c.step(dt)) moving = true; }
    shake.forEach((s, i) => { if (s > 0) { shake[i] = Math.max(0, s - dt); moving = true; } });
    if (loose.length) {
      if (bodies.step(dt)) moving = true;
      // One that stayed over the squares is put away; the others stay where they fell.
      for (let n = loose.length - 1; n >= 0; n--) {
        const l = loose[n]!;
        const inside = Math.abs(bodies.at[l.i * 3]!) < plan.half[0] + 0.2 && Math.abs(bodies.at[l.i * 3 + 2]!) < plan.half[1] + 0.2;
        if (!inside || !bodies.asleep(l.i)) continue;
        moving = true; l.size -= dt * 4;
        if (l.size <= 0) { bodies.remove(l.i); loose.splice(n, 1); }
      }
    }
    return moving;
  };

  /** What is drawn of a view: the clock is not. */
  const seenOf = (d: MesaView) => JSON.stringify({ ...d, leftMs: 0, lockedMs: 0, counts: 0, turn: 0 });
  let last = '';
  const show = (next: MesaView, fresh = false) => {
    const now = seenOf(next);
    if (now === last) { v = next; return; }
    last = now;
    const before = fresh ? null : v;
    v = next;
    if (v.play === 'damas') showDamas(v, fresh); else if (v.play === 'memorama') showMemorama(v, fresh, before as MemoramaView | null); else showLoteria(v, fresh, before as LoteriaView | null);
    dirty = true;
  };
  layout();
  show(first, true);
  draw();
  stage.loop((dt) => {
    const moving = step(dt);
    on.frame?.(stage, dt);
    if (!moving && !dirty) return false;
    dirty = false;
    draw();
    return true;
  }, () => { const slot = boardOf(); if (slot) watch.observe(slot); on.ready(); });
  return {
    show: (next) => { if (next !== v) show(next); },
    look: () => { frame = null; layout(); mirror(); },
    dispose() {
      watch.disconnect(); spy.disconnect();
      for (const k of KINDS) page.removeEventListener(k, over);
      // The page goes back to how it was.
      const slot = boardOf();
      if (slot) slot.style.aspectRatio = '';
      for (const b of buttons()) Object.assign(b.style, { left: '', top: '', width: '', height: '' });
      stage.dispose();
    },
  };
}
