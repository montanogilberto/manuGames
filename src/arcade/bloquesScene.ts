import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { colorOf, PIECES, SIDE, type Grid } from '../../shared/arcade/bloques.ts';
import { randomOf } from '../../shared/arcade/land.ts';
import { Bodies, LOOSE, shatter } from './gfx/bodies.ts';
import type { Surface } from './gfx/bake.ts';
import { createSpace } from './gfx/space.ts';
import { CALM, createStage, type Setting } from './scene.ts';

/** The board of bloquesGMO as real blocks on a table. Only for the eyes: it is told what happened and never decides anything. One unit is one square of the board, and +Z comes toward the player. */

export type Kind = 'wood' | 'metal' | 'stone' | 'glass';
/** How each material behaves. `speed` is how fast its pieces fly when it breaks; `grain`, how easily it breaks across each axis. */
const NATURE: Record<Kind, { mass: number; bounce: number; friction: number; parts: number; speed: number; grain: [number, number, number]; /** How slowly it follows the hand and swings. */ lag: number }> = {
  wood: { mass: 1, bounce: 0.3, friction: 0.6, parts: 9, speed: 3.6, grain: [0.4, 1, 1], lag: 1 },
  metal: { mass: 4, bounce: 0.13, friction: 0.35, parts: 5, speed: 2.2, grain: [1, 1, 1], lag: 1.9 },
  stone: { mass: 3, bounce: 0.06, friction: 0.8, parts: 8, speed: 2.6, grain: [1, 1.2, 1], lag: 1.6 },
  glass: { mass: 2, bounce: 0.2, friction: 0.25, parts: 12, speed: 4.2, grain: [1, 0.6, 1], lag: 1.25 },
};
/** By the color of the rules, 1 to 7: the same hues as the flat board, so that the small boards of the others read the same. The tint multiplies the surface. */
const LOOK: readonly { kind: Kind; tint: THREE.Color; dust: string }[] = [
  { kind: 'wood', tint: [0, 0, 0], dust: '#000' },
  { kind: 'wood', tint: [1.75, 0.3, 0.27], dust: '#b4574a' }, { kind: 'wood', tint: [1.85, 1.2, 0.55], dust: '#d6a56c' }, { kind: 'metal', tint: [1.15, 0.74, 0.17], dust: '#ffd27a' }, { kind: 'stone', tint: [0.22, 1.5, 0.62], dust: '#9dc4ae' },
  { kind: 'glass', tint: [0.06, 0.62, 0.8], dust: '#a8f0ff' }, { kind: 'metal', tint: [0.12, 0.3, 1.05], dust: '#a9c6ff' }, { kind: 'glass', tint: [0.42, 0.13, 0.78], dust: '#dcb4ff' },
].map(({ kind, tint, dust }) => ({ kind: kind as Kind, tint: new THREE.Color(...(tint as [number, number, number])), dust }));
export const kindOf = (piece: number): Kind => LOOK[colorOf(piece)]!.kind;

/** Height of a block, and half of it. The board is lined up with the page at that half. */
const TALL = 0.58;
const MID = TALL / 2;
const TABLE = -0.36;
/** From the camera to the blocks, and how much nearer to the player it is: that is what shows their fronts. */
const FAR = 19;
const SHIFT = 6.4;
const FALL = 30;
const HOLD = 1.05;

const SETTING: Setting = {
  surfaces: ['wood', 'metal', 'rock'],
  weather: { height: 52, turn: -122, haze: 0.8, power: 0.2, clouds: 0, fog: 0, thin: 0.02, ground: 0x59504a },
  grade: { exposure: 1.02, saturation: 1.1, contrast: 1.04, dark: [0.97, 1, 1.05], light: [1.03, 1, 0.97], bloom: 0.07, glow: 2.4, rays: 0, heat: 0 },
  ambient: 1, volume: () => null, near: 6, far: 40, field: [8, 8], sharp: 1.5,
};

/** A dark room with big lamps: metal and glass are only as good as what they reflect. */
function studio(renderer: THREE.WebGLRenderer): THREE.WebGLRenderTarget {
  const room = new THREE.Scene();
  const lamp = (color: number, power: number, w: number, h: number, x: number, y: number, z: number) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
    m.material.color.set(color).multiplyScalar(power); m.position.set(x, y, z); m.lookAt(0, 0, 0); room.add(m);
  };
  const walls = new THREE.Mesh(new THREE.BoxGeometry(24, 14, 24), new THREE.MeshBasicMaterial({ side: THREE.BackSide }));
  walls.material.color.set(0x6d6a72).multiplyScalar(0.62); room.add(walls);
  lamp(0xfff0dc, 9, 7, 4, -6, 6, -3); lamp(0xdfeaff, 5, 2, 9, 8, 4.5, 1); lamp(0xffffff, 3.2, 9, 1.4, 1, 6.4, 5); lamp(0xffd9b0, 2.4, 6, 3, 0, 2.5, 10);
  const pmrem = new THREE.PMREMGenerator(renderer);
  const target = pmrem.fromScene(room, 0.02);
  pmrem.dispose();
  room.traverse((o) => { const { geometry, material } = o as THREE.Mesh<THREE.BufferGeometry, THREE.Material>; geometry?.dispose(); material?.dispose(); });
  return target;
}

