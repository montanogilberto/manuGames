import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import type { Options } from '../../shared/arcade/protocol.ts';
import { ARENAS, FOES, PULSE, STOMP } from '../../shared/arcade/robots.ts';
import { arenaWorld, domes, settingOf, type Domes } from './arenaWorld.ts';
import { at, dye, join, tube, varnished } from './gfx/shapes.ts';
import { GIFTS, type Gift } from '../../shared/arcade/robots.ts';
import { crystal } from './gfx/water.ts';
import type { Paint } from './looks.ts';
import { contact, label, type Stage } from './scene.ts';
import type { Fill } from './warm.ts';

/** The robots of roboGMO, their foes, and the light of their weapons. Everything faces +Z and stands on y = 0. */

export const COLORS = [0xe63b32, 0x2f7de1, 0xf2b81f, 0x20b26b];
const GREY = '#59636e';
const DARK = '#262c33';
const LIGHT = '#dfe5ea';
const box = (w: number, h: number, d: number, r = 0.08) => new RoundedBoxGeometry(w, h, d, 2, r);
const rod = (r0: number, r1: number, long: number, sides = 14) => new THREE.CylinderGeometry(r1, r0, long, sides);
const bare = (g: THREE.BufferGeometry) => { g.deleteAttribute('uv'); return g; };
const build = (parts: THREE.BufferGeometry[]) => join(parts.map(bare));
const both = (make: (s: -1 | 1) => THREE.BufferGeometry[]) => ([-1, 1] as const).flatMap(make);
/** What gives light by itself. More than 1 glows. */
const glowing = (color: THREE.ColorRepresentation, power: number) => new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(power), side: THREE.DoubleSide });

/** Hips, knees and feet that walk where the robot goes, whatever the torso looks at. */
function legs(material: THREE.Material, thighShape: THREE.BufferGeometry, shinShape: THREE.BufferGeometry, wide: number, high: number, knee: number) {
  const g = new THREE.Group();
  g.position.y = high;
  const pair = ([-1, 1] as const).map((s) => {
    const thigh = new THREE.Mesh(thighShape, material);
    const shin = new THREE.Mesh(shinShape, material);
    thigh.position.x = s * wide; shin.position.y = -knee; thigh.castShadow = shin.castShadow = true;
    thigh.add(shin); g.add(thigh);
    return { thigh, shin, s };
  });
  return {
    g,
    /** `phase` in radians, `much` from 0 (still) to 1 (running). */
    pose(phase: number, much: number, bend: number) {
      for (const { thigh, shin, s } of pair) {
        const swing = Math.sin(phase + (s > 0 ? Math.PI : 0));
        const up = Math.max(0, Math.cos(phase + (s > 0 ? Math.PI : 0)));
        thigh.rotation.x = -bend - swing * 0.62 * much - up * 0.25 * much; shin.rotation.x = bend * 2 + up * 0.95 * much;
      }
    },
  };
}

