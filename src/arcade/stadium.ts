import * as THREE from 'three';
import { FIELD } from '../../shared/arcade/gol.ts';
import { randomOf } from '../../shared/arcade/land.ts';
import { READY } from './gfx/bake.ts';
import type { Volume } from './gfx/post.ts';
import { drift } from './gfx/particles.ts';
import { at, dye, join, plain, tube, varnished } from './gfx/shapes.ts';
import { CAUSTICS, crystal, lapped, seaMaterial } from './gfx/water.ts';
import { contact, type Setting, type Stage } from './scene.ts';

/** The four towers of lights, and where each one points. */
const TOWERS = [[-31, -21], [31, -21], [-31, 19], [31, 19]].map(([x, z]) => ({ from: new THREE.Vector3(x, 21, z), to: new THREE.Vector3(x! * 0.22, 0, z! * 0.2) }));
/** Each light fills a cone of air; the mist inside it is what is seen. */
const beams: Volume = {
  far: 75,
  uniforms: { uFrom: { value: TOWERS.map((t) => t.from) }, uTo: { value: TOWERS.map((t) => t.to.clone().sub(t.from).normalize()) } },
  code: /* glsl */`uniform vec3 uFrom[4]; uniform vec3 uTo[4];
    vec4 medium(vec3 p, vec3 dir) {
      if (p.y < 0. || p.y > 23.) return vec4(0.);
      float mist = .45 + .9 * fbm3(p * .16 + vec3(uTime * .12, -uTime * .03, uTime * .07)); float sum = 0.;
      for (int i = 0; i < 4; i++) {
        vec3 v = p - uFrom[i]; float l = length(v); float c = dot(v / l, uTo[i]); float mu = dot(dir, -v / l);
        sum += smoothstep(.90, .985, c) / (1. + l * l * .012) * (.35 + .9 * pow(max(0., mu), 6.));
      }
      return vec4(vec3(.80, .92, 1.1) * sum * mist * .052, .0014 * mist);
    }`,
};
/** Just after sunset, with the lights on. */
export const SETTING: Setting = {
  surfaces: ['turf', 'water'],
  weather: { height: 3.2, turn: 205, haze: 1.3, power: 0.42, clouds: 0.5, fog: 0.0016, thin: 0.03, ground: 0x2c3a2c },
  grade: { exposure: 1.05, saturation: 1.15, contrast: 1.04, dark: [0.93, 0.99, 1.09], light: [1.02, 1, 0.98], bloom: 0.11, glow: 2.4, rays: 0, heat: 0 },
  volume: () => beams, near: 0.5, far: 500, ambient: 1.5, field: [27, 21],
};
/** The strongest light, which gives the shadows. */
export const FLOOD = { color: 0xf3f7ff, power: 3.3, from: new THREE.Vector3(-24, 40, 21) };

const TEAM = [0x12a566, 0xd93a34];
const GRASS = [(FIELD.x + 9) * 2, (FIELD.z + 6) * 2] as const;