/** Each instance takes its own part of the picture, so that no two blocks are the same and the grain goes on through a whole piece. */
const ownCut = (s: { vertexShader: string }) => {
  s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec2 aCut;')
    .replace('#include <uv_vertex>', '#include <uv_vertex>\nvMapUv += aCut; vNormalMapUv += aCut; vRoughnessMapUv += aCut; vAoMapUv += aCut;');
};
const uvScale = (g: THREE.BufferGeometry, u: number, v = u) => { const uv = g.getAttribute('uv'); for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * u, uv.getY(i) * v); return g; };
/** A box with its corners out of place, for the pieces of what breaks. */
function shard(): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(1, 1, 1).toNonIndexed();
  const p = g.getAttribute('position');
  const rand = randomOf(4);
  const moves = Array.from({ length: 8 }, () => [rand(), rand(), rand()].map((v) => 1 - v * 0.42));
  for (let i = 0; i < p.count; i++) { const k = moves[(p.getX(i) > 0 ? 1 : 0) + (p.getY(i) > 0 ? 2 : 0) + (p.getZ(i) > 0 ? 4 : 0)]!; p.setXYZ(i, p.getX(i) * k[0]!, p.getY(i) * k[1]!, p.getZ(i) * k[2]!); }
  g.computeVertexNormals();
  return uvScale(g, 0.2);
}
/** Many copies of one shape in one draw. */
function many(geometry: THREE.BufferGeometry, material: THREE.Material, count: number, cast: boolean) {
  const cut = new THREE.InstancedBufferAttribute(new Float32Array(count * 2), 2).setUsage(THREE.DynamicDrawUsage);
  geometry.setAttribute('aCut', cut);
  const mesh = new THREE.InstancedMesh(geometry, material, count);
  mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(count * 3).fill(1), 3).setUsage(THREE.DynamicDrawUsage);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.castShadow = cast; mesh.receiveShadow = true; mesh.frustumCulled = false; mesh.count = 0;
  return {
    mesh, cut,
    add(color: THREE.Color, dim: number, u: number, v: number): number {
      const i = mesh.count;
      if (i >= count) return -1;
      mesh.count++;
      mesh.instanceColor!.setXYZ(i, color.r * dim, color.g * dim, color.b * dim); cut.setXY(i, u, v);
      return i;
    },
    done() { mesh.instanceMatrix.needsUpdate = mesh.instanceColor!.needsUpdate = cut.needsUpdate = true; },
  };
}
/** Marks over the board, all in one draw: the dark right under each block, the light that goes through the glass, and where a piece would fall. */
function marks(count: number) {
  const plane = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  const g = new THREE.InstancedBufferGeometry();
  g.index = plane.index; g.setAttribute('position', plane.getAttribute('position')); g.setAttribute('uv', plane.getAttribute('uv'));
  const place = new THREE.InstancedBufferAttribute(new Float32Array(count * 4), 4).setUsage(THREE.DynamicDrawUsage);
  const tint = new THREE.InstancedBufferAttribute(new Float32Array(count * 4), 4).setUsage(THREE.DynamicDrawUsage);
  g.setAttribute('aPlace', place); g.setAttribute('aTint', tint);
  const mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
    transparent: true, depthWrite: false,
    vertexShader: 'attribute vec4 aPlace, aTint; varying vec2 vAt; varying vec4 vTint; void main() { vAt = uv * 2. - 1.; vTint = aTint; gl_Position = projectionMatrix * viewMatrix * vec4(position * aPlace.w + aPlace.xyz, 1.); }',
    // A negative strength is a square with a bright edge; a positive one, a soft stain.
    fragmentShader: 'varying vec2 vAt; varying vec4 vTint; void main() { vec2 q = abs(vAt); float box = length(max(q - .72, 0.)) / .28; float a = vTint.a < 0. ? -vTint.a * smoothstep(1., .9, box) * (.42 + .58 * smoothstep(.72, .86, max(q.x, q.y))) : vTint.a * smoothstep(1., .35, length(max(q - .45, 0.)) / .55); gl_FragColor = vec4(vTint.rgb, a); }',
  }));
  mesh.frustumCulled = false; mesh.renderOrder = 1;
  let n = 0;
  return {
    mesh, clear() { n = 0; },
    add(x: number, y: number, z: number, size: number, r: number, gr: number, b: number, a: number) { if (n < count && a) { place.setXYZW(n, x, y, z, size); tint.setXYZW(n, r, gr, b, a); n++; } },
    done() { g.instanceCount = n; mesh.visible = n > 0; place.needsUpdate = tint.needsUpdate = true; },
  };
}

/** A piece of the hand. */
interface Loose { piece: number | null; mode: 'rest' | 'held' | 'back'; x: number; y: number; z: number; vx: number; vy: number; vz: number; size: number; /** Tilt around X and Z, and its speed. */ tx: number; tz: number; wx: number; wz: number; wait: number; stuck: boolean; seed: number }
/** A piece on its way down to its squares. */
interface Drop { on: boolean; cells: number[]; kind: Kind; y: number; v: number; ox: number; oz: number; tx: number; tz: number; cx: number; cz: number; landed: boolean; lines: number }

const each = SIDE * SIDE;
const xOf = (i: number) => (i % SIDE) - SIDE / 2 + 0.5;
const zOf = (i: number) => Math.floor(i / SIDE) - SIDE / 2 + 0.5;
const sizes = PIECES.map((p) => [Math.max(...p.map(([x]) => x)) + 1, Math.max(...p.map(([, y]) => y)) + 1] as const);