export function robotModel(seat: number, paint: Paint | null) {
  const main = new THREE.Color(paint?.main ?? COLORS[seat % COLORS.length]!);
  const second = new THREE.Color(paint?.second ?? 0xf3f1ea);
  const g = new THREE.Group();
  const skin = varnished(0.36, 1, 0.25);
  const torso = new THREE.Group();
  torso.position.y = 0.98;
  const body = new THREE.Mesh(build([
    dye(box(0.62, 0.3, 0.5, 0.1).translate(0, 0.05, 0), DARK), dye(rod(0.2, 0.24, 0.22).translate(0, 0.24, 0), GREY),
    dye(tube([{ at: [0, 0.3, 0], r: 0.01 }, { at: [0, 0.31, 0], r: 0.34, f: 0.28 }, { at: [0, 0.52, 0.02], r: 0.52, f: 0.4 }, { at: [0, 0.78, 0.02], r: 0.56, f: 0.42 }, { at: [0, 0.94, 0], r: 0.4, f: 0.32 }, { at: [0, 0.98, 0], r: 0.01 }], 18), (x, y, z) => (Math.abs(x) < 0.1 && z > 0 ? second : y > 0.9 || y < 0.36 ? DARK : main)),
    // Backpack with its two exhausts.
    dye(box(0.6, 0.5, 0.26, 0.08).translate(0, 0.66, -0.44), GREY), ...both((s) => [dye(rod(0.07, 0.11, 0.24).translate(s * 0.17, 0.32, -0.46), DARK), dye(rod(0.015, 0.012, 0.5, 6).translate(s * 0.24, 1.1, -0.46), DARK)]),
    // Shoulders and arms: the right one is a cannon.
    ...both((s) => [dye(new THREE.SphereGeometry(0.25, 16, 10).scale(0.9, 1, 1).translate(s * 0.68, 0.8, 0), main), dye(new THREE.TorusGeometry(0.17, 0.035, 6, 18).rotateY(Math.PI / 2).translate(s * 0.86, 0.8, 0), second)]),
    dye(at(rod(0.11, 0.13, 0.4), -0.76, 0.56, 0.08, 0.35), GREY), dye(at(box(0.24, 0.24, 0.46, 0.06), -0.76, 0.4, 0.34, 0.1), main), dye(box(0.2, 0.18, 0.16, 0.05).translate(-0.74, 0.38, 0.62), DARK),
    dye(at(rod(0.12, 0.13, 0.3), 0.76, 0.6, 0.06, 0.5), GREY), dye(at(rod(0.19, 0.21, 0.5, 18), 0.76, 0.5, 0.34, Math.PI / 2), main), dye(at(rod(0.12, 0.13, 0.5, 18), 0.76, 0.5, 0.78, Math.PI / 2), DARK), ...[0.66, 0.82, 0.98].map((z) => dye(new THREE.TorusGeometry(0.145, 0.03, 6, 18).translate(0.76, 0.5, z), LIGHT)),
    // Head.
    dye(rod(0.12, 0.12, 0.14).translate(0, 1.02, 0), GREY), dye(box(0.56, 0.42, 0.5, 0.15).translate(0, 1.28, 0.02), main), dye(box(0.46, 0.2, 0.1, 0.05).translate(0, 1.28, 0.25), DARK), dye(box(0.12, 0.08, 0.5, 0.03).translate(0, 1.5, 0), second), ...both((s) => [dye(rod(0.09, 0.09, 0.08).rotateZ(Math.PI / 2).translate(s * 0.3, 1.27, 0), LIGHT)]),
  ]), skin);
  body.castShadow = true;
  const eyes = new THREE.Mesh(build([...both((s) => [box(0.14, 0.09, 0.05, 0.02).translate(s * 0.11, 1.28, 0.3)]), new THREE.CircleGeometry(0.1, 16).translate(0.76, 0.5, 1.035), box(0.12, 0.12, 0.04, 0.02).translate(0, 0.66, 0.44), ...both((s) => [new THREE.SphereGeometry(0.035, 8, 6).translate(s * 0.24, 1.36, -0.46)])].map((p) => dye(p, '#fff'))), glowing(0x7ff0ff, 3.4));
  torso.add(body, eyes);
  const under = legs(skin, build([dye(new THREE.SphereGeometry(0.15, 12, 8), DARK), dye(box(0.22, 0.42, 0.26, 0.07).translate(0, -0.21, 0), main)]), build([dye(rod(0.1, 0.1, 0.24).rotateZ(Math.PI / 2), DARK), dye(box(0.2, 0.36, 0.22, 0.06).translate(0, -0.2, 0), GREY), dye(box(0.3, 0.16, 0.5, 0.06).translate(0, -0.42, 0.08), second)]), 0.24, 0.92, 0.44);
  // The bubble that protects whoever has just come back.
  const bubble = new THREE.Mesh(new THREE.SphereGeometry(1.45, 28, 18), rimMaterial(new THREE.Color(0.35, 0.9, 1)));
  bubble.position.y = 1.1; bubble.visible = false; bubble.renderOrder = 4;
  g.add(torso, under.g, bubble);
  const shade = contact(2.3, 2.3, 0.5);
  const lit = eyes.material.color.clone();
  let [phase, much, fallen, flash, kick, heading] = [seat, 0, 0, 0, 0, 0];
  return {
    g, shade, main,
    /** The end of the cannon, for its light. */
    muzzle: (a: number, x: number, z: number): [number, number, number] => [x + Math.sin(a) * 1.05 + Math.cos(a) * 0.76, 1.45, z + Math.cos(a) * 1.05 - Math.sin(a) * 0.76],
    pose({ x, z, a, vx, vz, down, dash, fire, hit, shield, joy, now, dt }: { x: number; z: number; a: number; vx: number; vz: number; down: boolean; dash: boolean; fire: boolean; hit: boolean; shield: boolean; joy: boolean; now: number; dt: number }) {
      const k = (rate: number) => 1 - Math.exp(-rate * dt);
      const speed = Math.hypot(vx, vz);
      much += ((dash || down ? 0 : Math.min(1, speed / 6)) - much) * k(12);
      fallen += ((down ? 1 : 0) - fallen) * k(down ? 9 : 5);
      flash = hit ? 1 : flash * Math.exp(-14 * dt); kick = fire ? 1 : kick * Math.exp(-16 * dt);
      // The legs go toward the movement, or backwards when it goes away from where it looks.
      if (speed > 0.6) { let to = Math.atan2(vx, vz); if (Math.cos(to - a) < -0.2) to += Math.PI; heading += Math.atan2(Math.sin(to - heading), Math.cos(to - heading)) * k(12); } else heading += Math.atan2(Math.sin(a - heading), Math.cos(a - heading)) * k(4);
      phase += dt * (3 + speed * 1.5) * (Math.cos(Math.atan2(vx, vz) - heading) < 0 ? -1 : 1);
      g.position.set(x, 0, z); shade.position.set(x, 0.03, z);
      const bob = Math.abs(Math.sin(phase)) * 0.07 * much + Math.sin(now / 420 + seat) * 0.012;
      const hop = joy ? Math.abs(Math.sin(now / 170 + seat)) * 0.5 : 0;
      under.g.rotation.y = heading; under.g.position.y = 0.92 - fallen * 0.5 - (dash ? 0.18 : 0) + hop; under.pose(phase, much, 0.16 + fallen * 1.15 + (dash ? 0.5 : 0));
      // It leans with the run, and hangs its head when it is out.
      const [ahead, side] = [vx * Math.sin(a) + vz * Math.cos(a), vx * Math.cos(a) - vz * Math.sin(a)];
      torso.position.y = 0.98 + bob - fallen * 0.52 - (dash ? 0.16 : 0) + hop;
      torso.rotation.set(ahead * 0.014 - kick * 0.05 + fallen * 0.75, a, -side * 0.014 + fallen * 0.18, 'YXZ');
      skin.emissive.setScalar(1); skin.emissiveIntensity = flash * 0.2;
      eyes.material.color.copy(lit).multiplyScalar(down ? (Math.sin(now / 60) > 0.7 ? 0.25 : 0.03) : 1 + kick * 0.6);
      bubble.visible = shield; bubble.rotation.y = now / 900;
    },
  };
}
export type RobotModel = ReturnType<typeof robotModel>;

