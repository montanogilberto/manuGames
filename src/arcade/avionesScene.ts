import * as THREE from 'three';
import { RING_R, routeOf, type Route } from '../../shared/arcade/aviones.ts';
import type { MapId } from '../../shared/arcade/vuelo.ts';
import { READY } from './gfx/bake.ts';
import { at, dye, join, plain, tube, varnished } from './gfx/shapes.ts';
import { CAUSTICS, lapped } from './gfx/water.ts';
import type { Stage } from './scene.ts';
import { islandSetting, skyWorld } from './skyWorld.ts';
import type { Fill } from './warm.ts';

/** What moves in avionesGMO: planes, rings, trails and paint. The planes look to +Z, with their left wing in +X. */
export const COLORS = [0xe63b32, 0x2f7de1, 0xf2b81f, 0x20b26b, 0x9a4fd6, 0xff7f2a];
export const css = (color: number) => `#${color.toString(16).padStart(6, '0')}`;
/** Where the trails begin. */
export const TIP = 3.75;

const lathe = (points: [number, number][], sides = 20) => new THREE.LatheGeometry(points.map(([x, y]) => new THREE.Vector2(x, y)), sides).rotateX(Math.PI / 2);

/** Shared by all the planes, so they are made once per match. */
export function planeParts(stage: Stage) {
  const { time } = stage;
  const metal = plain(0.26, 1);
  const glass = varnished(0.05, 1, 0.5);
  const canopy = dye(new THREE.SphereGeometry(1, 24, 12, 0, Math.PI * 2, 0, Math.PI * 0.56).scale(0.4, 0.5, 1.02), (_, y, z) => (Math.abs(z - 0.42) < 0.05 || y < -0.05 ? '#c9d0d8' : '#10202c'));
  const iron = join([
    // Pods of the turbo, pipes of the engine and the ring around it.
    ...[-1, 1].flatMap((s) => [dye(tube([{ at: [s * 1.5, -0.32, 1.02], r: 0.12 }, { at: [s * 1.5, -0.32, 0.9], r: 0.2 }, { at: [s * 1.5, -0.32, 0], r: 0.23 }, { at: [s * 1.5, -0.32, -0.75], r: 0.15 }, { at: [s * 1.5, -0.32, -0.76], r: 0.1 }], 14), (_, __, z) => (z > 0.85 ? '#20252b' : z < -0.6 ? '#5b4a42' : '#aeb6bf')),
      ...[0, 1, 2].map((i) => dye(at(new THREE.CylinderGeometry(0.055, 0.065, 0.34, 8), s * 0.6, 0.12, 1.75 - i * 0.24, 1.15, 0, s * 0.55), '#7a6a60'))]),
    dye(new THREE.TorusGeometry(0.5, 0.055, 8, 28).translate(0, 0, 2.42), '#d9dee4'),
    dye(lathe([[0.02, 2.36], [0.47, 2.37]], 24), '#15181c'),
    ...[-1, 1].map((s) => dye(tube([{ at: [s * 0.85, -0.2, 0.85], r: 0.055 }, { at: [s * 1.02, -0.95, 0.95], r: 0.05 }], 6), '#8b929c')),
  ]);
  const wheels = join([-1, 1].map((s) => dye(new THREE.CylinderGeometry(0.24, 0.24, 0.15, 18).rotateZ(Math.PI / 2).translate(s * 1.02, -1.12, 0.95), '#15171a')));
  const spinner = join([
    dye(lathe([[0.26, 0], [0.25, 0.14], [0.17, 0.36], [0.05, 0.5], [0, 0.52]]), '#e8ecf0'),
    ...[0, 1, 2].map((i) => dye(at(tube([{ at: [0, 0.18, 0.1], r: 0.06, f: 0.04 }, { at: [0, 0.6, 0.1], r: 0.13, f: 0.025 }, { at: [0, 1.15, 0.1], r: 0.1, f: 0.015 }, { at: [0, 1.32, 0.1], r: 0.02, f: 0.01 }], 8), 0, 0, 0, 0, 0, i * 2.0944), (x, y) => (Math.hypot(x, y) > 1.12 ? '#f2c230' : '#2a2e34'))),
  ]);
  // What the eye sees of the propeller at full speed.
  const blur = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: { uTime: time },
    vertexShader: 'varying vec2 vAt; void main() { vAt = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
    fragmentShader: 'uniform float uTime; varying vec2 vAt; void main() { float r = length(vAt) / 1.34; float a = atan(vAt.y, vAt.x); float k = .5 + .5 * sin(a * 3. + uTime * 9.); float edge = smoothstep(.84, .87, r) * smoothstep(1., .96, r); gl_FragColor = vec4(mix(vec3(.5, .54, .58), vec3(1., .8, .25), edge), smoothstep(1., .97, r) * smoothstep(.1, .3, r) * (.06 + .1 * k + edge * .1)); }',
  });
  const disc = new THREE.CircleGeometry(1.34, 36);
  const flame = new THREE.ConeGeometry(0.17, 1, 14, 6, true).rotateX(-Math.PI / 2).translate(0, 0, -0.5);
  const fire = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, uniforms: { uTime: time },
    vertexShader: 'uniform float uTime; varying float vT; void main() { vec3 p = position; vT = -p.z; p.xy *= 1. + .3 * sin(vT * 9. - uTime * 40.); gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.); }',
    fragmentShader: 'varying float vT; void main() { float a = pow(1. - vT, 1.4) * smoothstep(0., .06, vT); gl_FragColor = vec4(mix(vec3(.6, 1.9, 6.5), vec3(6., 1.9, .3), smoothstep(.15, .7, vT)) * a, 1.); }',
  });
  /** A bubble around who cannot be hit. */
  const guard = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { uTime: time },
    vertexShader: 'varying vec3 vN; varying vec3 vEye; varying vec3 vP; void main() { vec4 p = modelViewMatrix * vec4(position, 1.); vP = position; vN = normalMatrix * normal; vEye = -p.xyz; gl_Position = projectionMatrix * p; }',
    fragmentShader: `uniform float uTime; varying vec3 vN; varying vec3 vEye; varying vec3 vP; ${CAUSTICS} void main() { float rim = 1. - abs(dot(normalize(vN), normalize(vEye))); gl_FragColor = vec4(vec3(.35, .85, 1.2) * (pow(rim, 3.) * .8 + caustics(mod(vP.xz * 3. + vP.y, 6.28318) - 250., uTime * .6 + 23.) * .3 * rim), 1.); }`,
  });
  const bubble = new THREE.SphereGeometry(1, 28, 18).scale(4.4, 2.3, 4);
  return { metal, glass, canopy, iron, wheels, spinner, blur, disc, flame, fire, guard, bubble };
}
export type PlaneParts = ReturnType<typeof planeParts>;

