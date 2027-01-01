import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { at, dye, join, picture, plain, tube, varnished } from './gfx/shapes.ts';
import { CAUSTICS } from './gfx/water.ts';
import { WHEELS, type Ride } from './kartRide.ts';
import { contact } from './scene.ts';

export const COLORS = [0xe63b32, 0x2f7de1, 0xf2b81f, 0x20b26b, 0x9a4fd6, 0xff7f2a];

const soft = (w: number, h: number, d: number, r: number) => new RoundedBoxGeometry(w, h, d, 3, r);
const bar = (r: number, ...line: [number, number, number][]) => tube(line.map((p) => ({ at: p, r })), 8);
const lathe = (points: [number, number][], sides = 24) => new THREE.LatheGeometry(points.map(([x, y]) => new THREE.Vector2(x, y)), sides);

/** Shared by all karts, so they are made once per match. */
export function kartParts() {
  const dark = plain(0.78);
  const metal = plain(0.24, 1);
  const visor = varnished(0.06, 1, 0.4);
  const rubber = '#141619';
  const wheel = (wide: number) => {
    const w = wide / 2;
    const tire = lathe([[0.26, -w], [0.38, -w], [0.425, -w * 0.72], [0.435, 0], [0.425, w * 0.72], [0.38, w], [0.26, w]], 28).rotateZ(Math.PI / 2);
    const rim = [dye(lathe([[0.02, w * 0.4], [0.09, w * 0.5], [0.1, w * 0.3], [0.235, w * 0.2], [0.27, w * 0.96], [0.29, w * 0.96]], 20).rotateZ(-Math.PI / 2), '#b9c0c9'), dye(lathe([[0.02, w * 0.4], [0.09, w * 0.5], [0.1, w * 0.3], [0.235, w * 0.2], [0.27, w * 0.96], [0.29, w * 0.96]], 20).rotateZ(Math.PI / 2), '#b9c0c9')];
    for (let i = 0; i < 5; i++) for (const s of [-1, 1]) rim.push(dye(at(new THREE.BoxGeometry(0.03, 0.2, 0.06), s * w * 0.42, Math.cos(i * 1.2566) * 0.15, Math.sin(i * 1.2566) * 0.15, i * 1.2566, 0, 0), '#8b929c'));
    // A mark on the tire, so that its turning can be seen.
    const marks = [0, 1, 2, 3].map((i) => dye(at(new THREE.BoxGeometry(wide * 1.01, 0.02, 0.1), 0, Math.cos(i * 1.571) * 0.345, Math.sin(i * 1.571) * 0.345, i * 1.571, 0, 0), '#d9b84a'));
    return { tire: join([dye(tire, rubber), ...marks]), rim: join(rim) };
  };
  const body = join([
    dye(at(soft(1.34, 0.12, 2.75, 0.05), 0, 0.27, 0.05), '#23272d'), dye(at(soft(0.62, 0.16, 0.7, 0.07), 0, 0.5, -0.3), '#1b1e23'), dye(at(soft(0.64, 0.86, 0.17, 0.08), 0, 0.92, -0.66, -0.2), '#1b1e23'),
    dye(at(soft(0.52, 0.5, 0.62, 0.06), 0.02, 0.62, -1.12), '#2d3239'), dye(at(new THREE.TorusGeometry(0.17, 0.026, 8, 20), 0, 1.02, 0.42, -0.95, 0, 0), '#101215'),
    ...[-0.17, 0.17].map((x) => dye(at(soft(0.22, 0.24, 0.86, 0.1), x, 0.54, 0.4, -0.12), '#2a3038')),
  ]);
  const chrome = join([
    dye(bar(0.045, [-0.72, 0.36, 1.36], [-0.62, 0.38, 1.62], [0, 0.4, 1.72], [0.62, 0.38, 1.62], [0.72, 0.36, 1.36]), '#d4d9df'), dye(bar(0.04, [-0.62, 0.42, -1.4], [-0.5, 0.45, -1.62], [0.5, 0.45, -1.62], [0.62, 0.42, -1.4]), '#d4d9df'),
    dye(bar(0.045, [-0.92, 0.42, -0.95], [0.92, 0.42, -0.95]), '#9aa1aa'), dye(bar(0.035, [-0.9, 0.42, 1], [0.9, 0.42, 1]), '#9aa1aa'), dye(bar(0.025, [0, 0.5, 0.95], [0, 1.02, 0.42]), '#9aa1aa'),
    ...[-0.32, 0.32].map((x) => dye(tube([{ at: [x * 0.6, 0.72, -1.1], r: 0.06 }, { at: [x, 0.66, -1.35], r: 0.075 }, { at: [x, 0.68, -1.62], r: 0.09 }, { at: [x, 0.69, -1.8], r: 0.105 }, { at: [x, 0.69, -1.78], r: 0.08 }], 12), '#c9ced6')),
    ...[0, 1, 2, 3].map((i) => dye(at(soft(0.46, 0.035, 0.46, 0.015), 0.02, 0.9 + i * 0.055, -1.12), '#7f8790')), ...[-0.5, 0.5].map((x) => dye(bar(0.03, [x, 0.6, -1.25], [x, 1.42, -1.42]), '#9aa1aa')),
  ]);
  const face = dye(new THREE.SphereGeometry(0.352, 24, 10, Math.PI * 0.16, Math.PI * 0.68, 1.12, 0.62), '#0b1016');
  const limb = dye(new THREE.CapsuleGeometry(0.085, 1, 4, 10), '#ffffff');
  const flame = new THREE.ConeGeometry(0.17, 1, 14, 6, true).rotateX(-Math.PI / 2).translate(0, 0, -0.5);
  const fire = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, uniforms: { uTime: { value: 0 } },
    vertexShader: 'uniform float uTime; varying float vT; varying vec2 vP; void main() { vec3 p = position; vT = -p.z; p.xy *= 1. + .35 * sin(vT * 9. - uTime * 40.); p.xy += vT * .09 * vec2(sin(uTime * 31. + vT * 8.), cos(uTime * 27.)); vP = p.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.); }',
    fragmentShader: 'varying float vT; varying vec2 vP; void main() { float a = pow(1. - vT, 1.4) * smoothstep(0., .06, vT); gl_FragColor = vec4(mix(vec3(.5, 1.7, 6.), vec3(6., 1.7, .22), smoothstep(.08, .5, vT)) * a, 1.); }',
  });
  return { dark, metal, visor, body, chrome, front: wheel(0.34), back: wheel(0.5), face, limb, flame, fire };
}
export type KartParts = ReturnType<typeof kartParts>;