/** Light only at the edges, as on a soap bubble, with a net that moves. */
function rimMaterial(color: THREE.Color): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, uniforms: { uTint: { value: new THREE.Vector3(color.r, color.g, color.b) }, uPower: { value: 1 } },
    vertexShader: 'varying vec3 vN, vEye, vP; void main() { vP = position; vN = normalize(mat3(modelMatrix) * normal); vec4 w = modelMatrix * vec4(position, 1.); vEye = normalize(cameraPosition - w.xyz); gl_Position = projectionMatrix * viewMatrix * w; }',
    fragmentShader: `uniform vec3 uTint; uniform float uPower; varying vec3 vN, vEye, vP; void main() { float rim = pow(1. - abs(dot(normalize(vN), normalize(vEye))), 2.6); vec3 q = abs(fract(normalize(vP) * 6.) - .5); float net = smoothstep(.44, .5, max(q.x, max(q.y, q.z)));
      gl_FragColor = vec4(uTint * (rim * 1.7 + net * .22 + .03) * uPower, 1.); }`,
  });
}

/** The last foe: four times a robot, with two hammers for arms. */
export function colossusModel() {
  const g = new THREE.Group();
  const skin = varnished(0.42, 0.7, 0.4);
  const [red, iron, bone] = ['#a3262b', '#3c434c', '#d9cdb4'];
  const torso = new THREE.Group();
  torso.position.y = 2.5;
  const body = new THREE.Mesh(build([
    dye(box(1.9, 0.8, 1.5, 0.25).translate(0, 0, 0), iron), dye(rod(0.7, 0.8, 0.5, 20).translate(0, 0.55, 0), DARK),
    dye(tube([{ at: [0, 0.7, 0], r: 0.01 }, { at: [0, 0.72, 0], r: 1.2, f: 0.95 }, { at: [0, 1.4, 0.05], r: 1.75, f: 1.25 }, { at: [0, 2.2, 0], r: 1.6, f: 1.15 }, { at: [0, 2.55, -0.05], r: 0.95, f: 0.8 }, { at: [0, 2.6, -0.05], r: 0.01 }], 22), (_, y, z) => (y > 2.35 || y < 0.85 ? iron : z > 0.9 && y > 1.2 && y < 1.75 ? DARK : red)),
    dye(box(1.9, 1.4, 0.7, 0.2).translate(0, 1.6, -1.25), iron), ...both((s) => [dye(at(rod(0.2, 0.26, 1.3), s * 0.62, 2.6, -1.35, -0.25), DARK), dye(new THREE.SphereGeometry(0.72, 20, 14).translate(s * 1.9, 2.05, 0), red), dye(at(new THREE.ConeGeometry(0.2, 0.7, 10), s * 2.1, 2.9, 0, 0, 0, -s * 0.35), bone)]),
    dye(box(1.15, 0.8, 1, 0.24).translate(0, 2.9, 0.35), iron), dye(box(1.2, 0.2, 1.05, 0.08).translate(0, 3.22, 0.36), red), ...both((s) => [dye(at(new THREE.ConeGeometry(0.13, 0.8, 10), s * 0.62, 3.4, 0.2, 0, 0, -s * 0.6), bone)]),
  ]), skin);
  body.castShadow = true;
  const eyes = new THREE.Mesh(build([...both((s) => [at(box(0.34, 0.14, 0.06, 0.03), s * 0.26, 2.94, 0.87, 0, 0, s * 0.3)]), new THREE.CircleGeometry(0.42, 24).translate(0, 1.5, 1.34)].map((p) => dye(p, '#fff'))), glowing(0xff5a2a, 4));
  torso.add(body, eyes);
  const armShape = build([dye(tube([{ at: [0, 0, 0], r: 0.34 }, { at: [0, -0.9, 0.1], r: 0.28 }], 12), DARK), dye(box(0.9, 1.1, 0.95, 0.2).translate(0, -1.4, 0.2), red), dye(box(1.02, 0.5, 1.08, 0.12).translate(0, -1.95, 0.22), iron)]);
  const arms = ([-1, 1] as const).map((s) => { const m = new THREE.Mesh(armShape, skin); m.position.set(s * 2.1, 2, 0); m.castShadow = true; torso.add(m); return m; });
  const under = legs(skin, build([dye(new THREE.SphereGeometry(0.45, 14, 10), DARK), dye(box(0.7, 1.1, 0.8, 0.18).translate(0, -0.5, 0), red)]), build([dye(rod(0.32, 0.32, 0.8).rotateZ(Math.PI / 2), DARK), dye(box(0.72, 0.9, 0.8, 0.15).translate(0, -0.5, 0), iron), dye(box(1, 0.4, 1.5, 0.12).translate(0, -1.06, 0.2), DARK)]), 0.72, 2.3, 1.05);
  g.add(torso, under.g);
  const shade = contact(6.4, 6.4, 0.55);
  let [phase, raise, flash] = [0, 0, 0];
  return {
    g, shade,
    pose({ x, z, a, speed, stomp, hit, angry, born, now, dt }: { x: number; z: number; a: number; speed: number; stomp: boolean; hit: boolean; angry: boolean; born: boolean; now: number; dt: number }) {
      const k = (rate: number) => 1 - Math.exp(-rate * dt);
      phase += dt * (1.2 + speed * 1.1); raise += ((stomp ? 1 : 0) - raise) * k(stomp ? 5 : 22); flash = hit ? 1 : flash * Math.exp(-14 * dt);
      const shake = angry ? Math.sin(now / 24) * 0.02 : 0;
      g.position.set(x + shake, born ? -0.4 : 0, z); shade.position.set(x, 0.03, z); g.rotation.y = a;
      const much = Math.min(1, speed / 2);
      under.pose(phase, much * 0.55, 0.12 + raise * 0.15);
      torso.position.y = 2.5 + Math.abs(Math.sin(phase)) * 0.12 * much - raise * 0.1; torso.rotation.set(0.06 - raise * 0.16, Math.sin(phase) * 0.07 * much, 0);
      arms.forEach((m, i) => { m.rotation.set(-raise * 2.7 + Math.sin(phase + i * Math.PI) * 0.3 * much, 0, (i ? 1 : -1) * (0.12 + raise * 0.16)); });
      skin.emissive.setRGB(1, angry ? 0.35 : 0.9, angry ? 0.2 : 0.8); skin.emissiveIntensity = flash * 0.06 + (angry ? 0.03 + 0.025 * Math.sin(now / 130) : 0);
      eyes.material.color.setRGB(4, stomp ? 3.4 : 1, stomp ? 2 : 0.35).multiplyScalar(angry ? 1.4 : 1);
    },
  };
}