/** Varnish that can be splashed with paint, and that takes the light that the water throws up. */
function skin(stage: Stage) {
  const stain = { uStain: { value: 0 }, uStainColor: { value: new THREE.Color() } };
  const m = varnished(0.34, 1, 0.12);
  const { noise } = stage.bake;
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, stain, noise);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vBody;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvBody = position;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nprecision highp int; varying vec3 vBody; uniform float uStain; uniform vec3 uStainColor; ${READY}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        { float blot = cloudy2(vBody.xz * .23 + vBody.y * vec2(.31, .17)); diffuseColor.rgb = mix(diffuseColor.rgb, uStainColor, smoothstep(.0, .03, blot - 1. + uStain * .56)); }`);
  };
  return { m: lapped(m, stage, 0, 14, 0.4), stain };
}

export interface Livery { main: number; second: number }
export function planeModel(stage: Stage, { main, second }: Livery, parts: PlaneParts) {
  const g = new THREE.Group();
  /** Leans and spins inside its place. */
  const body = new THREE.Group();
  g.add(body);
  const { m: paint, stain } = skin(stage);
  const [a, b] = [new THREE.Color(main), new THREE.Color(second)];
  const deep = a.clone().multiplyScalar(0.5);
  const add = (geometry: THREE.BufferGeometry, material: THREE.Material, cast = true, to: THREE.Object3D = body) => { const m = new THREE.Mesh(geometry, material); m.castShadow = cast; to.add(m); return m; };
  const wing = (s: number) => {
    // Two rings at each change of color, so that the edge is sharp. The wing is made straight, and then raised and swept.
    const line = [0.2, 0.9, 1.7, 2.44, 2.45, 2.74, 2.75, 3.3, 3.62, 3.76, 3.8];
    return dye(tube(line.map((x) => { const k = x / 3.8; const tip = x > 3.5 ? Math.sqrt(Math.max(0.01, 1 - ((x - 3.5) / 0.31) ** 2)) : 1; return { at: [s * x, 0, 0] as const, r: (0.92 - k * 0.36) * tip, f: (0.13 - k * 0.075) * tip }; }), 16), (x) => (Math.abs(x) > 2.745 ? b : Math.abs(x) > 2.445 ? '#f6f6f2' : a)).applyMatrix4(new THREE.Matrix4().set(1, 0, 0, 0, s * 0.11, 1, 0, -0.2, -s * 0.058, 0, 1, 0.42, 0, 0, 0, 1));
  };
  const nose = (_: number, y: number, z: number) => (z > 1.98 ? b : z > 1.86 ? '#f6f6f2' : y < -0.24 ? deep : z < -2.2 ? b : z < -2.05 ? '#f6f6f2' : a);
  add(join([
    dye(tube([[2.44, 0.4, 0.4, 0], [2.42, 0.5, 0.5, 0], [2.2, 0.58, 0.58, 0], [1.99, 0.61, 0.61, 0], [1.97, 0.61, 0.61, 0], [1.87, 0.62, 0.62, 0], [1.85, 0.62, 0.62, 0], [1.1, 0.6, 0.64, 0], [0.2, 0.55, 0.62, 0.02], [-0.8, 0.44, 0.52, 0.06], [-1.6, 0.33, 0.4, 0.1], [-2.02, 0.27, 0.33, 0.13], [-2.08, 0.27, 0.33, 0.13], [-2.17, 0.25, 0.31, 0.14], [-2.23, 0.25, 0.31, 0.14], [-3, 0.13, 0.2, 0.2], [-3.3, 0.05, 0.1, 0.22], [-3.34, 0.01, 0.02, 0.22]].map(([z, r, f, y]) => ({ at: [0, y!, z!] as const, r: r!, f: f! })), 26), nose),
    wing(1), wing(-1),
    // Behind the seat, the back of the canopy goes down to the tail.
    dye(tube([{ at: [0, 0.62, -0.5], r: 0.3, f: 0.34 }, { at: [0, 0.52, -1.2], r: 0.24, f: 0.3 }, { at: [0, 0.4, -2.1], r: 0.1, f: 0.14 }, { at: [0, 0.34, -2.5], r: 0.01 }], 16), a),
    ...[1, -1].map((s) => dye(tube([{ at: [0, 0.24, -2.72], r: 0.42, f: 0.05 }, { at: [s * 0.95, 0.27, -2.8], r: 0.32, f: 0.04 }, { at: [s * 1.36, 0.28, -2.86], r: 0.2, f: 0.03 }, { at: [s * 1.42, 0.28, -2.88], r: 0.05, f: 0.01 }], 12), (x) => (Math.abs(x) > 1.2 ? b : a))),
    dye(tube([{ at: [0, 0.2, -2.55], r: 0.06, f: 0.62 }, { at: [0, 0.75, -2.72], r: 0.05, f: 0.44 }, { at: [0, 1.22, -2.92], r: 0.04, f: 0.3 }, { at: [0, 1.36, -2.98], r: 0.015, f: 0.12 }], 12), (_, y) => (y > 1 ? b : a)),
    // Covers of the wheels.
    ...[-1, 1].map((s) => dye(tube([{ at: [s * 1.02, -0.98, 1.42], r: 0.03 }, { at: [s * 1.02, -0.99, 1.3], r: 0.12, f: 0.14 }, { at: [s * 1.02, -1, 0.95], r: 0.15, f: 0.2 }, { at: [s * 1.02, -0.95, 0.4], r: 0.02 }], 12), b)),
  ]), paint);
  add(parts.iron, parts.metal); add(parts.wheels, parts.metal, false);
  const canopy = add(parts.canopy, parts.glass); canopy.position.set(0, 0.44, 0.1);
  /** A part that turns around its front edge. */
  const flap = (x: number, y: number, z: number, wide: number, long: number, tall = false) => {
    const line = [-wide, -wide + 0.03, wide - 0.03, wide];
    const m = add(dye(tube(line.map((v, i) => ({ at: tall ? [0, v, -long / 2] as const : [v, 0, -long / 2] as const, r: tall ? (i % 3 ? 0.032 : 0.01) : i % 3 ? long / 2 : 0.02, f: tall ? (i % 3 ? long / 2 : 0.02) : i % 3 ? 0.034 : 0.01 })), 10), '#f6f6f2'), paint);
    m.position.set(x, y, z);
    return m;
  };
  const ailerons = [-1, 1].map((s) => flap(s * 2.35, 0.06, -0.36, 0.68, 0.34));
  const elevators = [-1, 1].map((s) => flap(s * 0.72, 0.265, -3.04, 0.52, 0.36));
  const rudder = flap(0, 0.68, -3.1, 0.42, 0.42, true);
  const prop = new THREE.Group();
  prop.position.z = 2.4;
  add(parts.spinner, parts.metal, false, prop);
  const disc = add(parts.disc, parts.blur, false); disc.position.z = 2.52; disc.renderOrder = 3;
  body.add(prop);
  const flames = [-1.5, 1.5].map((x) => { const f = add(parts.flame, parts.fire, false); f.position.set(x, -0.32, -0.74); f.visible = false; f.renderOrder = 6; return f; });
  const bubble = add(parts.bubble, parts.guard, false, g); bubble.visible = false; bubble.renderOrder = 6;
  let [stained, roll, tail] = [0, 0, 0];
  return {
    g, body, flames, bubble,
    /** Paint of this color covers it, and goes away little by little. */
    splash(color: number) { stain.uStainColor.value.set(color); stained = Math.min(1, stained + 0.62); },
    /** `turn` and `climb` from -1 to 1; `turbo`, whether it is on. */
    pose(turn: number, climb: number, speed: number, turbo: boolean, dt: number) {
      const k = Math.min(1, dt * 10);
      roll += (turn - roll) * k; tail += (climb - tail) * k;
      prop.rotation.z += dt * (9 + speed * 0.55);
      ailerons[0]!.rotation.x = -roll * 0.5; ailerons[1]!.rotation.x = roll * 0.5;
      for (const e of elevators) e.rotation.x = -tail * 0.5;
      rudder.rotation.y = roll * 0.45;
      for (const f of flames) { f.visible = turbo; f.scale.set(1.1, 1.1, 2 + Math.random() * 0.8); }
      stained = Math.max(0, stained - dt * 0.3); stain.uStain.value = stained > 0 ? 0.55 + stained * 0.45 : 0;
    },
  };
}
export type PlaneModel = ReturnType<typeof planeModel>;

/** The rings: cut crystal that gathers the light, and a film of it inside the one that comes next. */
export function ringSet(stage: Stage, { rings }: Route, free: boolean) {
  const g = new THREE.Group();
  const crystal = (color: number, shine: number, opacity: number) => lapped(new THREE.MeshPhysicalMaterial({ color, roughness: 0.06, metalness: 0.1, clearcoat: 1, clearcoatRoughness: 0.04, transparent: true, opacity, emissive: color, emissiveIntensity: shine, flatShading: true }), stage, 0, 900, 1.5);
  const looks = { next: crystal(0xffb52e, 1.15, 0.96), then: crystal(0x52d8ff, 0.55, 0.85), rest: crystal(0x7fbfe0, 0.16, 0.5) };
  const shape = new THREE.TorusGeometry(RING_R + 0.75, 0.75, 6, 36).toNonIndexed(); shape.computeVertexNormals();
  const all = rings.map((r) => { const m = new THREE.Mesh(shape, looks.rest); m.position.set(r.x, r.y, r.z); m.rotation.y = r.a; g.add(m); return m; });
  const film = new THREE.Mesh(new THREE.CircleGeometry(RING_R + 0.3, 48), new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, uniforms: { uTime: stage.time, uTint: { value: new THREE.Color(free ? 0x2fc8ff : 0xffa61f) } },
    vertexShader: 'varying vec2 vAt; void main() { vAt = uv * 2. - 1.; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
    fragmentShader: `uniform float uTime; uniform vec3 uTint; varying vec2 vAt; ${CAUSTICS} void main() { float r = length(vAt); float a = uTime * .35 + r * 1.4; vec2 p = mat2(cos(a), sin(a), -sin(a), cos(a)) * vAt; float c = caustics(mod(p * 3.1, 6.28318) - 250., uTime * .6 + 23.); float wave = pow(.5 + .5 * sin(r * 16. + uTime * 5.), 6.); gl_FragColor = vec4(uTint * (c * 1.1 + wave * .22 + .05) * smoothstep(.15, 1., r) * smoothstep(1., .97, r), 1.); }`,
  }));
  film.renderOrder = 4; g.add(film);
  return {
    g,
    /** `next`: rings already crossed. In the combat all are worth the same, but not the last one. */
    show(next: number, last: number, near: number) {
      const n = rings.length;
      const open = free ? near : next % n;
      all.forEach((m, i) => { m.material = free ? (i === last ? looks.rest : looks.then) : i === open ? looks.next : i === (next + 1) % n ? looks.then : looks.rest; m.scale.setScalar(!free && i === open ? 1 + Math.sin(stage.time.value * 4) * 0.02 : 1); });
      film.visible = open >= 0;
      if (open >= 0) { film.position.copy(all[open]!.position); film.rotation.copy(all[open]!.rotation); }
    },
    /** Not every look is on some ring all the time. */ dispose() { for (const m of Object.values(looks)) m.dispose(); },
  };
}

/** Lines that the wing tips leave in the air. Pieces of all the planes live in one buffer that is reused in circles, and they fade by themselves. */
export function trails(count: number, time: THREE.IUniform<number>) {
  const g = new THREE.InstancedBufferGeometry();
  const quad = new THREE.PlaneGeometry(1, 1);
  g.index = quad.index; g.setAttribute('position', quad.getAttribute('position')); g.instanceCount = count;
  const make = (name: string) => { const a = new THREE.InstancedBufferAttribute(new Float32Array(count * 4), 4).setUsage(THREE.DynamicDrawUsage); g.setAttribute(name, a); return a; };
  const [from, to, tint] = [make('aFrom'), make('aTo'), make('aTint')];
  for (let i = 0; i < count; i++) { from.setW(i, -1e6); to.setW(i, -1e6); }
  const mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: { uTime: time },
    vertexShader: /* glsl */`attribute vec4 aFrom, aTo, aTint; uniform float uTime; varying vec4 vTint; varying float vX;
      void main() {
        float end = position.y + .5; vec4 at = mix(aFrom, aTo, end); float age = (uTime - at.w) / 1.7;
        if (uTime - aFrom.w > 1.7 || aTo.w < 0.) { gl_Position = vec4(2., 2., 2., 1.); return; }
        vec3 along = aTo.xyz - aFrom.xyz, eye = cameraPosition - at.xyz; vec3 side = normalize(cross(along, eye) + 1e-5); float far = length(eye);
        // Never thinner than a pixel or so: it would flicker.
        float wide = max(.05 + age * .3, far * .0016); vX = position.x * 2.; vTint = vec4(aTint.rgb, aTint.a * pow(max(0., 1. - age), 1.5) * smoothstep(2., 7., far));
        gl_Position = projectionMatrix * viewMatrix * vec4(at.xyz + side * position.x * wide, 1.);
      }`,
    fragmentShader: 'varying vec4 vTint; varying float vX; void main() { gl_FragColor = vec4(vTint.rgb, vTint.a * smoothstep(1., .2, abs(vX))); }',
  }));
  mesh.frustumCulled = false; mesh.renderOrder = 4;
  let next = 0;
  /** The piece that each tip is drawing now. */
  const open = new Map<string, { i: number; x: number; y: number; z: number; t: number }>();
  const color = new THREE.Color();
  const start = (key: string, x: number, y: number, z: number) => { open.set(key, { i: next, x, y, z, t: time.value }); next = (next + 1) % count; };
  return {
    mesh,
    /** Goes on from where this tip was. */
    draw(key: string, x: number, y: number, z: number, c: number, strong: number) {
      const old = open.get(key);
      if (!old) { start(key, x, y, z); return; }
      const far = Math.hypot(x - old.x, y - old.y, z - old.z);
      if (far > 14) { open.delete(key); return; }
      from.setXYZW(old.i, old.x, old.y, old.z, old.t); to.setXYZW(old.i, x, y, z, time.value); color.set(c); tint.setXYZW(old.i, color.r, color.g, color.b, strong);
      from.needsUpdate = to.needsUpdate = tint.needsUpdate = true;
      if (far > 2.2) start(key, x, y, z);
    },
    lift(key: string) { open.delete(key); },
  };
}

/** Balls of paint on their way. They go where the server said that they would arrive. */
export function paintballs(count = 36) {
  const mesh = new THREE.InstancedMesh(dye(new THREE.IcosahedronGeometry(0.42, 2), '#ffffff'), varnished(0.2), count);
  mesh.frustumCulled = false; mesh.count = 0;
  const [m, color] = [new THREE.Matrix4(), new THREE.Color()];
  mesh.setColorAt(0, color);
  let balls: { at: THREE.Vector3; to: () => THREE.Vector3; color: number; life: number; done: (at: THREE.Vector3) => void }[] = [];
  const way = new THREE.Vector3();
  return {
    mesh,
    /** `to` is asked again on every image: its goal also moves. */
    fire(at: THREE.Vector3, to: () => THREE.Vector3, c: number, done: (at: THREE.Vector3) => void) { if (balls.length < count) balls.push({ at: at.clone(), to, color: c, life: 1.6, done }); },
    move(dt: number, each: (at: THREE.Vector3, color: number) => void) {
      balls = balls.filter((b) => {
        way.subVectors(b.to(), b.at);
        const [far, step] = [way.length(), 260 * dt];
        b.life -= dt;
        if (far <= step + 0.5 || b.life <= 0) { b.done(b.at.copy(b.to())); return false; }
        b.at.addScaledVector(way, step / far);
        each(b.at, b.color);
        return true;
      });
      mesh.count = balls.length;
      balls.forEach((b, i) => { mesh.setMatrixAt(i, m.makeTranslation(b.at)); mesh.setColorAt(i, color.set(b.color)); });
      if (balls.length) { mesh.instanceMatrix.needsUpdate = true; mesh.instanceColor!.needsUpdate = true; }
    },
  };
}

/** The place with one of each thing, to get its shaders ready. */
export const fill = (map: MapId): Fill => ({
  setting: islandSetting(map),
  add(stage) {
    const route = routeOf(map);
    const r = route.rings[0]!;
    const [fx, fz] = [Math.sin(r.a), Math.cos(r.a)];
    const model = planeModel(stage, { main: COLORS[0]!, second: 0xffffff }, planeParts(stage));
    model.pose(0, 0, 36, true, 0.01); model.bubble.visible = true;
    model.g.position.set(r.x - fx * 40, r.y, r.z - fz * 40); model.g.rotation.y = r.a;
    const set = ringSet(stage, route, false); set.show(0, -1, -1);
    const balls = paintballs(); const goal = new THREE.Vector3(r.x, r.y, r.z);
    balls.fire(model.g.position, () => goal, 0xffffff, () => { /* it never arrives */ }); balls.move(0.01, () => { /* no trail */ });
    stage.camera.position.set(r.x - fx * 56, r.y + 5, r.z - fz * 56); stage.camera.lookAt(r.x, r.y, r.z);
    stage.scene.add(skyWorld(stage, map), model.g, set.g, trails(1, stage.time).mesh, balls.mesh);
  },
});