const UP = new THREE.Vector3(0, 1, 0);
const [to, side, elbow] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
/** Places the two halves of an arm so that the hand reaches its point: the elbow goes where both lengths meet. */
function reach([upper, fore]: THREE.Mesh[], shoulder: THREE.Vector3, hand: THREE.Vector3, long: number, out: number): void {
  to.subVectors(hand, shoulder);
  const far = Math.min(to.length(), long * 1.99);
  to.normalize();
  side.set(out, -0.9, -0.15).addScaledVector(to, -(out * to.x - 0.9 * to.y - 0.15 * to.z)).normalize();
  elbow.copy(shoulder).addScaledVector(to, far / 2).addScaledVector(side, Math.sqrt(Math.max(0, long * long - (far * far) / 4)));
  for (const [m, a, b] of [[upper!, shoulder, elbow], [fore!, elbow, hand]] as const) { m.position.addVectors(a, b).multiplyScalar(0.5); m.quaternion.setFromUnitVectors(UP, to.subVectors(b, a).normalize()); }
}

/** Blows that a body remembers. The oldest is forgotten. */
const DENTS = 5;
/** Paint that keeps the blows, the dirt and the water. All karts share one program; each has its own numbers. */
function wornPaint(soil: number) {
  const worn = { uDent: { value: Array.from({ length: DENTS }, () => new THREE.Vector4()) }, uDirt: { value: 0 }, uWet: { value: 0 }, uSoil: { value: new THREE.Color(soil) } };
  const m = varnished(0.38, 1, 0.25);
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, worn);
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>
      uniform vec4 uDent[5]; varying vec3 vBody; varying float vBlow;`).replace('#include <begin_vertex>', `#include <begin_vertex>
      vBody = position; vBlow = 0.;
      // The metal goes in where it was hit, uneven, as something that was bent by hand.
      for (int i = 0; i < 5; i++) { vec4 d = uDent[i]; if (d.w <= 0.) continue; vec3 o = position - d.xyz; float k = exp(-dot(o, o) * 7.); vBlow = max(vBlow, k * d.w);
        transformed += normalize(vec3(0., .55, 0.) - d.xyz) * d.w * k * (.13 + .05 * sin(position.x * 23. + position.z * 19. + position.y * 31.)); }`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
      uniform float uDirt, uWet; uniform vec3 uSoil; varying vec3 vBody; varying float vBlow; float caked;
      float grain(vec3 p) { vec3 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); vec4 h = vec4(0., 57., 113., 170.); float n = dot(i, vec3(1., 57., 113.));
        vec4 a = fract(sin(n + h) * 43758.5453), b = fract(sin(n + 1. + h) * 43758.5453); vec4 x = mix(a, b, f.x); return mix(mix(x.x, x.y, f.y), mix(x.z, x.w, f.y), f.z); }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
      // Thrown by the wheels: more below and behind, in splashes.
      float specks = grain(vBody * 9.) * .6 + grain(vBody * 23.) * .4; float low = smoothstep(1.5, .3, vBody.y) * .75 + smoothstep(.4, -1.5, vBody.z) * .3;
      caked = smoothstep(1.02 - uDirt * low * 1.05, 1.2 - uDirt * low * .8, specks + .28) * step(.01, uDirt);
      diffuseColor.rgb = mix(diffuseColor.rgb, uSoil * (.75 + .5 * specks), caked * .92);
      // Where it was hit the paint is scratched.
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.33, .34, .36), smoothstep(.45, .9, vBlow * (.5 + grain(vBody * vec3(8., 60., 14.)))) * .75);
      diffuseColor.rgb *= 1. - uWet * (.12 + .3 * caked);`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(mix(roughnessFactor, .96, caked), .22, uWet * .75);')
      .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\nmaterial.clearcoat *= 1. - caked * (1. - uWet * .8) * .95; material.clearcoat *= 1. - smoothstep(.4, .9, vBlow) * .6;');
  };
  let next = 0;
  return {
    m,
    set(dirt: number, wet: number): void { worn.uDirt.value = dirt; worn.uWet.value = wet; },
    /** Where it was hit, seen from the kart: +X its left, +Z its front. `deep` from 0 to 1. */
    dent(x: number, y: number, z: number, deep: number): void {
      // Again in the same place: it only gets deeper.
      const old = worn.uDent.value.find((d) => d.w > 0 && (d.x - x) ** 2 + (d.z - z) ** 2 < 0.16);
      if (old) { old.w = Math.min(1, Math.max(old.w, deep) + 0.08); return; }
      worn.uDent.value[next]!.set(x, y, z, deep); next = (next + 1) % DENTS;
    },
  };
}