const [M, Q, P, S, E, C] = [new THREE.Matrix4(), new THREE.Quaternion(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Euler(), new THREE.Color()];
/** Many of the same thing in one draw. Call `add` for each one and `done` at the end. */
function crowd(shape: THREE.BufferGeometry, material: THREE.Material, most: number, shadow = false) {
  const mesh = new THREE.InstancedMesh(shape, material, most);
  mesh.setColorAt(0, C.set(0xffffff));
  mesh.count = 0; mesh.castShadow = shadow; mesh.frustumCulled = false;
  let n = 0;
  return {
    mesh,
    add(x: number, y: number, z: number, rx: number, ry: number, rz: number, sx: number, sy = sx, sz = sx, color: THREE.Color | null = null) {
      if (n >= most) return;
      mesh.setMatrixAt(n, M.compose(P.set(x, y, z), Q.setFromEuler(E.set(rx, ry, rz, 'YXZ')), S.set(sx, sy, sz)));
      mesh.setColorAt(n++, color ?? C.setRGB(1, 1, 1));
    },
    done() { mesh.count = n; mesh.visible = n > 0; n = 0; mesh.instanceMatrix.needsUpdate = true; mesh.instanceColor!.needsUpdate = true; },
  };
}
/** Round marks on the floor: shadows of the foes, and where the colossus is going to hit. */
const marks = (dark: boolean) => new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, blending: dark ? THREE.NormalBlending : THREE.AdditiveBlending,
  vertexShader: 'varying vec2 vAt; void main() { vAt = uv * 2. - 1.; vec4 p = vec4(position, 1.);\n#ifdef USE_INSTANCING\n p = instanceMatrix * p;\n#endif\n gl_Position = projectionMatrix * modelViewMatrix * p; }',
  fragmentShader: 'varying vec2 vAt; void main() { gl_FragColor = vec4(vec3(0.), .5 * smoothstep(1., .15, length(vAt))); }',
});
const disc = () => new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);