export interface Places { /** Where the canvas goes. */ host: HTMLElement; grid: HTMLElement; slots: () => HTMLElement[] }
export function createBoard({ host, grid, slots: buttons }: Places, trim: number | null, on: { ready: () => void; lost: () => void }) {
  const stage = createStage(host, SETTING);
  const { scene, camera, quality, sparks, bake } = stage;
  const low = quality.tier === 'low';
  const space = createSpace('room');
  /** The names of the materials are the ones of `space`. A small table: what is at the sides is moved further, or nobody would notice. */
  const knock = (kind: Kind, x: number, z: number, power: number) => space.hit(kind, x * 3, 0, z, power, { near: 40, gone: 90 });
  const light = studio(stage.renderer);
  stage.owned.push(light);
  scene.environment = light.texture; scene.background = null;

  const surfaced = (name: Surface, bump: number, more: THREE.MeshPhysicalMaterialParameters = {}, Material: typeof THREE.MeshStandardMaterial | typeof THREE.MeshPhysicalMaterial = THREE.MeshStandardMaterial) => {
    const { map, normal, orm } = bake.surface(name);
    const m = new Material({ map, normalMap: normal, roughnessMap: orm, aoMap: orm, normalScale: new THREE.Vector2(bump, bump), ...more });
    m.onBeforeCompile = ownCut;
    return m;
  };
  const wood = surfaced('wood', 0.8, { roughness: 0.92 });
  const metal = surfaced('metal', 0.7, { roughness: 0.95, metalness: 1 });
  const slate = surfaced('rock', 0.35, { roughness: 0.8 });
  const stone = surfaced('rock', 0.16, { roughness: 0.62, clearcoat: 1, clearcoatRoughness: 0.09 }, THREE.MeshPhysicalMaterial);
  // Real refraction would draw the whole scene twice. This is glass that is clearer in the middle and denser at the edges.
  const glass = new THREE.MeshStandardMaterial({ roughness: 0.07, transparent: true });
  glass.onBeforeCompile = (s) => {
    s.fragmentShader = s.fragmentShader.replace('#include <opaque_fragment>', /* glsl */`
      float rim = 1. - abs(dot(normalize(normal), normalize(vViewPosition))); float shine = dot(reflectedLight.directSpecular + reflectedLight.indirectSpecular, vec3(.33));
      gl_FragColor = vec4(outgoingLight + diffuseColor.rgb * .42 * rim, clamp(.5 + rim * .6 + shine * .8, 0., 1.));`);
  };
  const KINDS: Record<Kind, THREE.Material> = { wood, metal, stone, glass };
  const soft = low ? 1 : quality.tier === 'medium' ? 2 : 3;
  const loose = LOOSE[quality.tier];
  const sets = (count: number, shape: () => THREE.BufferGeometry) => Object.fromEntries(Object.entries(KINDS).map(([k, m]) => { const s = many(shape(), m, count, k !== 'glass'); if (k === 'glass') s.mesh.renderOrder = 3; scene.add(s.mesh); return [k, s]; })) as Record<Kind, ReturnType<typeof many>>;
  const blocks = sets(each + 30, () => uvScale(new RoundedBoxGeometry(0.95, TALL, 0.95, soft, 0.075), 0.5));
  const shards = sets(loose, shard);
  const allSets = [...Object.values(blocks), ...Object.values(shards)];
  const under = marks(each * 2 + 40);
  scene.add(under.mesh);

  // What never moves: the table, the frame with its strip of metal, the squares and three places for the hand.
  const [m4, q4, v3, s3, color] = [new THREE.Matrix4(), new THREE.Quaternion(), new THREE.Vector3(), new THREE.Vector3(1, 1, 1), new THREE.Color()];
  const [euler, pivot] = [new THREE.Euler(), new THREE.Vector3()];
  const fixed = (geometry: THREE.BufferGeometry, material: THREE.Material, count: number, cast: boolean, tint: (i: number) => THREE.Color, at: (i: number) => [number, number, number, number]) => {
    const s = many(geometry, material, count, cast);
    const rand = randomOf(count);
    for (let i = 0; i < count; i++) { const [x, y, z, turn] = at(i); s.add(tint(i), 1, rand(), rand()); s.mesh.setMatrixAt(i, m4.compose(v3.set(x, y, z), q4.setFromEuler(euler.set(0, turn, 0)), s3.setScalar(1))); }
    s.done(); scene.add(s.mesh);
    return s;
  };
  fixed(uvScale(new THREE.PlaneGeometry(44, 44).rotateX(-Math.PI / 2), 6.5), wood, 1, false, () => color.setRGB(0.42, 0.33, 0.29), () => [0, TABLE, 0, 0]);
  const edge = SIDE / 2 + 0.24;
  const sides = [[0, -edge], [0, edge], [-edge, 0], [edge, 0]] as const;
  const bar = (long: number, wide: number, high: number) => uvScale(new RoundedBoxGeometry(long, high, wide, 2, Math.min(wide, high) * 0.24), long * 0.4, wide * 0.6);
  const around = (y: number) => (i: number): [number, number, number, number] => { const [x, z] = sides[i]!; return [x, y, z, i > 1 ? Math.PI / 2 : 0]; };
  fixed(bar(SIDE + 0.88, 0.4, 0.62), wood, 4, true, () => color.setRGB(0.62, 0.42, 0.32), around(-0.06));
  fixed(bar(SIDE + 0.56, 0.07, 0.05), metal, 4, false, () => (trim === null ? color.setRGB(1, 0.72, 0.34) : color.set(trim)), around(0.255));
  const shades = randomOf(12);
  fixed(uvScale(new RoundedBoxGeometry(0.965, 0.2, 0.965, 1, 0.03), 0.3), slate, each, false, (i) => color.setRGB(0.19, 0.21, 0.25).multiplyScalar(((i + Math.floor(i / SIDE)) % 2 ? 0.92 : 1.12) * (0.94 + shades() * 0.12)), (i) => [xOf(i), -0.1, zOf(i), 0]);
  fixed(new THREE.PlaneGeometry(SIDE, SIDE).rotateX(-Math.PI / 2), slate, 1, false, () => color.setRGB(0.04, 0.045, 0.05), () => [0, -0.06, 0, 0]);
  const pads = fixed(uvScale(new RoundedBoxGeometry(1, 0.08, 1, 2, 0.03), 0.8), slate, 3, false, () => color.setRGB(0.2, 0.22, 0.26), () => [0, -9, 0, 0]);

  // Where things are on the page, in squares of the board. The camera looks straight down, so that the board stays a square that matches the page, and its image is moved to the side to show the fronts.
  let [cell, eyeX, eyeZ, handSize] = [60, 0, 0, 0.35];
  const homes = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  /** What is at `y` and is seen where (x, z) of the plane of the blocks is. */
  const seenAt = (x: number, z: number, y: number, out: THREE.Vector3) => { const k = (FAR + MID - y) / FAR; return out.set(eyeX + (x - eyeX) * k, y, eyeZ + (z - eyeZ) * k); };
  let box = { left: 0, top: 0 };
  let dirty = true;
  const layout = () => {
    const [h, g] = [host.getBoundingClientRect(), grid.getBoundingClientRect()];
    if (!h.width || !g.width) return;
    cell = g.width / SIDE; box = { left: g.left + g.width / 2, top: g.top + g.height / 2 };
    eyeX = (h.left + h.width / 2 - box.left) / cell; eyeZ = (h.top + h.height / 2 - box.top) / cell + SHIFT;
    camera.fov = THREE.MathUtils.radToDeg(2 * Math.atan(h.height / cell / 2 / FAR));
    camera.aspect = h.width / h.height;
    camera.up.set(0, 0, -1); camera.position.set(eyeX, FAR + MID, eyeZ); camera.lookAt(eyeX, 0, eyeZ);
    camera.setViewOffset(h.width, h.height, 0, -SHIFT * cell, h.width, h.height);
    handSize = Math.min(22, Math.max(14, innerWidth * 0.042)) / cell;
    buttons().forEach((b, i) => {
      const r = b.getBoundingClientRect();
      const [x, z] = [(r.left + r.width / 2 - box.left) / cell, (r.top + r.height / 2 - box.top) / cell];
      seenAt(x, z, TABLE + 0.04, v3);
      const k = (FAR + MID - TABLE) / FAR / cell;
      pads.mesh.setMatrixAt(i, m4.compose(v3, q4.identity(), s3.set(r.width * k, 1, r.height * k)));
      if (homes[i]) seenAt(x, z, TABLE + 0.08, homes[i]!);
    });
    pads.mesh.instanceMatrix.needsUpdate = true;
    dirty = true;
  };
  const watch = new ResizeObserver(layout);
  watch.observe(host); watch.observe(grid);
  layout();

  /** What is seen on each square, which goes a little behind what the rules say. */
  const cells = new Uint8Array(each);
  const cuts = new Float32Array(each * 2);
  /** Little jumps of the blocks when something heavy falls near them. */
  const [up, upV] = [new Float32Array(each), new Float32Array(each)];
  /** Blocks of a full line: they wait for the piece to land. Seconds left, -1 = not broken, Infinity = still waiting. */
  const doom = new Float32Array(each).fill(-1);
  const inDrop = new Int8Array(each).fill(-1);
  const drops: Drop[] = Array.from({ length: 4 }, () => ({ on: false, cells: [], kind: 'wood', y: 0, v: 0, ox: 0, oz: 0, tx: 0, tz: 0, cx: 0, cz: 0, landed: false, lines: 0 }));
  const hand: Loose[] = [0, 1, 2].map(() => ({ piece: null, mode: 'rest', x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, size: handSize, tx: 0, tz: 0, wx: 0, wz: 0, wait: 0, stuck: false, seed: 0 }));
  let [heldX, heldZ] = [0, 0];
  let chosen: number | null = null;
  let hint: { cells: number[]; color: number; good: boolean } | null = null;

  const bodies = new Bodies(loose + each, { floor: 0, walls: [-SIDE / 2, SIDE / 2, -SIDE / 2, SIDE / 2], gravity: 24 });
  /** For each body: seconds left, color, and its part of the picture. */
  const [life, dye, bodyCut] = [new Float32Array(loose + each), new Uint8Array(loose + each), new Float32Array((loose + each) * 2)];
  /** The blocks still standing, which the debris bounces off. */
  const standing = new Int16Array(each).fill(-1);
  let debris = 0;
  const broken = new Float32Array(6 * 16);
  const random = Math.random;
  let [shake, now, sparksUntil, ticks] = [0, 0, 0, 0];
  const puff: typeof sparks.puff = (p, times = 1) => { sparks.puff(p, times); sparksUntil = Math.max(sparksUntil, now + p.life * 1.3); };
  const share = low ? 0.4 : quality.tier === 'medium' ? 0.7 : 1;

  bodies.onHit = (i, speed) => {
    // A few are heard, not all.
    if (life[i]! <= 0 || speed < 1.6 || ticks <= 0) return;
    ticks--;
    knock(LOOK[dye[i]!]!.kind, bodies.at[i * 3]!, bodies.at[i * 3 + 2]!, Math.min(0.3, speed * 0.035));
  };
  const stand = (i: number) => { if (standing[i]! < 0) { standing[i] = bodies.add({ at: [xOf(i), MID, zOf(i)], half: [0.47, MID, 0.47], mass: 0, bounce: 0.3 }); if (standing[i]! >= 0) life[standing[i]!] = 0; } };
  const unstand = (i: number) => { if (standing[i]! >= 0) { bodies.remove(standing[i]!); standing[i] = -1; } };

  /** One block falls apart. */
  const breakUp = (i: number, at: number) => {
    const c = cells[i]!;
    cells[i] = 0; doom[i] = -1; inDrop[i] = -1; up[i] = upV[i] = 0;
    unstand(i);
    if (!c) return;
    const { kind, dust } = LOOK[c]!;
    const { mass, bounce, friction, parts, speed, grain } = NATURE[kind];
    const [x, z] = [xOf(i), zOf(i)];
    knock(kind, x, z, 0.75);
    if (CALM) { puff({ kind: 'smoke', at: [x, 0.7, z], life: 0.4, size: 0.9, color: dust, alpha: 0.35 }, 1); return; }
    // The first pieces wake up the solver: from then on, what stands is solid for them.
    if (!debris) for (let k = 0; k < each; k++) if (cells[k] && doom[k]! < 0 && inDrop[k]! < 0) stand(k);
    const n = shatter([0.45, MID * 0.96, 0.45], Math.min(16, Math.max(2, Math.min(Math.round(parts * share), at))), random, broken, grain);
    for (let k = 0; k < n; k++) {
      const [dx, dy, dz, hx, hy, hz] = broken.subarray(k * 6, k * 6 + 6) as unknown as [number, number, number, number, number, number];
      const id = bodies.add({
        at: [x + dx, MID + dy, z + dz], half: [hx * 0.9, hy * 0.9, hz * 0.9], mass: Math.max(0.05, mass * hx * hy * hz * 12), bounce, friction,
        go: [dx * speed * 2.6 + (random() - 0.5) * speed, speed * (0.7 + random() * 0.9), dz * speed * 2.6 + (random() - 0.5) * speed], spin: [(random() - 0.5) * 16, (random() - 0.5) * 12, (random() - 0.5) * 16],
      });
      if (id < 0) break;
      debris++; life[id] = 0.75 + random() * 0.65; dye[id] = c;
      bodyCut[id * 2] = cuts[i * 2]! + dx * 0.5; bodyCut[id * 2 + 1] = cuts[i * 2 + 1]! - dz * 0.5;
    }
    const some = (v: number) => Math.max(1, Math.round(v * share));
    if (kind === 'metal') puff({ kind: 'spark', at: [x, 0.5, z], go: [0, 3.4, 0], spread: 3.4, life: 0.45, size: 0.045, color: '#ffb45c', power: 7, weight: 14 }, some(9));
    else if (kind === 'glass') puff({ kind: 'spark', at: [x, 0.5, z], go: [0, 3, 0], spread: 2.8, life: 0.6, size: 0.035, color: dust, power: 2.2, weight: 13 }, some(9));
    else puff({ kind: 'paper', at: [x, 0.5, z], go: [0, 2.6, 0], spread: 2.4, life: 0.65, size: kind === 'wood' ? 0.07 : 0.05, color: dust, weight: 12, drag: 0.75 }, some(7));
    if (kind !== 'metal') puff({ kind: 'smoke', at: [x, 0.62, z], go: [0, 0.9, 0], spread: 0.7, life: kind === 'stone' ? 0.95 : 0.7, size: 0.55, grow: 2.6, color: dust, alpha: kind === 'glass' ? 0.12 : kind === 'stone' ? 0.42 : 0.3, drag: 1.5 }, some(3));
  };

  const land = (d: Drop, speed: number) => {
    const { mass } = NATURE[d.kind];
    const power = Math.min(1, speed / 8);
    knock(d.kind, d.cx, d.cz, 0.3 + power * 0.7);
    if (d.landed) return;
    d.landed = true;
    if (!CALM) {
      shake = Math.max(shake, 0.009 * mass * power * Math.min(2, 0.6 + d.cells.length * 0.2));
      for (let i = 0; i < each; i++) {
        if (!cells[i] || inDrop[i]! >= 0) continue;
        let near = 9;
        for (const c of d.cells) near = Math.min(near, Math.hypot(xOf(c) - xOf(i), zOf(c) - zOf(i)));
        if (near < 2.3) upV[i] = Math.max(upV[i]!, (2.3 - near) * 0.42 * power * (mass / NATURE[LOOK[cells[i]!]!.kind].mass) ** 0.5);
      }
      // Dust that the blow pushes out along the ground.
      for (const c of d.cells) puff({ kind: 'smoke', at: [xOf(c), 0.55, zOf(c) + 0.3], go: [0, 0.35, 0.5], spread: 0.9, life: 0.5, size: 0.4, grow: 2, color: '#c9c2b6', alpha: 0.05 + 0.045 * mass * power, drag: 2 }, low ? 1 : 2);
    }
    if (!d.lines) return;
    // The line breaks from the piece outward.
    let count = 0;
    for (let i = 0; i < each; i++) if (doom[i] === Infinity) { let near = 9; for (const c of d.cells) near = Math.min(near, Math.hypot(xOf(c) - xOf(i), zOf(c) - zOf(i))); doom[i] = CALM ? 0 : 0.03 + near * 0.032; count++; }
    breaking(count, d.lines);
  };
  let perBlock = 6;
  const breaking = (count: number, lines: number) => {
    perBlock = Math.max(2, Math.floor((loose - debris) / Math.max(1, count)));
    ticks = low ? 5 : 11;
    if (CALM) return;
    shake = Math.max(shake, 0.045 + lines * 0.022);
    navigator.vibrate?.(12 + lines * 10);
  };
  const settle = (d: Drop) => { d.on = false; for (const c of d.cells) { if (inDrop[c] === drops.indexOf(d)) inDrop[c] = -1; if (debris && cells[c] && doom[c]! < 0) stand(c); } };

  const bounceOn = (l: Loose, floor: number, kind: Kind) => {
    const speed = -l.vy;
    l.y = floor;
    if (speed > 1.4 && !CALM) { l.vy = speed * (NATURE[kind].bounce + 0.16); const kick = Math.min(3.4, speed * 0.4); l.wx += (random() - 0.5) * kick; l.wz += (random() - 0.5) * kick; } else l.vy = 0;
    if (speed > 1) knock(kind, l.x, l.z, Math.min(0.45, speed * 0.045));
  };
  /** true while it moves. */
  const moveLoose = (l: Loose, slot: number, dt: number): boolean => {
    if (l.piece === null) return false;
    const kind = kindOf(l.piece);
    const { lag } = NATURE[kind];
    const home = homes[slot]!;
    const [oldX, oldZ] = [l.x, l.z];
    const want = l.mode === 'held' ? 1 : handSize;
    l.size += (want - l.size) * (1 - Math.exp(-dt * (l.mode === 'held' ? 17 : 9)));
    if (l.mode === 'held') {
      seenAt(heldX, heldZ, HOLD + MID, v3);
      const k = 1 - Math.exp((-dt * 46) / lag);
      l.x += (v3.x - l.x) * k; l.z += (v3.z - l.z) * k; l.y += (HOLD - l.y) * (1 - Math.exp(-dt * 15)); l.vy = 0;
      l.vx = (l.x - oldX) / Math.max(dt, 1e-3); l.vz = (l.z - oldZ) / Math.max(dt, 1e-3);
    } else {
      const floor = home.y + (chosen === slot ? 0.45 : 0);
      if (l.wait > 0) { l.wait -= dt; return true; }
      if (l.mode === 'back') {
        l.x += l.vx * dt; l.z += l.vz * dt; l.vy -= FALL * dt; l.y += l.vy * dt;
        if (l.y <= home.y && l.vy < 0) { l.mode = 'rest'; l.vx = l.vz = 0; bounceOn(l, home.y, kind); }
      } else {
        // The rest of the way, if the throw fell short.
        l.x += (home.x - l.x) * (1 - Math.exp(-dt * 16)); l.z += (home.z - l.z) * (1 - Math.exp(-dt * 16)); l.vx = l.vz = 0;
        if (chosen === slot || (l.y > floor + 1e-3 && l.y < floor + 0.5 && l.vy === 0)) { l.y += (floor - l.y) * (1 - Math.exp(-dt * 14)); l.vy = 0; if (Math.abs(floor - l.y) < 2e-3) l.y = floor; }
        else if (l.y > floor || l.vy > 0) { l.vy -= FALL * dt; l.y += l.vy * dt; if (l.y <= floor) bounceOn(l, floor, kind); }
        else l.y = floor;
      }
    }
    // It hangs from the hand: what it is made of says how much it swings behind.
    const most = 0.42;
    const [wantX, wantZ] = CALM || l.mode === 'rest' ? [0, 0] : [Math.max(-most, Math.min(most, l.vz * 0.03 * lag ** 0.5)), Math.max(-most, Math.min(most, -l.vx * 0.03 * lag ** 0.5))];
    const stiff = 210 / lag; const rub = l.mode === 'rest' ? 15 : 8.5 / lag ** 0.5;
    l.wx += ((wantX - l.tx) * stiff - l.wx * rub) * dt; l.wz += ((wantZ - l.tz) * stiff - l.wz * rub) * dt;
    l.tx += l.wx * dt; l.tz += l.wz * dt;
    const still = Math.abs(l.wx) + Math.abs(l.wz) < 0.02 && Math.abs(l.tx - wantX) + Math.abs(l.tz - wantZ) < 0.002 && Math.abs(l.size - want) < 0.002;
    if (still && l.mode === 'rest') { l.tx = l.tz = l.wx = l.wz = 0; l.size = want; }
    if (l.mode === 'held') return !still || Math.hypot(v3.x - l.x, v3.z - l.z) > 2e-3 || Math.abs(HOLD - l.y) > 2e-3;
    return !still || l.mode === 'back' || l.vy !== 0 || Math.abs(l.y - home.y - (chosen === slot ? 0.45 : 0)) > 2e-3 || Math.hypot(home.x - l.x, home.z - l.z) > 2e-3;
  };

  /** Draws one block. `y` is its base. */
  const block = (c: number, x: number, y: number, z: number, size: number, dim: number, u: number, v: number, turned: boolean) => {
    const { kind, tint } = LOOK[c]!;
    const set = blocks[kind];
    const i = set.add(tint, dim, u, v);
    if (i < 0) return;
    if (!turned) q4.identity();
    set.mesh.setMatrixAt(i, m4.compose(v3.set(x, y + MID * size, z), q4, s3.setScalar(size)));
  };
  /** The dark under it, and the color that glass lets through: only a rim, or the next square would look taken. The light comes from the left. */
  const shade = (c: number, x: number, ground: number, z: number, size: number, high: number) => {
    const near = Math.max(0, 1 - high * 0.75);
    if (LOOK[c]!.kind === 'glass') { const t = LOOK[c]!.tint; under.add(x + (0.07 + high * 0.4) * size, ground, z + 0.05 * size, size * 1.16, t.r * 1.5, t.g * 1.5, t.b * 1.5, 0.4 * near); }
    else under.add(x + 0.05 * size, ground, z + 0.03 * size, size * (1.3 + high * 0.5), 0, 0, 0, (low ? 0.78 : 0.5) * near);
  };

  const draw = (dt: number): boolean => {
    now += dt;
    let moving = dirty || now < sparksUntil;
    dirty = false;
    for (const s of allSets) s.mesh.count = 0;
    under.clear();

    for (const d of drops) {
      if (!d.on) continue;
      moving = true;
      d.v -= FALL * dt; d.y += d.v * dt;
      const pull = Math.exp(-dt * 26); d.ox *= pull; d.oz *= pull;
      if (d.y > 0) continue;
      const speed = -d.v;
      d.y = 0;
      const { bounce } = NATURE[d.kind];
      if (speed * bounce > 0.55 && !CALM) { d.v = speed * bounce; d.tx *= -0.45; d.tz *= -0.45; land(d, speed); } else { d.v = 0; if (!d.landed || speed > 1.2) land(d, speed); settle(d); }
    }
    for (let i = 0; i < each; i++) {
      if (doom[i]! >= 0 && doom[i] !== Infinity) { moving = true; doom[i]! -= dt; if (doom[i]! < 0) { breakUp(i, perBlock); continue; } }
      const c = cells[i]!;
      if (!c) continue;
      if (upV[i] || up[i]) { moving = true; upV[i]! -= 16 * dt; up[i]! += upV[i]! * dt; if (up[i]! <= 0) { up[i] = 0; upV[i] = upV[i]! < -0.45 ? -upV[i]! * 0.3 : 0; } }
      const d = drops[inDrop[i]!];
      const [x, z] = [xOf(i), zOf(i)];
      if (d) {
        const lean = Math.min(1, d.y / 0.5);
        q4.setFromEuler(euler.set(d.tx * lean, 0, d.tz * lean));
        pivot.set(x - d.cx, 0, z - d.cz).applyQuaternion(q4);
        const y = Math.max(0, d.y + pivot.y);
        block(c, d.cx + pivot.x + d.ox, y, d.cz + pivot.z + d.oz, 1, 1, cuts[i * 2]!, cuts[i * 2 + 1]!, true);
        shade(c, x + d.ox, 0.012, z + d.oz, 1, y);
      } else { block(c, x, up[i]!, z, 1, 1, cuts[i * 2]!, cuts[i * 2 + 1]!, false); shade(c, x, 0.012, z, 1, up[i]!); }
    }
    for (const [slot, l] of hand.entries()) {
      if (moveLoose(l, slot, dt)) moving = true;
      if (l.piece === null || l.wait > 0) continue;
      const [c, [w, h]] = [colorOf(l.piece), sizes[l.piece]!];
      const high = l.y - homes[slot]!.y;
      const free = l.mode === 'held' ? 1 : Math.min(1, high / 0.12);
      for (const [px, pz] of PIECES[l.piece]!) {
        q4.setFromEuler(euler.set(l.tx * free, 0, l.tz * free));
        pivot.set((px - (w - 1) / 2) * l.size, -0.35 * l.size, (pz - (h - 1) / 2) * l.size).applyQuaternion(q4);
        block(c, l.x + pivot.x, l.y + pivot.y + 0.35 * l.size, l.z + pivot.z, l.size, l.stuck ? 0.3 : 1, l.seed + px * 0.5, l.seed * 1.7 - pz * 0.5, true);
        if (l.mode === 'held' && l.z < 4.6) shade(c, l.x + pivot.x + 0.25, 0.012, l.z + pivot.z + 0.1, l.size, 0.75);
        else shade(c, l.x + pivot.x, homes[slot]!.y + 0.01, l.z + pivot.z, l.size, Math.min(1.2, high));
      }
    }
    if (hint) { const t = LOOK[hint.color]!.tint; for (const i of hint.cells) if (hint.good) under.add(xOf(i), 0.016, zOf(i), 0.98, 0.25 + t.r * 0.9, 0.25 + t.g * 0.9, 0.25 + t.b * 0.9, -0.9); else under.add(xOf(i), 0.016, zOf(i), 0.98, 0.75, 0.12, 0.08, -0.55); }

    if (debris) {
      moving = true;
      bodies.step(dt);
      for (let i = 0; i < life.length; i++) {
        if (life[i]! <= 0 || !bodies.has(i)) continue;
        life[i]! -= dt;
        if (life[i]! <= 0) { life[i] = 0; bodies.remove(i); debris--; continue; }
        const { kind, tint } = LOOK[dye[i]!]!;
        const n = shards[kind].add(tint, 1, bodyCut[i * 2]!, bodyCut[i * 2 + 1]!);
        if (n >= 0) bodies.write(i, shards[kind].mesh.instanceMatrix.array, n, Math.min(1, life[i]! / 0.22));
      }
      if (!debris) { bodies.clear(); standing.fill(-1); }
    }
    if (shake > 5e-4) { moving = true; shake *= Math.exp(-dt * 9); camera.position.set(eyeX + Math.sin(now * 71) * shake, FAR + MID, eyeZ + Math.sin(now * 59 + 1) * shake); } else if (shake) { shake = 0; camera.position.set(eyeX, FAR + MID, eyeZ); moving = true; }
    if (!moving) return false;
    for (const s of allSets) if (s.mesh.count) s.done();
    under.done();
    space.frame(camera, dt);
    return true;
  };
  stage.lost(on.lost);
  let closed = false;
  stage.loop(draw, () => { if (!closed) on.ready(); });

  return {
    tier: quality.tier,
    /** What the rules say now. What was already told with `placed` and `fell` is not repeated. */
    sync(grid: Grid, pieces: readonly (number | null)[], stuck: readonly boolean[]) {
      for (let i = 0; i < each; i++) {
        const c = grid[i]!;
        if (c && doom[i]! >= 0) { cells[i] = c; doom[i] = -1; }
        if (cells[i] === c || (!c && doom[i]! >= 0)) continue;
        cells[i] = c; dirty = true;
        if (c) { cuts[i * 2] = random(); cuts[i * 2 + 1] = random(); } else { unstand(i); inDrop[i] = -1; }
      }
      pieces.forEach((p, slot) => {
        const l = hand[slot];
        if (!l) return;
        if (l.stuck !== stuck[slot]) { l.stuck = stuck[slot]!; dirty = true; }
        if (l.piece === p) return;
        dirty = true;
        l.piece = p; l.mode = 'rest';
        if (p === null) return;
        // It is dealt from above, one after the other.
        l.seed = random(); l.size = handSize; l.x = homes[slot]!.x; l.z = homes[slot]!.z; l.vx = l.vz = l.wx = l.wz = 0;
        l.y = homes[slot]!.y + (CALM ? 0 : 1.7); l.vy = CALM ? 0 : -0.01; l.tx = (random() - 0.5) * 0.4; l.tz = (random() - 0.5) * 0.4; l.wait = CALM ? 0 : slot * 0.07;
      });
    },
    /** The piece in the hand follows this point of the page, or goes back to its place. */
    hold(slot: number, at: { x: number; y: number } | null) {
      const l = hand[slot]!;
      if (l.piece === null) return;
      if (at) {
        if (l.mode !== 'held') { l.mode = 'held'; l.wait = 0; for (let i = 0; i < life.length; i++) if (life[i]! > 0.3) life[i] = 0.3; }
        heldX = (at.x - box.left) / cell; heldZ = (at.y - box.top) / cell;
        // Never out of the picture.
        const [w, h] = sizes[l.piece]!;
        const [halfW, halfH] = [host.clientWidth / cell / 2, host.clientHeight / cell / 2];
        heldX = Math.max(eyeX - halfW + w / 2, Math.min(eyeX + halfW - w / 2, heldX)); heldZ = Math.max(eyeZ - SHIFT - halfH + h / 2, Math.min(eyeZ - SHIFT + halfH - h / 2, heldZ));
      } else if (l.mode === 'held') {
        const home = homes[slot]!;
        const far = Math.hypot(home.x - l.x, home.z - l.z);
        if (CALM || far < 0.4) { l.mode = 'rest'; l.vy = -0.01; }
        else { const t = 0.2 + Math.min(0.16, far * 0.018); l.mode = 'back'; l.vx = (home.x - l.x) / t; l.vz = (home.z - l.z) / t; l.vy = (home.y - l.y) / t + (FALL * t) / 2; }
      }
      dirty = true;
    },
    /** Chosen with the keyboard or a tap. */
    choose(slot: number | null) { if (chosen !== slot) { chosen = slot; dirty = true; } },
    /** Where a piece would go. */
    hint(cells: number[] | null, color: number, good: boolean) { hint = cells && { cells, color, good }; dirty = true; },
    /** A piece was put there. `cleared`: the squares of the lines it filled. */
    placed(slot: number, piece: number, x: number, y: number, cleared: readonly number[], lines: number) {
      const l = hand[slot]!;
      const own = PIECES[piece]!.map(([dx, dy]) => (y + dy) * SIDE + x + dx);
      const n = Math.max(0, drops.findIndex((d) => !d.on));
      const d = drops[n]!;
      if (d.on) { d.y = 0; if (!d.landed) land(d, 1); settle(d); }
      const [w, h] = sizes[piece]!;
      const [cx, cz] = [x + w / 2 - SIDE / 2, y + h / 2 - SIDE / 2];
      const held = l.mode === 'held' && l.piece === piece;
      const [u, v] = held || l.piece === piece ? [l.seed, l.seed * 1.7] : [random(), random()];
      Object.assign(d, { on: true, cells: own, kind: kindOf(piece), y: held ? Math.min(HOLD, Math.max(0.5, l.y)) : 1.2, v: 0, ox: held ? l.x - cx : 0, oz: held ? l.z - cz : 0, tx: held ? l.tx : 0.06, tz: held ? l.tz : -0.05, cx, cz, landed: false, lines });
      if (CALM) { d.y = 0.02; d.ox = d.oz = 0; }
      PIECES[piece]!.forEach(([dx, dy], k) => {
        const i = own[k]!;
        // Something was still breaking there: it breaks now.
        if (cells[i]) breakUp(i, 3);
        cells[i] = colorOf(piece); inDrop[i] = n; up[i] = upV[i] = 0;
        cuts[i * 2] = u + dx * 0.5; cuts[i * 2 + 1] = v - dy * 0.5;
      });
      for (const i of cleared) doom[i] = Infinity;
      l.piece = null; l.mode = 'rest'; chosen = null; hint = null; dirty = true;
    },
    /** Out of space: the whole board comes down. */
    fell() {
      for (const d of drops) if (d.on) { d.landed = true; settle(d); }
      let count = 0;
      for (let i = 0; i < each; i++) if (cells[i]) { doom[i] = CALM ? 0 : 0.02 + Math.hypot(xOf(i), zOf(i)) * 0.06; count++; }
      if (count) breaking(count, 3);
      dirty = true;
    },
    /** A power breaks these squares. */
    blast(broken: readonly number[]) {
      for (const d of drops) if (d.on) { d.landed = true; settle(d); }
      for (const i of broken) if (cells[i]) doom[i] = CALM ? 0 : 0.03;
      if (broken.length) breaking(broken.length, 2);
      dirty = true;
    },
    dispose() { closed = true; watch.disconnect(); space.dispose(); stage.dispose(); },
  };
}
export type Board = ReturnType<typeof createBoard>;