/** Grass cut in stripes, and lines painted over it: worked out for each point, so they are sharp from anywhere. */
function pitch(stage: Stage): THREE.Mesh {
  const turf = stage.bake.surface('turf');
  const m = new THREE.MeshStandardMaterial();
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, stage.bake.noise, { aMap: { value: turf.map }, aNormal: { value: turf.normal }, aOrm: { value: turf.orm } });
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vAt;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvAt = position.xz;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec2 vAt; uniform sampler2D aMap, aNormal, aOrm; ${READY} vec3 landNormal; float landRough;
      float boxLine(vec2 p, vec2 b) { vec2 d = abs(p) - b; return abs(length(max(d, 0.)) + min(max(d.x, d.y), 0.)); }`)
      .replace('#include <map_fragment>', /* glsl */`
        vec2 p = vAt, f = vec2(${FIELD.x.toFixed(1)}, ${FIELD.z.toFixed(1)}); float broad = cloudy(p / 60.); float wear = cloudy2(p / 14.);
        vec3 color = mix(texture2D(aMap, p * .34).rgb, texture2D(aMap, p.yx * .13).rgb, .4); vec4 na = texture2D(aNormal, p * .34); landRough = texture2D(aOrm, p * .34).g;
        // The mower bends the grass one way and then the other.
        float w = fwidth(p.x) + .02; float way = smoothstep(-w, w, sin(p.x * 3.14159 / 2.625)); color *= mix(.80, 1.16, way) * (.86 + broad * .3);
        // Worn ground in front of the goals and in the middle.
        vec2 g = vec2(abs(p.x) - f.x + 1.2, p.y); float bare = smoothstep(3.4, .4, length(g * vec2(1.3, .8))) + smoothstep(1.8, .2, length(p)) * .7;
        color = mix(color, vec3(.20, .155, .085) * (.7 + wear * .6), smoothstep(.55, .95, bare * (.45 + wear))*.75);
        float d = boxLine(p, f); d = min(d, max(abs(p.x), abs(p.y) - f.y)); d = min(d, abs(length(p) - 3.4)); d = min(d, max(length(p) - .16, 0.));
        vec2 q = vec2(abs(p.x) - f.x, p.y); d = min(d, max(boxLine(q + vec2(2.5, 0.), vec2(2.5, 6.)), 0.)); d = min(d, max(length(q + vec2(3.6, 0.)) - .13, 0.));
        d = min(d, max(abs(length(q + vec2(3.6, 0.)) - 2.6), q.x + 5.)); d = min(d, max(abs(length(abs(p) - f) - .8), max(abs(p.x) - f.x, abs(p.y) - f.y)));
        float e = fwidth(d) + .012; float line = smoothstep(.075 + e, .075 - e, d) * smoothstep(.2, .45, wear + na.a * .35);
        color = mix(color, vec3(.86, .9, .86), line * .93); diffuseColor.rgb *= color; vec2 bend = na.xy * 2. - 1.; landNormal = normalize(vec3(bend.x + (way - .5) * .16, 1., bend.y));`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = landRough;').replace('#include <normal_fragment_maps>', 'normal = normalize((viewMatrix * vec4(landNormal, 0.)).xyz);');
  };
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(...GRASS).rotateX(-Math.PI / 2), m);
  ground.receiveShadow = true;
  return ground;
}

/** The net is a cloth of threads that swells where the ball goes in. */
function goal(side: 1 | -1, time: THREE.IUniform<number>) {
  const { goal: half, deep } = FIELD;
  const tall = 2.4;
  const g = new THREE.Group();
  g.position.x = side * FIELD.x; g.rotation.y = side > 0 ? 0 : Math.PI;
  const bar = (r: number, ...line: [number, number, number][]) => tube(line.map((p) => ({ at: p, r })), 12);
  const frame = new THREE.Mesh(join([dye(bar(0.1, [0, 0, -half], [0, tall - 0.02, -half]), '#f6f7f8'), dye(bar(0.1, [0, 0, half], [0, tall - 0.02, half]), '#f6f7f8'), dye(bar(0.1, [0, tall, -half - 0.1], [0, tall, half + 0.1]), '#f6f7f8'),
    ...[-half, half].map((z) => dye(bar(0.035, [0, tall, z], [deep * 0.6, tall, z], [deep, 0, z]), '#8b939c')), dye(bar(0.035, [deep, 0.02, -half], [deep, 0.02, half]), '#8b939c')]), varnished(0.3, 0.6));
  frame.castShadow = true;
  // Back, roof and sides, with coordinates in meters for the threads.
  const [p, uv, index]: [number[], number[], number[]] = [[], [], []];
  const sheet = (nx: number, ny: number, at3: (u: number, v: number) => number[], long: [number, number]) => { const o = p.length / 3; for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) { p.push(...at3(i / nx, j / ny)); uv.push((i / nx) * long[0], (j / ny) * long[1]); if (i < nx && j < ny) { const k = o + j * (nx + 1) + i; index.push(k, k + 1, k + nx + 1, k + 1, k + nx + 2, k + nx + 1); } } };
  sheet(28, 12, (u, v) => [deep - deep * 0.4 * v, tall * v, (u * 2 - 1) * half], [half * 2, 2.6]);
  sheet(28, 5, (u, v) => [deep * 0.6 * v, tall, (u * 2 - 1) * half], [half * 2, deep * 0.6]);
  for (const z of [-half, half]) sheet(8, 10, (u, v) => [(deep - deep * 0.4 * v) * u, tall * v, z], [deep, tall]);
  const cloth = new THREE.BufferGeometry();
  cloth.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); cloth.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); cloth.setIndex(index);
  const push = { uHit: { value: new THREE.Vector3(0, 1, 0) }, uForce: { value: 0 }, uTime: time };
  const net = new THREE.Mesh(cloth, new THREE.ShaderMaterial({
    side: THREE.DoubleSide, transparent: true, depthWrite: false, uniforms: push,
    vertexShader: 'uniform vec3 uHit; uniform float uForce, uTime; varying vec2 vAt; void main() { vec3 q = position; float hang = sin(q.y * 1.3) * step(.1, q.x); q.x += hang * (.10 + .03 * sin(uTime * 1.4 + q.z * 1.7)); vec3 d = q - uHit; q.x += uForce * exp(-dot(d.yz, d.yz) * .55) * step(.2, q.x); vAt = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(q, 1.); }',
    fragmentShader: 'varying vec2 vAt; void main() { vec2 p = vAt / .17; p = vec2(p.x + p.y, p.x - p.y) * .7071; vec2 w = fwidth(p); vec2 g = abs(fract(p) - .5); vec2 l = smoothstep(.5 - .07 - w, vec2(.5 - .07) + w * .2, g); float a = max(l.x, l.y); a = mix(a, .22, smoothstep(.35, 1.1, max(w.x, w.y))); gl_FragColor = vec4(vec3(1.15), a * .8); }',
  }));
  net.renderOrder = 3;
  g.add(frame, net);
  let [shift, speed] = [0, 0];
  return {
    g,
    /** `z` and `y` are where the ball went in. */
    hit(z: number, y: number) { push.uHit.value.set(1, y, side > 0 ? z : -z); speed = 9; },
    /** A spring: it goes back to its place with some swings. */
    move(dt: number) { const s = Math.min(dt, 0.033); speed += (-90 * shift - 5 * speed) * s; shift += speed * s; push.uForce.value = shift; },
  };
}
const wall = (w: number, h: number, d: number, x: number, y: number, z: number, color: THREE.ColorRepresentation, rx = 0, ry = 0) => dye(at(new THREE.BoxGeometry(w, h, d), x, y, z, rx, ry), color);
/** One stand, looking at +Z from its own place: steps, roof and beams. */
function stand(long: number, rows: number): { solid: THREE.BufferGeometry; seats: [number, number, number][] } {
  const parts: THREE.BufferGeometry[] = [];
  const seats: [number, number, number][] = [];
  for (let r = 0; r < rows; r++) {
    const [y, z] = [0.9 + r * 0.72, -r * 1.12];
    parts.push(wall(long, 0.72 + y, 1.12, 0, (y - 0.72) / 2, z, r % 2 ? '#626a75' : '#6d7681'));
    for (let x = -long / 2 + 0.6; x < long / 2 - 0.4; x += 0.78) if (Math.abs(((x + 100) % 12) - 6) > 0.7) seats.push([x, y, z]);
  }
  const back = -(rows - 1) * 1.12 - 0.8;
  const top = 0.9 + rows * 0.72;
  parts.push(wall(long, top + 5, 0.4, 0, (top + 5) / 2, back, '#3b424c'), wall(long + 2, 0.24, rows * 1.12 + 1.5, 0, top + 5.2, back + (rows * 1.12) / 2, '#c9d0d8', 0.1), wall(long + 2, 0.7, 0.24, 0, top + 4.75, back + rows * 1.12 + 1, '#0c7546'));
  for (let x = -long / 2; x <= long / 2 + 0.1; x += long / 6) parts.push(dye(at(new THREE.CylinderGeometry(0.13, 0.13, top + 5, 8), x, (top + 5) / 2, back + 0.8), '#aab2bc'), wall(0.16, 0.34, rows * 1.12 + 0.6, x, top + 4.9, back + (rows * 1.12) / 2, '#aab2bc', 0.1));
  return { solid: join(parts), seats };
}
/** People made of one shape. The graphics card makes them jump, each at their own time. */
function crowd(stage: Stage, places: THREE.Vector3[], turns: number[]) {
  const shape = join([dye(new THREE.CapsuleGeometry(0.2, 0.34, 2, 7).translate(0, 0.42, 0), '#ffffff'), dye(new THREE.SphereGeometry(0.14, 8, 6).translate(0, 0.88, 0), '#c99873'), ...[-1, 1].map((s) => dye(at(new THREE.CapsuleGeometry(0.055, 0.34, 2, 5), s * 0.26, 0.56, 0.02), '#f0f0f0'))]);
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 });
  const uJoy = { value: new THREE.Vector2(0.12, 0.12) };
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, { uTime: stage.time, uJoy });
    // The shirt has the color of each person; the head does not.
    s.vertexShader = s.vertexShader.replace('#include <color_vertex>', '#include <color_vertex>\nif (position.y > .745) vColor.rgb = mix(vec3(.13, .06, .035), vec3(.62, .36, .22), fract(fan.x * 7.3)) * (position.z < -.02 ? .3 : 1.);').replace('#include <common>', '#include <common>\nattribute vec2 fan; uniform float uTime; uniform vec2 uJoy;').replace('#include <begin_vertex>', `#include <begin_vertex>
      float joy = fan.y < .5 ? uJoy.x : uJoy.y; float beat = abs(sin(uTime * (3.2 + joy * 3.) + fan.x * 6.28)); transformed.y += beat * joy * .42; transformed.x += sin(uTime * 1.1 + fan.x * 20.) * .05;
      if (abs(position.x) > .19) { transformed.y += joy * .62 * smoothstep(.3, .75, joy); transformed.z += joy * .1; }`);
  };
  const all = new THREE.InstancedMesh(shape, m, places.length);
  const rand = randomOf(21);
  const fans = new Float32Array(places.length * 2);
  const [mat, q, up, tint] = [new THREE.Matrix4(), new THREE.Quaternion(), new THREE.Vector3(0, 1, 0), new THREE.Color()];
  places.forEach((p, i) => {
    // Each half of the stadium is for one team, with some of everything.
    const team = p.x + (rand() - 0.5) * 16 < 0 ? 0 : 1;
    fans.set([rand(), team], i * 2);
    const k = 0.95 + rand() * 0.2;
    all.setMatrixAt(i, mat.compose(p, q.setFromAxisAngle(up, turns[i]! + (rand() - 0.5) * 0.5), new THREE.Vector3(k, k, k)));
    all.setColorAt(i, rand() < 0.68 ? tint.set(TEAM[team]!).offsetHSL((rand() - 0.5) * 0.03, 0, (rand() - 0.5) * 0.16) : tint.setHSL(rand(), 0.25 + rand() * 0.3, 0.2 + rand() * 0.6));
  });
  shape.setAttribute('fan', new THREE.InstancedBufferAttribute(fans, 2));
  all.computeBoundingSphere();
  return { all, uJoy };
}
/** The boards around the field, with light behind them. */
function boards(time: THREE.IUniform<number>, wet: THREE.Material): THREE.Object3D[] {
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = [2048, 64];
  const c = canvas.getContext('2d')!;
  ['golGMO', 'manuGames', 'kartGMO', 'superGMO', 'fightGMO', 'bloquesGMO', 'mesaGMO', 'golGMO'].forEach((t, i) => { c.fillStyle = ['#0a7a48', '#15181d', '#c9302a', '#1c55b8', '#15181d', '#d69a10', '#7a2fb0', '#0a7a48'][i]!; c.fillRect(i * 256, 0, 256, 64); c.fillStyle = '#fff'; c.font = '800 44px "Avenir Next", "Segoe UI", sans-serif'; c.textAlign = 'center'; c.fillText(t, i * 256 + 128, 48, 216); });
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace; map.wrapS = THREE.RepeatWrapping; map.anisotropy = 8;
  /** `lap`: how much light the water sends to it. */
  const board = (long: number, tall: number, x: number, z: number, turn: number, lap = 0) => {
    const m = new THREE.ShaderMaterial({ uniforms: { map: { value: map }, uTime: time, uLong: { value: long / 32 }, uLap: { value: new THREE.Vector2(long, lap) } }, vertexShader: 'varying vec2 vAt; void main() { vAt = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }', fragmentShader: `uniform sampler2D map; uniform float uTime, uLong; uniform vec2 uLap; varying vec2 vAt; ${CAUSTICS} void main() { vec3 c = texture2D(map, vec2(vAt.x * uLong + uTime * .012, vAt.y)).rgb;
      if (uLap.y > 0.) c += vec3(.5, .85, 1.) * uLap.y * caustics(mod(vec2(vAt.x * uLap.x * .8, vAt.y * 1.1 + 2.), 6.28318) - 250., uTime * .5 + 23.); vec2 e = smoothstep(vec2(0.), vec2(.004, .07), vAt) * smoothstep(vec2(0.), vec2(.004, .07), 1. - vAt); gl_FragColor = vec4(c * 1.35 * mix(.25, 1., e.x * e.y), 1.); }` });
    const g = new THREE.Group();
    const face = new THREE.Mesh(new THREE.PlaneGeometry(long, tall), m);
    face.position.z = 0.09;
    const body = new THREE.Mesh(dye(new THREE.BoxGeometry(long, tall, 0.16), '#23272d'), wet);
    body.castShadow = true;
    g.add(face, body); g.position.set(x, tall / 2, z); g.rotation.y = turn;
    return g;
  };
  const side = FIELD.z - FIELD.goal;
  // The near side stays low, so that it does not cover the field.
  return [board(FIELD.x * 2, 1, 0, -FIELD.z - 0.35, 0), board(FIELD.x * 2, 0.42, 0, FIELD.z + 0.35, Math.PI), ...[-1, 1].flatMap((x) => [-1, 1].map((z) => board(side, 0.9, x * (FIELD.x + 0.35), (z * (FIELD.z + FIELD.goal)) / 2, -x * (Math.PI / 2), 0.16)))];
}

/** The water behind each goal: height, how far from the middle of the field, how wide and how long. */
const WATER = { y: 0.24, x: 25.75, wide: 2.9, long: 21 };
/** A mirror of water with small waves, in a stone basin. */
function mirror(stage: Stage, side: 1 | -1, wet: THREE.Material): THREE.Object3D[] {
  const { y, x, wide, long } = WATER;
  const [nx, nz] = stage.quality.tier === 'low' ? [4, 24] : [8, 60];
  // `seaMaterial` works in the world, so the points are already in their place.
  const g = new THREE.PlaneGeometry(wide, long, nx, nz).rotateX(-Math.PI / 2).translate(side * x, y, -1);
  g.setAttribute('deep', new THREE.Float32BufferAttribute(new Float32Array((nx + 1) * (nz + 1)).fill(2.1), 1));
  const water = new THREE.Mesh(g, seaMaterial(stage, 0.3, 0.55));
  water.renderOrder = 1;
  const rim = [-1, 1].flatMap((s) => [wall(0.3, 0.36, long + 0.6, side * x + s * (wide / 2 + 0.15), 0.18, -1, '#7d858f'), wall(wide, 0.36, 0.3, side * x, 0.18, s * (long / 2 + 0.15) - 1, '#7d858f')]);
  // The bottom has its own light: the lamps through the waves.
  const bottom = new THREE.Mesh(new THREE.PlaneGeometry(wide, long).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({ uniforms: { uTime: stage.time }, vertexShader: 'varying vec2 vAt; void main() { vAt = position.xz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }', fragmentShader: `uniform float uTime; varying vec2 vAt; ${CAUSTICS} void main() { vec2 t = abs(fract(vAt / .7) - .5); float line = smoothstep(.5, .46, max(t.x, t.y)); gl_FragColor = vec4(vec3(.04, .17, .215) * (.7 + .3 * line) * (1. + 2.4 * caustics(mod(vAt * 1.1, 6.28318) - 250., uTime * .5 + 23.)), 1.); }` }));
  bottom.position.set(side * x, 0.03, -1);
  const stone = new THREE.Mesh(join(rim), wet);
  stone.castShadow = stone.receiveShadow = true;
  return [bottom, water, stone];
}
/** The cup: two golden arms that hold a crystal, over a plinth in the water. */
function trophy(stage: Stage, side: 1 | -1, gold: THREE.Material, wet: THREE.Material) {
  const g = new THREE.Group();
  g.position.set(side * WATER.x, 0, -9.2);
  const base = new THREE.Mesh(join([wall(1.7, 0.7, 1.7, 0, 0.35, 0, '#8b939d'), wall(1.35, 0.35, 1.35, 0, 0.87, 0, '#a7aeb7')]), wet);
  const arm = (s: number) => tube([{ at: [s * 0.08, 1.3, 0], r: 0.1 }, { at: [s * 0.34, 1.62, 0], r: 0.09 }, { at: [s * 0.74, 2.15, 0], r: 0.08 }, { at: [s * 0.86, 2.75, 0], r: 0.07 }, { at: [s * 0.72, 3.3, 0], r: 0.05 }, { at: [s * 0.6, 3.42, 0], r: 0.01 }], 10);
  const cup = new THREE.Mesh(join([dye(new THREE.CylinderGeometry(0.2, 0.44, 0.34, 20).translate(0, 1.2, 0), '#e8b23a'), dye(new THREE.TorusGeometry(0.3, 0.06, 8, 24).rotateX(Math.PI / 2).translate(0, 1.42, 0), '#f4cf6a'), dye(arm(1), '#f0c04a'), dye(arm(-1), '#f0c04a')]), gold);
  base.castShadow = cup.castShadow = true;
  const jewel = crystal(stage, { size: 0.55, high: 2.55, color: 0x8fdcff });
  // Its light falls on the water.
  jewel.g.children[1]!.position.y = WATER.y + 0.1;
  g.add(base, cup, jewel.g);
  return { g, move: jewel.move };
}

/** Everything that is not a player or the ball. */
export function stadium(stage: Stage) {
  const { quality } = stage;
  const g = new THREE.Group();
  const goals = [goal(-1, stage.time), goal(1, stage.time)];
  /** Stone that the water lights. */
  const wet = lapped(plain(0.7), stage, WATER.y, 1.9, 0.55);
  const gold = varnished(0.25, 1, 0.9);
  const cups = ([-1, 1] as const).map((s) => { g.add(...mirror(stage, s, wet)); const cup = trophy(stage, s, gold, wet); g.add(cup.g); return cup; });
  g.add(pitch(stage), ...goals.map((o) => o.g), ...boards(stage.time, wet));
  const concrete = plain(0.88);
  const around = new THREE.Mesh(dye(new THREE.PlaneGeometry(400, 400).rotateX(-Math.PI / 2).translate(0, -0.06, 0), '#39424a'), concrete);
  around.receiveShadow = true;
  g.add(around);
  const places: THREE.Vector3[] = [];
  const turns: number[] = [];
  const rand = randomOf(5);
  for (const { long, rows, x, z, turn } of [{ long: 54, rows: 11, x: 0, z: -FIELD.z - 4.4, turn: 0 }, { long: 30, rows: 8, x: -FIELD.x - 7.4, z: -1, turn: Math.PI / 2 }, { long: 30, rows: 8, x: FIELD.x + 7.4, z: -1, turn: -Math.PI / 2 }]) {
    const { solid, seats } = stand(long, rows);
    const s = new THREE.Mesh(solid, turn ? wet : concrete);
    s.position.set(x, 0, z); s.rotation.y = turn; s.receiveShadow = true;
    g.add(s);
    s.updateMatrix();
    for (const seat of seats) if (rand() < 0.86 * quality.detail) { places.push(new THREE.Vector3(...seat).applyMatrix4(s.matrix)); turns.push(turn); }
  }
  const { all, uJoy } = crowd(stage, places, turns);
  g.add(all);
  // The towers: a mast, and a panel of lamps that shine enough to glow.
  const lamps: THREE.BufferGeometry[] = [];
  const masts: THREE.BufferGeometry[] = [];
  for (const { from, to } of TOWERS) {
    masts.push(dye(tube([{ at: [from.x * 1.02, 0, from.z * 1.02], r: 0.5 }, { at: [from.x * 1.02, from.y - 1, from.z * 1.02], r: 0.24 }], 10), '#8d96a1'));
    const look = new THREE.Matrix4().lookAt(to, from, new THREE.Vector3(0, 1, 0)).setPosition(from);
    masts.push(dye(new THREE.BoxGeometry(5, 3.2, 0.3).translate(0, 0, -0.25).applyMatrix4(look), '#2b3038'));
    for (let i = 0; i < 6; i++) for (let j = 0; j < 4; j++) lamps.push(dye(new THREE.CircleGeometry(0.3, 12).translate(-2 + i * 0.8, -1.15 + j * 0.77, 0).applyMatrix4(look), '#ffffff'));
  }
  const light = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
  light.color.setRGB(9, 10.5, 12);
  g.add(new THREE.Mesh(join(masts), concrete), new THREE.Mesh(join(lamps), light));
  // Flags at the corners.
  const cloth = new THREE.ShaderMaterial({ side: THREE.DoubleSide, uniforms: { uTime: stage.time }, vertexShader: 'uniform float uTime; varying float vS; void main() { vec3 p = position; float k = uv.x; p.z += sin(uv.x * 5. - uTime * 7.) * .09 * k; vS = .8 + .3 * cos(uv.x * 5. - uTime * 7.) * k; gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.); }', fragmentShader: 'varying float vS; void main() { gl_FragColor = vec4(vec3(.95, .42, .03) * vS, 1.); }' });
  for (const x of [-1, 1]) for (const z of [-1, 1]) { const pole = new THREE.Mesh(dye(new THREE.CylinderGeometry(0.03, 0.03, 1.5, 8), '#f2f2ee'), concrete); pole.position.set(x * FIELD.x, 0.75, z * FIELD.z); const f = new THREE.Mesh(new THREE.PlaneGeometry(0.55, 0.36, 8, 2).translate(0.275, 0.55, 0), cloth); pole.add(f); g.add(pole); }
  g.add(drift({ count: Math.round(280 * quality.detail), color: new THREE.Color(0.8, 0.9, 1), size: 0.045, wind: [0.4, 0.06, 0.2], box: [50, 16, 50], alpha: 0.4 }, stage.time));
  return { g, goals, /** How happy each half is, from 0 to 1. */ joy: uJoy.value, /** The crystals of the cups turn. */ move(now: number) { for (const c of cups) c.move(now); } };
}

/** Twelve black pentagons among white hexagons: the corners of an icosahedron say where. */
export function ballMesh(radius: number): THREE.Mesh {
  const m = new THREE.MeshPhysicalMaterial({ roughness: 0.38, clearcoat: 0.5, clearcoatRoughness: 0.3 });
  const k = (1 + Math.sqrt(5)) / 2;
  const corners = [[0, 1, k], [0, -1, k], [1, k, 0], [-1, k, 0], [k, 0, 1], [-k, 0, 1]].map((v) => { const l = Math.hypot(...v); return `vec3(${v.map((n) => (n / l).toFixed(6)).join(', ')})`; });
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vBall;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvBall = position;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vBall;').replace('#include <map_fragment>', `
      vec3 b = normalize(vBall); float one = 0., two = 0., three = 0.;
      ${corners.map((c) => `{ float d = abs(dot(b, ${c})); if (d > one) { three = two; two = one; one = d; } else if (d > two) { three = two; two = d; } else if (d > three) three = d; }`).join('\n')}
      float e = fwidth(one) + .002; float black = smoothstep(.935 - e, .935 + e, one + (one - two) * .02); float seam = smoothstep(.012 + e, .004, one - two) * smoothstep(.93, .90, one);
      diffuseColor.rgb = mix(vec3(.88), vec3(.02, .022, .028), max(black, seam * .75));`);
  };
  const ball = new THREE.Mesh(new THREE.SphereGeometry(radius, 32, 24), m);
  ball.castShadow = true;
  return ball;
}
export const ballShade = () => contact(1.5, 1.5, 0.45);