export interface Piece { x: number; y: number; z: number; vx: number; vy: number; vz: number; turn: number; size: number; life: number; color: THREE.Color }
export type Machines = ReturnType<typeof machines>;
/** Everything that comes and goes: foes, shots, pieces, gifts and domes. All of it exists from the start, so that nothing is compiled while playing. */
export function machines(stage: Stage, air: Domes) {
  const g = new THREE.Group();
  const skin = varnished(0.4, 0.8, 0.35);
  const own = (c: ReturnType<typeof crowd>) => { g.add(c.mesh); return c; };
  // The runner: a crab with a saw around it.
  const [orange, plum] = ['#e8791f', '#7440b8'];
  const runner = own(crowd(build([
    dye(new THREE.SphereGeometry(0.62, 20, 12).scale(1, 0.72, 1.05).translate(0, 0.62, 0), (_, y, z) => (y < 0.5 ? DARK : Math.abs(z) < 0.12 ? LIGHT : orange)), dye(box(0.7, 0.2, 0.2, 0.06).translate(0, 0.68, 0.56), DARK),
    ...both((s) => [-0.4, 0, 0.4].map((z) => dye(tube([{ at: [s * 0.42, 0.5, z], r: 0.09 }, { at: [s * 0.85, 0.62, z * 1.3], r: 0.07 }, { at: [s * 1.02, 0.02, z * 1.5], r: 0.03 }], 7), GREY))),
    ...both((s) => [dye(at(new THREE.ConeGeometry(0.09, 0.4, 8), s * 0.28, 1.08, -0.1, -0.3, 0, -s * 0.3), LIGHT)]),
  ]), skin, 24, true));
  const saw = own(crowd(build([dye(new THREE.TorusGeometry(0.84, 0.045, 6, 32).rotateX(Math.PI / 2), GREY), ...Array.from({ length: 10 }, (_, i) => dye(at(new THREE.ConeGeometry(0.1, 0.26, 4).rotateZ(-Math.PI / 2).translate(0.95, 0, 0), 0, 0, 0, 0, (i / 10) * Math.PI * 2, 0), LIGHT))]), skin, 24, true));
  // The shooter: three legs under a turret.
  const tripod = own(crowd(build([dye(rod(0.42, 0.3, 0.3, 16).translate(0, 0.86, 0), DARK), ...[0, 1, 2].flatMap((i) => { const a = (i / 3) * Math.PI * 2; const [c, s] = [Math.cos(a), Math.sin(a)]; return [dye(tube([{ at: [c * 0.3, 0.85, s * 0.3], r: 0.12 }, { at: [c * 0.8, 0.98, s * 0.8], r: 0.1 }, { at: [c * 1.02, 0.05, s * 1.02], r: 0.06 }], 8), GREY), dye(rod(0.17, 0.12, 0.1).translate(c * 1.02, 0.05, s * 1.02), DARK)]; })]), skin, 16, true));
  const turret = own(crowd(build([
    dye(new THREE.SphereGeometry(0.6, 20, 14).scale(1, 0.85, 1).translate(0, 1.42, 0), (x, y) => (y < 1.22 ? DARK : Math.abs(x) < 0.1 ? LIGHT : plum)), dye(at(rod(0.15, 0.13, 0.9, 14), 0, 1.35, 0.72, Math.PI / 2), DARK), dye(new THREE.TorusGeometry(0.17, 0.045, 6, 18).translate(0, 1.35, 1.14), LIGHT), dye(box(0.5, 0.36, 0.36, 0.08).translate(0, 1.46, -0.58), GREY), dye(rod(0.02, 0.015, 0.6, 6).translate(0.2, 2, -0.5), DARK),
  ]), skin, 16, true));
  const plainGlow = () => new THREE.MeshBasicMaterial({ color: 0xffffff });
  const eye = own(crowd(new THREE.SphereGeometry(0.1, 10, 8), plainGlow(), 64));
  const laser = own(crowd(new THREE.BoxGeometry(0.05, 0.03, 1).translate(0, 0, 0.5), new THREE.MeshBasicMaterial({ transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }), 16));
  const bolt = own(crowd(new THREE.SphereGeometry(0.17, 10, 8).scale(1, 1, 3.4), plainGlow(), 130));
  const orb = own(crowd(new THREE.SphereGeometry(0.27, 14, 10), plainGlow(), 110));
  const scrap = own(crowd(box(1, 0.6, 0.8, 0.12), new THREE.MeshStandardMaterial({ roughness: 0.45, metalness: 0.5 }), 110, true));
  const dark = own(crowd(disc(), marks(true), 24));
  // Where the colossus is about to hit: it fills up.
  const warn = new THREE.Mesh(disc(), new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { uK: { value: 0 } }, vertexShader: 'varying vec2 vAt; void main() { vAt = uv * 2. - 1.; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }', fragmentShader: 'uniform float uK; varying vec2 vAt; void main() { float r = length(vAt); if (r > 1.) discard; float a = smoothstep(.93, .97, r) + step(r, uK) * (.18 + .3 * smoothstep(uK - .12, uK, r)); gl_FragColor = vec4(vec3(1.6, .28, .08) * a, 1.); }' }));
  warn.scale.setScalar(STOMP * 2); warn.position.y = 0.05; warn.visible = false; warn.renderOrder = 3;
  g.add(warn);
  const boss = colossusModel();
  boss.g.visible = boss.shade.visible = false;
  g.add(boss.g, boss.shade);
  const waves = air.at.map(() => { const m = new THREE.Mesh(new THREE.SphereGeometry(1, 40, 20, 0, Math.PI * 2, 0, Math.PI / 2), rimMaterial(C.set(0xffffff))); m.visible = false; m.renderOrder = 4; g.add(m); return { m, age: 9, far: PULSE }; });
  const gifts = Object.values(GIFTS).map(({ color }) => Array.from({ length: 4 }, () => { const c = crystal(stage, { size: 0.62, high: 1.15, color }); c.g.visible = false; g.add(c.g); return c; }));
  const pieces: Piece[] = [];
  const hot = new THREE.Color();
  let next = 0;
  return {
    g, boss, bolt, orb, pieces,
    foe(kind: 0 | 1, id: number, x: number, z: number, a: number, speed: number, life: number, flags: number, now: number, grow: number) {
      const flash = flags & 16 ? hot.setRGB(0.5, 1.3, 2.2) : flags & 4 ? hot.setRGB(2, 1.9, 1.8) : life < 0.5 ? hot.setRGB(1, 0.62, 0.55) : null;
      const bob = Math.sin(now / 90 + id * 1.7) * 0.05 * Math.min(1, speed / 3);
      dark.add(x, 0.035, z, 0, 0, 0, 2.6 * grow);
      const fierce = flags & 1 ? 9 : 3.4;
      if (kind === 0) {
        runner.add(x, bob * grow, z, bob * 0.9, a, Math.sin(now / 70 + id) * 0.06 * Math.min(1, speed / 3), grow, grow, grow, flash);
        saw.add(x, (0.42 + bob) * grow, z, 0, now / 90 + id, 0, grow, grow, grow, flash);
        for (const s of [-1, 1]) eye.add(x + Math.sin(a) * 0.66 * grow + Math.cos(a) * s * 0.17, (0.7 + bob) * grow, z + Math.cos(a) * 0.66 * grow - Math.sin(a) * s * 0.17, 0, 0, 0, grow, grow, grow, C.setRGB(4, 0.55, 0.2));
      } else {
        tripod.add(x, 0, z, 0, id + now / 1600, 0, grow, grow, grow, flash);
        turret.add(x, bob * grow, z, 0, a, 0, grow, grow, grow, flash);
        eye.add(x + Math.sin(a) * 1.2 * grow, 1.35 * grow, z + Math.cos(a) * 1.2 * grow, 0, 0, 0, grow * (flags & 1 ? 1.9 : 1), undefined, undefined, C.setRGB(fierce, 0.35 * fierce * 0.4, fierce * 0.75));
        eye.add(x + Math.sin(a) * 0.5 * grow, 1.72 * grow, z + Math.cos(a) * 0.5 * grow, 0, 0, 0, grow * 1.2, undefined, undefined, C.setRGB(3.2, 0.6, 2.6));
        if (flags & 1) laser.add(x + Math.sin(a) * 1.3, 1.35, z + Math.cos(a) * 1.3, 0, a, 0, 1, 1, 15, C.setRGB(1.1, 0.12, 0.7));
      }
    },
    /** A ring of energy from a robot, or from the colossus. */
    dome(x: number, z: number, color: THREE.Color, far = PULSE) {
      const i = next++ % waves.length;
      const w = waves[i]!;
      w.age = 0; w.far = far; w.m.position.set(x, 0, z);
      const { uTint } = (w.m.material as THREE.ShaderMaterial).uniforms;
      (uTint!.value as THREE.Vector3).set(color.r, color.g, color.b).multiplyScalar(1.5).addScalar(0.15);
      air.color[i]!.set(color.r, color.g, color.b); air.at[i]!.set(x, z, 0, 0);
    },
    /** Comes apart: cartoon pieces that jump, roll and disappear. */
    burst(x: number, y: number, z: number, count: number, power: number, colors: readonly THREE.ColorRepresentation[], size = 0.26) {
      for (let i = 0; i < count; i++) {
        const [a, v] = [Math.random() * Math.PI * 2, power * (0.4 + Math.random() * 0.8)];
        if (pieces.length >= 110) pieces.shift();
        pieces.push({ x, y: y + Math.random() * 0.6, z, vx: Math.cos(a) * v, vz: Math.sin(a) * v, vy: 3 + Math.random() * power, turn: Math.random() * 6, size: size * (0.5 + Math.random()), life: 1.5 + Math.random(), color: new THREE.Color(colors[i % colors.length]) });
      }
    },
    gifts(all: readonly (readonly [number, number, Gift])[], now: number) {
      const used = gifts.map(() => 0);
      for (const [x, z, kind] of all) { const c = gifts[kind]![used[kind]!++]; if (c) { c.g.visible = true; c.g.position.set(x, 0, z); c.move(now); } }
      gifts.forEach((list, kind) => list.forEach((c, i) => { if (i >= used[kind]!) c.g.visible = false; }));
    },
    warn(x: number, z: number, k: number) { warn.visible = k > 0; if (k > 0) { warn.position.set(x, 0.05, z); warn.material.uniforms.uK!.value = Math.min(1, k); } },
    /** After everything of this frame has been placed. */
    done(dt: number) {
      for (const p of pieces) {
        p.life -= dt; p.vy -= 16 * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
        if (p.y < p.size * 0.35) { p.y = p.size * 0.35; p.vy = Math.abs(p.vy) * 0.38; p.vx *= 0.7; p.vz *= 0.7; }
        p.turn += dt * Math.hypot(p.vx, p.vy, p.vz) * 1.3;
        scrap.add(p.x, p.y, p.z, p.turn, p.turn * 0.7, 0, p.size * Math.min(1, Math.max(0, p.life) * 3), undefined, undefined, p.color);
      }
      for (let i = pieces.length - 1; i >= 0; i--) if (pieces[i]!.life <= 0) pieces.splice(i, 1);
      for (const [i, w] of waves.entries()) {
        w.age += dt;
        const k = Math.min(1, w.age / 0.42);
        w.m.visible = w.age < 0.6;
        const [r, power] = [w.far * (1 - (1 - k) ** 2.4), Math.max(0, 1 - w.age / 0.6)];
        w.m.scale.set(r, r * 0.62, r); (w.m.material as THREE.ShaderMaterial).uniforms.uPower!.value = power;
        air.at[i]!.z = r; air.at[i]!.w = w.m.visible ? power * 0.26 : 0;
      }
      for (const c of [runner, saw, tripod, turret, eye, laser, bolt, orb, scrap, dark]) c.done();
    },
  };
}
/** Meters to the side of each kind of foe, for the shots that this page draws by itself. */
export const wideOf = (kind: 0 | 1 | 2) => FOES[kind].r + 0.35;