export function kartModel(color: number, parts: KartParts, soil = 0x8a7a58) {
  const g = new THREE.Group();
  /** Leans and spins apart from its shadow. */
  const body = new THREE.Group();
  /** Everything that hangs from the springs; the wheels stay on the ground. */
  const cabin = new THREE.Group();
  body.add(cabin);
  const main = new THREE.Color(color);
  const deep = main.clone().multiplyScalar(0.45);
  // Car paint: color, and a coat of varnish over it.
  const paint = wornPaint(soil);
  const suit = plain(0.88);
  suit.color.copy(main).lerp(new THREE.Color(0x20242b), 0.55);
  const stripe = (x: number) => (Math.abs(x) < 0.1 ? '#f4f4f0' : main);
  const shell = join([
    // The nose, low in front.
    dye(tube([{ at: [0, 0.4, 1.66], r: 0.1, f: 0.05 }, { at: [0, 0.42, 1.6], r: 0.36, f: 0.09 }, { at: [0, 0.47, 1.35], r: 0.46, f: 0.13 }, { at: [0, 0.57, 0.95], r: 0.4, f: 0.19 }, { at: [0, 0.7, 0.6], r: 0.33, f: 0.17 }, { at: [0, 0.74, 0.52], r: 0.05, f: 0.02 }], 24), stripe),
    // The sides, wider at the back.
    ...[-1, 1].map((s) => dye(tube([{ at: [s * 0.62, 0.42, 0.72], r: 0.03 }, { at: [s * 0.66, 0.43, 0.62], r: 0.16, f: 0.13 }, { at: [s * 0.7, 0.45, 0.1], r: 0.21, f: 0.18 }, { at: [s * 0.68, 0.46, -0.45], r: 0.2, f: 0.17 }, { at: [s * 0.64, 0.47, -0.58], r: 0.04 }], 16), (_, y) => (y < 0.4 ? deep : main))),
    dye(at(soft(1.72, 0.07, 0.42, 0.03), 0, 1.44, -1.44, -0.16), stripe), ...[-0.87, 0.87].map((x) => dye(at(soft(0.045, 0.3, 0.52, 0.02), x, 1.42, -1.44), deep)),
    dye(at(new THREE.SphereGeometry(0.35, 26, 20), 0, 1.72, -0.24), (x, y) => (Math.abs(x) < 0.07 && y > 1.8 ? '#f4f4f0' : y < 1.5 ? deep : main)),
  ]);
  const add = (geometry: THREE.BufferGeometry, material: THREE.Material, cast = true) => { const m = new THREE.Mesh(geometry, material); m.castShadow = cast; cabin.add(m); return m; };
  add(shell, paint.m); add(parts.body, parts.dark); add(parts.chrome, parts.metal, false);
  const chest = add(dye(tube([{ at: [0, 0.55, -0.42], r: 0.05 }, { at: [0, 0.6, -0.42], r: 0.24, f: 0.18 }, { at: [0, 0.95, -0.4], r: 0.27, f: 0.18 }, { at: [0, 1.24, -0.36], r: 0.32, f: 0.17 }, { at: [0, 1.38, -0.32], r: 0.15, f: 0.13 }, { at: [0, 1.5, -0.28], r: 0.1 }], 14), '#ffffff'), suit);
  const face = add(parts.face, parts.visor, false);
  face.position.set(0, 1.72, -0.24);
  const arms = [-1, 1].map((s) => [0, 1].map((i) => { const m = add(parts.limb, i ? parts.dark : suit, false); m.scale.set(1 - i * 0.2, 0.3, 1 - i * 0.2); return { m, s }; }));
  const wheels = [[-0.88, 1, 1], [0.88, 1, 1], [-0.9, -0.95, 0], [0.9, -0.95, 0]].map(([x, z, front]) => {
    // Turns to the sides, and inside it the wheel rolls.
    const hub = new THREE.Group();
    hub.position.set(x!, 0.435, z!);
    const roll = new THREE.Group();
    const { tire, rim } = front ? parts.front : parts.back;
    const t = new THREE.Mesh(tire, parts.dark); t.castShadow = true;
    roll.add(t, new THREE.Mesh(rim, parts.metal));
    hub.add(roll); body.add(hub);
    return { hub, roll, front: front === 1 };
  });
  const flames = [-0.32, 0.32].map((x) => { const f = new THREE.Mesh(parts.flame, parts.fire); f.position.set(x, 0.69, -1.8); f.visible = false; f.renderOrder = 6; cabin.add(f); return f; });
  g.add(contact(2.7, 4, 0.6), body);
  const [shoulder, hand] = [new THREE.Vector3(), new THREE.Vector3()];
  return {
    g, body, flames, paint,
    /** `steer` from -1 (left) to 1, `speed` in meters per second. `stopped`: the wheels at the back are locked by the brake. */
    pose(steer: number, speed: number, dt: number, ride: Ride, stopped = false) {
      for (const [i, w] of wheels.entries()) {
        if (w.front || !stopped) w.roll.rotation.x += (speed * dt) / 0.435;
        if (w.front) w.hub.rotation.y = -steer * 0.42;
        w.hub.position.y = 0.435 + ride.wheel[i]!;
        // With weight on it, a wheel opens a little at the bottom.
        w.hub.rotation.z = (WHEELS[i]![0] > 0 ? -1 : 1) * (ride.load[i]! - 1) * 0.05;
      }
      cabin.position.y = ride.heave; cabin.rotation.x = ride.pitch; cabin.rotation.z = ride.roll;
      // The driver holds on against the turn and the brakes.
      chest.rotation.z = steer * 0.1 - ride.roll * 0.6; chest.rotation.x = -ride.pitch * 0.5;
      face.rotation.y = -steer * 0.3;
      for (const pair of arms) {
        const { s } = pair[0]!;
        // The hands go around with the steering wheel, which is tilted toward the driver.
        const a = (s > 0 ? 0.25 : Math.PI - 0.25) - steer * 0.9;
        hand.set(Math.cos(a) * 0.17, 1.02 + Math.sin(a) * 0.1, 0.42 - Math.sin(a) * 0.14);
        reach(pair.map((p) => p.m), shoulder.set(s * 0.3 - steer * 0.1, 1.2, -0.34), hand, 0.44, s * 0.8);
      }
    },
  };
}
export type KartModel = ReturnType<typeof kartModel>;

/** A box of cut crystal with its prize inside, and the light that it gathers on the road. One is made, and the rest are copies that share it. */
export function boxModel(time: THREE.IUniform<number> = { value: 0 }): THREE.Group {
  const g = new THREE.Group();
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 256;
  const c = canvas.getContext('2d')!;
  const shade = c.createLinearGradient(0, 0, 256, 256); shade.addColorStop(0, '#ffcf3a'); shade.addColorStop(1, '#f08a12');
  c.fillStyle = shade; c.fillRect(0, 0, 256, 256);
  c.font = '900 236px "Avenir Next", "Segoe UI", sans-serif'; c.textAlign = 'center'; c.lineWidth = 20; c.lineJoin = 'round'; c.strokeStyle = '#8a3d00'; c.strokeText('?', 128, 212); c.fillStyle = '#fffdf2'; c.fillText('?', 128, 212);
  const map = new THREE.CanvasTexture(canvas); map.colorSpace = THREE.SRGBColorSpace;
  const core = new THREE.Mesh(new RoundedBoxGeometry(1.2, 1.2, 1.2, 3, 0.12), picture(map, 0.22, 0.6));
  core.castShadow = true;
  // The corners are cut, and each cut shines on its own.
  const glass = new THREE.Mesh(new RoundedBoxGeometry(1.62, 1.62, 1.62, 1, 0.3), new THREE.MeshPhysicalMaterial({ color: 0xbfeaff, roughness: 0.04, metalness: 0.1, clearcoat: 1, clearcoatRoughness: 0.03, iridescence: 1, iridescenceIOR: 1.5, transparent: true, opacity: 0.24, depthWrite: false, flatShading: true }));
  glass.renderOrder = 3;
  const turning = new THREE.Group();
  turning.position.y = 1.3; turning.add(core, glass);
  const pool = new THREE.Mesh(new THREE.PlaneGeometry(4.4, 4.4).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { uTime: time },
    vertexShader: 'varying vec2 vAt; void main() { vAt = uv * 2. - 1.; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
    fragmentShader: `uniform float uTime; varying vec2 vAt; ${CAUSTICS} void main() { float r = length(vAt); float c = caustics(mod(vAt * 2.4 + 3.1, 6.28318) - 250., uTime * .6 + 23.); gl_FragColor = vec4((vec3(1., .62, .2) * smoothstep(.9, .2, r) + vec3(.25, .6, 1.) * smoothstep(.3, .9, r)) * c * smoothstep(1., .25, r) * 1.5, 1.); }`,
  }));
  pool.position.y = 0.04; pool.renderOrder = 2;
  g.add(turning, contact(2.2, 2.2, 0.35), pool);
  return g;
}
export function trapModel(): THREE.Group {
  const g = new THREE.Group();
  // Half an avocado, face up, with its stone.
  const pear = (k: number, y: number): [number, number][] => [[0, y], [0.42 * k, y + 0.06], [0.7 * k, y + 0.3], [0.72 * k, y + 0.42]];
  const skin = new THREE.Mesh(dye(lathe(pear(1, 0), 28).scale(1, 1, 1.35), '#23391a'), varnished(0.55, 0.3));
  const flesh = new THREE.Mesh(dye(new THREE.CircleGeometry(0.72, 32, 0, 7).rotateX(-Math.PI / 2).scale(1, 1, 1.35), (x, _, z) => new THREE.Color('#e9e08c').lerp(new THREE.Color('#9cc04a'), Math.hypot(x, z / 1.35) / 0.72)), varnished(0.35, 0.6));
  flesh.position.y = 0.42;
  const seed = new THREE.Mesh(dye(new THREE.SphereGeometry(0.31, 20, 16), '#6b3a1a'), varnished(0.3));
  seed.position.set(0, 0.45, 0.16);
  for (const m of [skin, flesh, seed]) m.castShadow = true;
  g.add(skin, flesh, seed, contact(2, 2.4, 0.5));
  return g;
}
/** A cream pie that flies. */
export function pieModel(cream: number | string = '#fff6e6'): THREE.Group {
  const g = new THREE.Group();
  const cake = new THREE.Mesh(join([dye(lathe([[0, 0], [0.62, 0.04], [0.86, 0.3], [0.8, 0.34], [0, 0.34]], 24), '#d99a4e'), dye(new THREE.SphereGeometry(0.74, 20, 12).scale(1, 0.45, 1).translate(0, 0.36, 0), cream), dye(new THREE.SphereGeometry(0.2, 14, 10).translate(0, 0.78, 0), '#e8203a')]), varnished(0.4));
  cake.position.y = 0.9; cake.castShadow = true;
  g.add(cake, contact(1.8, 1.8, 0.4));
  return g;
}
/** A water balloon, and where it is going to fall. */
export function balloonModel(reach: number, color = 0x38a8ff): { g: THREE.Group; ball: THREE.Mesh } {
  const g = new THREE.Group();
  const ball = new THREE.Mesh(dye(new THREE.SphereGeometry(0.85, 22, 16).scale(1, 1.12, 1), color), varnished(0.12));
  ball.castShadow = true;
  const ring = new THREE.Mesh(new THREE.RingGeometry(reach - 0.45, reach, 48).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.8, depthWrite: false }));
  ring.position.y = 0.07; ring.renderOrder = 3;
  g.add(ball, ring);
  return { g, ball };
}
export function topModel(): THREE.Group {
  const g = new THREE.Group();
  const wood = varnished(0.3);
  const m = new THREE.Mesh(join([dye(lathe([[0, 0.05], [0.07, 0.2], [0.3, 0.55], [0.66, 0.95], [0.78, 1.2], [0.7, 1.4], [0.35, 1.52], [0.1, 1.56], [0.09, 1.95], [0, 1.97]]), (x, y, z) => (y > 1.53 ? '#7a4d24' : y > 0.98 && y < 1.3 ? (Math.floor((Math.atan2(z, x) / Math.PI) * 4 + 8) % 2 ? '#f6c12d' : '#1c8f56') : '#d3342a'))]), wood);
  m.castShadow = true;
  g.add(m, contact(1.8, 1.8, 0.45));
  return g;
}