export const fill = (options: Options): Fill => {
  const id = Object.hasOwn(ARENAS, options.arena ?? '') ? options.arena! : 'isla';
  const air = domes();
  return {
    setting: settingOf(id, air),
    add: (stage) => {
      const m = robotModel(0, null);
      const all = machines(stage, air);
      m.pose({ x: 4, z: 6, a: 0, vx: 0, vz: 0, down: false, dash: false, fire: false, hit: false, shield: true, joy: false, now: 0, dt: 1 });
      all.foe(0, 1, 2, 3, 0, 0, 1, 0, 0, 1); all.foe(1, 2, 6, 3, 0, 0, 1, 1, 0, 1);
      all.boss.g.visible = all.boss.shade.visible = true; all.boss.pose({ x: 0, z: -9, a: 0, speed: 0, stomp: false, hit: false, angry: false, born: false, now: 0, dt: 1 });
      all.bolt.add(3, 1, 5, 0, 0, 0, 1); all.orb.add(4, 1, 5, 0, 0, 0, 1); all.burst(3, 1, 4, 4, 1, ['#ffffff']); all.dome(4, 6, new THREE.Color(1, 1, 1)); all.gifts([[7, 7, 0], [1, 7, 1], [4, 8, 2], [6, 9, 3], [2, 9, 4]], 0); all.warn(0, -9, 0.5); all.done(0.1);
      stage.camera.position.set(4, 17, 20); stage.camera.lookAt(4, 0, 4);
      stage.scene.add(arenaWorld(stage, id), m.g, m.shade, all.g, label('gmo'));
    },
  };
};
