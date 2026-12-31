import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import type { Options } from '../../shared/arcade/protocol.ts';
import { spot, trackOf, type Track } from '../../shared/arcade/kart.ts';
import { landOf, randomOf, SEA } from '../../shared/arcade/land.ts';
import { RAMP, SPECS, type Machine } from '../../shared/arcade/ride.ts';
import { at, dye, join, plain, tube, varnished } from './gfx/shapes.ts';
import { crystal, lapped, waveAt } from './gfx/water.ts';
import { LOOKS, settingOf, world } from './kartWorld.ts';
import type { Paint } from './looks.ts';
import { contact, type Setting, type Stage } from './scene.ts';
import type { Fill } from './warm.ts';

type P3 = [number, number, number];
export const TITLES: Record<Machine, string> = { bici: 'biciGMO', moto: 'motoGMO' };
/** Color of what fills the reserve: the boxes, their light and the bar. */
export const GLOW: Record<Machine, number> = { bici: 0x7dff5a, moto: 0xffa02e };
const PILLARS = 8;

/** The setting of the track, with a pillar of light in the air over each box: they can be seen from far away. `pillars` holds x, z and strength. */
export function rideSetting(machine: Machine, id: string): { setting: Setting; pillars: THREE.Vector4[] } {
  const base = settingOf(id);
  const { mist } = LOOKS[trackOf(id).land];
  const pillars = Array.from({ length: PILLARS }, () => new THREE.Vector4());
  const c = new THREE.Color(GLOW[machine]);
  // Each ray passes a pillar once. What it gathers there is shared out between the two nearest steps, so few steps are enough and nothing blinks.
  const code = `${mist.code.replace('vec4 medium(', 'vec4 bank(')} uniform vec4 uPillars[${PILLARS}];
    vec4 medium(vec3 p, vec3 dir) {
      vec4 m = bank(p, dir); vec3 eye = uWorld[3].xyz; float t = dot(p - eye, dir), s = min(length(viewAt(vUv)), ${mist.far.toFixed(1)}) / float(STEPS), flat_ = max(dot(dir.xz, dir.xz), .02);
      for (int i = 0; i < ${PILLARS}; i++) {
        vec4 o = uPillars[i]; if (o.z <= 0.) continue;
        vec2 to = o.xy - eye.xz; float near = dot(to, dir.xz) / flat_; if (near < 0.) continue;
        float k = max(0., 1. - abs(t - near) / s) / s; if (k <= 0.) continue;
        vec2 d = to - dir.xz * near; float y = eye.y + dir.y * near; float r = dot(d, d);
        m.rgb += vec3(${c.r.toFixed(3)}, ${c.g.toFixed(3)}, ${c.b.toFixed(3)}) * k * o.z * (exp(-r * 5.) * .9 + exp(-r * .7) * .16) * smoothstep(-.2, .5, y) * smoothstep(9., 1., y) * (.8 + .2 * sin(y * 5. - uTime * 5.));
      }
      return m;
    }`;
  return { setting: { ...base, volume: () => ({ ...mist, code, uniforms: { uPillars: { value: pillars } } }) }, pillars };
}

const soft = (w: number, h: number, d: number, r: number) => new RoundedBoxGeometry(w, h, d, 2, r);
const bar = (r: number, ...line: P3[]) => tube(line.map((p) => ({ at: p, r })), 8);
const both = (make: (s: 1 | -1) => THREE.BufferGeometry[]) => ([1, -1] as const).flatMap(make);

/** Where the body touches each machine, in meters: x is to one side and z to the front. */
const BODY = {
  bici: { wheel: 0.36, tire: 0.036, axles: [-0.52, 0.55], hip: [0, 1.06, -0.26], chest: [0, 1.46, 0.16], hand: [0.21, 1.03, 0.46], foot: [0.12, 0.3, -0.04], crank: 0.17, turn: [0, 0.98, 0.36] },
  moto: { wheel: 0.37, tire: 0.075, axles: [-0.72, 0.76], hip: [0, 1.1, -0.3], chest: [0, 1.56, 0.03], hand: [0.4, 1.2, 0.36], foot: [0.24, 0.42, -0.1], crank: 0, turn: [0, 1.12, 0.36] },
} as const;

/** What all the riders of a match share. */
export function rideParts(machine: Machine) {
  const { wheel: R, tire: T } = BODY[machine];
  const dark = plain(0.8);
  const metal = plain(0.26, 1);
  const visor = varnished(0.06, 1, 0.4);
  const moto = machine === 'moto';
  const rubber = [dye(new THREE.TorusGeometry(R - T, T, 10, 44).rotateY(Math.PI / 2), '#17191c')];
  // Blocks on the tire of the motorbike; on the bicycle, two lights on the spokes, so that the turning can be seen.
  if (moto) for (let i = 0; i < 26; i++) for (const x of [-0.035, 0.035]) { const a = ((i + (x > 0 ? 0.5 : 0)) / 26) * Math.PI * 2; rubber.push(dye(at(new THREE.BoxGeometry(0.05, 0.035, 0.045), x, Math.cos(a) * R, Math.sin(a) * R, a), '#101214')); }
  const rim = [dye(new THREE.TorusGeometry(R - T * 2, moto ? 0.022 : 0.016, 6, 36).rotateY(Math.PI / 2), moto ? '#c9ced6' : '#30353c'), dye(new THREE.CylinderGeometry(moto ? 0.06 : 0.03, moto ? 0.06 : 0.03, 0.11, 12).rotateZ(Math.PI / 2), '#aab1ba')];
  const spokes = moto ? 18 : 14;
  for (let i = 0; i < spokes; i++) { const a = (i / spokes) * Math.PI * 2; const s = i % 2 ? 0.035 : -0.035; rim.push(dye(bar(0.004, [s, Math.cos(a) * 0.03, Math.sin(a) * 0.03], [0, Math.cos(a + 0.3) * (R - T * 2), Math.sin(a + 0.3) * (R - T * 2)]), '#cfd5dc')); }
  if (moto) rim.push(dye(new THREE.TorusGeometry(0.12, 0.008, 4, 20).rotateY(Math.PI / 2).translate(0.07, 0, 0), '#8c939c'));
  else for (const a of [0.4, 2.5, 4.6]) rim.push(dye(at(new THREE.BoxGeometry(0.012, 0.075, 0.03), 0, Math.cos(a) * R * 0.6, Math.sin(a) * R * 0.6, a), '#ffb340'));
  const [back, front] = BODY[machine].axles;

  /** What does not take the color of the rider. */
  let still: THREE.BufferGeometry[];
  let steel: THREE.BufferGeometry[];
  let bars: THREE.BufferGeometry[];
  if (moto) {
    still = [
      dye(at(soft(0.24, 0.34, 0.4, 0.05), 0, 0.5, 0.06), '#33383f'), dye(at(new THREE.CylinderGeometry(0.1, 0.1, 0.3, 14), 0, 0.43, -0.06, 0, 0, Math.PI / 2), '#4a5058'),
      ...[0, 1, 2, 3, 4].map((i) => dye(at(soft(0.25, 0.018, 0.27, 0.006), 0, 0.68 + i * 0.035, 0.12, 0.25), '#555c65')),
      dye(tube([{ at: [0, 0.98, -0.72], r: 0.05, f: 0.03 }, { at: [0, 0.98, -0.62], r: 0.11, f: 0.05 }, { at: [0, 0.96, -0.2], r: 0.13, f: 0.06 }, { at: [0, 0.99, 0.12], r: 0.09, f: 0.05 }], 12), '#1a1d21'),
      dye(at(new THREE.CylinderGeometry(0.07, 0.085, 0.42, 14), -0.16, 0.82, -0.62, Math.PI / 2 - 0.22), '#24272c'),
    ];
    steel = [
      dye(bar(0.028, [0.1, 0.36, back], [0.13, 0.44, -0.1]), '#c3c9d1'), dye(bar(0.028, [-0.1, 0.36, back], [-0.13, 0.44, -0.1]), '#c3c9d1'),
      dye(bar(0.03, [0, 0.94, 0.4], [0, 0.72, 0.3], [0, 0.36, 0.22], [0, 0.3, -0.05]), '#9aa2ac'), dye(bar(0.022, [0, 0.9, 0.36], [0, 0.88, -0.2], [0, 0.96, -0.6]), '#9aa2ac'),
      dye(bar(0.034, [-0.02, 0.6, 0.26], [-0.12, 0.45, 0.32], [-0.17, 0.4, 0.1], [-0.17, 0.6, -0.25], [-0.16, 0.76, -0.42]), '#b99a72'),
      ...both((s) => [dye(at(soft(0.13, 0.025, 0.07, 0.01), s * 0.22, 0.4, -0.08), '#8c939c')]),
      dye(bar(0.03, [0, 0.55, -0.22], [0, 0.9, -0.34]), '#e2b53a'),
    ];
    bars = [
      ...both((s) => [dye(bar(0.032, [s * 0.1, 0.37, front], [s * 0.1, 0.72, 0.56]), '#d4a838'), dye(bar(0.024, [s * 0.1, 0.72, 0.56], [s * 0.1, 1.08, 0.42]), '#c3c9d1'), dye(bar(0.016, [0, 1.14, 0.4], [s * 0.16, 1.16, 0.41], [s * 0.42, 1.2, 0.35]), '#2a2e34'), dye(bar(0.024, [s * 0.33, 1.185, 0.37], [s * 0.45, 1.205, 0.34]), '#14161a')]),
      dye(at(soft(0.24, 0.04, 0.1, 0.015), 0, 1.06, 0.43, 0.4), '#8c939c'),
    ];
  } else {
    still = [dye(tube([{ at: [0, 1.0, -0.42], r: 0.03, f: 0.02 }, { at: [0, 1.01, -0.36], r: 0.085, f: 0.03 }, { at: [0, 1.0, -0.22], r: 0.045, f: 0.025 }, { at: [0, 0.99, -0.12], r: 0.02 }], 10), '#16181b'), dye(at(new THREE.CylinderGeometry(0.035, 0.035, 0.2, 12), 0, 0.6, 0.14, -0.62), '#e9eef2')];
    steel = [
      dye(at(new THREE.TorusGeometry(0.1, 0.012, 5, 28), 0.06, 0.32, -0.04, 0, Math.PI / 2), '#9098a2'), dye(at(new THREE.TorusGeometry(0.045, 0.014, 5, 18), 0.06, R, back, 0, Math.PI / 2), '#9098a2'),
      dye(bar(0.006, [0.06, 0.42, -0.04], [0.06, R + 0.045, back]), '#6d747d'), dye(bar(0.006, [0.06, 0.22, -0.04], [0.06, R - 0.045, back]), '#6d747d'), dye(bar(0.015, [0, 0.84, -0.22], [0, 0.99, -0.27]), '#c3c9d1'),
    ];
    bars = [
      dye(bar(0.016, [0, 0.98, 0.36], [0, 1.01, 0.44]), '#22262b'), dye(bar(0.014, [-0.2, 1.01, 0.44], [0.2, 1.01, 0.44]), '#22262b'),
      ...both((s) => [dye(bar(0.017, [s * 0.2, 1.01, 0.44], [s * 0.21, 1.02, 0.52], [s * 0.21, 0.95, 0.57], [s * 0.21, 0.87, 0.52], [s * 0.21, 0.86, 0.44]), '#22262b'), dye(bar(0.013, [s * 0.045, R, front], [s * 0.045, 0.7, 0.44], [0, 0.76, 0.42]), '#22262b')]),
    ];
  }
  const crank = join(both((s) => [dye(bar(0.013, [s * 0.075, 0, 0], [s * 0.085, 0, s * 0.17]), '#b9c0c9'), dye(at(soft(0.09, 0.022, 0.07, 0.008), s * 0.13, 0, s * 0.17), '#1b1e22')]));
  /** From 0,0,0 up, one meter: it is stretched to each length. */
  const limb = (r0: number, r1: number, color: THREE.ColorRepresentation) => dye(tube([{ at: [0, -0.02, 0], r: r0 * 0.6 }, { at: [0, 0.03, 0], r: r0 }, { at: [0, 0.35, 0], r: r0 * 1.06 }, { at: [0, 0.97, 0], r: r1 }, { at: [0, 1.02, 0], r: r1 * 0.6 }], 10), color);
  const skin = '#ffffff';
  return {
    dark, metal, visor, rubber: join(rubber), rim: join(rim), still: join(still), steel: join(steel), bars: join(bars), crank,
    thigh: limb(0.095, 0.07, skin), shin: limb(0.066, 0.045, moto ? '#25292f' : skin), arm: limb(0.058, 0.046, skin), fore: limb(0.046, 0.034, skin),
    shoe: dye(at(soft(0.09, 0.085, 0.27, 0.035), 0, -0.02, 0.05), moto ? '#1b1e22' : '#f2f4f5'), glove: dye(new THREE.SphereGeometry(0.052, 10, 8).scale(0.9, 1, 1.2), '#1b1e22'),
    face: moto ? dye(new THREE.SphereGeometry(0.178, 20, 10, Math.PI * 0.14, Math.PI * 0.72, 1.15, 0.62).scale(1, 1, 1.12), '#0b1016') : dye(at(new THREE.SphereGeometry(0.108, 18, 14).scale(0.92, 1.12, 1), 0, -0.05, 0.015), '#c98f68'),
  };
}
export type RideParts = ReturnType<typeof rideParts>;

const UP = new THREE.Vector3(0, 1, 0);
const [to, side, joint] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
/** Two bones between two places: the joint goes toward `pole`. Each mesh is one meter long. */
function bones([a, b]: readonly [THREE.Mesh, THREE.Mesh], from: THREE.Vector3, end: THREE.Vector3, la: number, lb: number, pole: THREE.Vector3): void {
  to.subVectors(end, from);
  const far = Math.max(0.05, Math.min(to.length(), (la + lb) * 0.998));
  to.normalize();
  side.copy(pole).addScaledVector(to, -pole.dot(to)).normalize();
  const along = (la * la - lb * lb + far * far) / (2 * far);
  joint.copy(from).addScaledVector(to, along).addScaledVector(side, Math.sqrt(Math.max(0, la * la - along * along)));
  a.position.copy(from); a.quaternion.setFromUnitVectors(UP, side.subVectors(joint, from).normalize()); a.scale.y = la;
  b.position.copy(joint); b.quaternion.setFromUnitVectors(UP, side.subVectors(end, joint).normalize()); b.scale.y = joint.distanceTo(end);
}

/** What the rider is doing, for `pose`. */
export interface Riding { /** From -1 (left) to 1. */ steer: number; speed: number; /** Over the road, and turned in this jump. */ y: number; flip: number; air: boolean; fast: boolean; fall: boolean; /** Angle of the ground: up is positive. */ slope: number; cheer: boolean; now: number; dt: number }

export function rider(machine: Machine, paint: Pick<Paint, 'main' | 'second'>, parts: RideParts, seed = 0) {
  const spec = BODY[machine];
  const moto = machine === 'moto';
  const [main, second] = [new THREE.Color(paint.main), new THREE.Color(paint.second)];
  const deep = main.clone().multiplyScalar(0.4);
  const coat = varnished(0.32, 1, 0.2);
  const cloth = plain(0.85);
  const g = new THREE.Group();
  /** Leans over the wheels. Inside, `spin` turns around the middle of the body in the somersaults. */
  const [lean, spin, bike, man] = [new THREE.Group(), new THREE.Group(), new THREE.Group(), new THREE.Group()];
  const mid = 0.8;
  spin.position.y = mid; bike.position.y = man.position.y = -mid;
  spin.add(bike, man); lean.add(spin);
  const shade = contact(moto ? 1.3 : 1, moto ? 2.6 : 2.1, 0.55);
  g.add(shade, lean);
  const add = (on: THREE.Object3D, geometry: THREE.BufferGeometry, material: THREE.Material, cast = true) => { const m = new THREE.Mesh(geometry, material); m.castShadow = cast; on.add(m); return m; };

  // The painted pieces.
  const [back, front] = spec.axles;
  const frame = moto ? [
    dye(tube([{ at: [0, 0.98, 0.42], r: 0.05, f: 0.05 }, { at: [0, 0.99, 0.34], r: 0.13, f: 0.09 }, { at: [0, 0.97, 0.16], r: 0.16, f: 0.1 }, { at: [0, 0.95, -0.02], r: 0.09, f: 0.05 }], 14), main),
    ...both((s) => [
      dye(tube([{ at: [s * 0.13, 0.98, 0.5], r: 0.012, f: 0.03 }, { at: [s * 0.19, 0.9, 0.44], r: 0.022, f: 0.13 }, { at: [s * 0.18, 0.78, 0.26], r: 0.02, f: 0.15 }, { at: [s * 0.14, 0.72, 0.08], r: 0.012, f: 0.05 }], 10), (_, y) => (y > 0.86 ? main : second)),
      dye(tube([{ at: [s * 0.1, 0.92, -0.72], r: 0.012, f: 0.05 }, { at: [s * 0.14, 0.88, -0.55], r: 0.02, f: 0.1 }, { at: [s * 0.14, 0.84, -0.25], r: 0.018, f: 0.09 }, { at: [s * 0.12, 0.8, -0.12], r: 0.01, f: 0.03 }], 10), (_, y, z) => (z < -0.45 && y > 0.86 ? second : main)),
    ]),
    dye(tube([{ at: [0, 0.92, -1.08], r: 0.05, f: 0.008 }, { at: [0, 0.95, -0.9], r: 0.085, f: 0.012 }, { at: [0, 0.95, -0.6], r: 0.1, f: 0.02 }], 10), main),
  ] : [
    dye(bar(0.023, [0, 0.86, 0.37], [0, 0.84, -0.22]), main), dye(bar(0.029, [0, 0.76, 0.41], [0, 0.32, -0.04]), (_, y) => (y > 0.52 && y < 0.63 ? second : main)), dye(bar(0.021, [0, 0.32, -0.04], [0, 0.86, -0.23]), main),
    ...both((s) => [dye(bar(0.012, [s * 0.03, 0.32, -0.04], [s * 0.055, spec.wheel, back]), main), dye(bar(0.01, [s * 0.02, 0.8, -0.21], [s * 0.055, spec.wheel, back]), second)]),
    dye(bar(0.03, [0, 0.74, 0.42], [0, 0.98, 0.35]), second),
  ];
  add(bike, join(frame), coat); add(bike, parts.still, parts.dark); add(bike, parts.steel, parts.metal);
  const [tx, ty, tz] = spec.turn;
  /** The fork, the bars and the front wheel turn together. */
  const helm = new THREE.Group(); helm.position.set(tx, ty, tz); bike.add(helm);
  add(helm, parts.bars, parts.metal).position.set(-tx, -ty, -tz);
  if (moto) add(helm, join([dye(tube([{ at: [0, 0.8, 1.12], r: 0.05, f: 0.008 }, { at: [0, 0.87, 0.95], r: 0.085, f: 0.012 }, { at: [0, 0.88, 0.6], r: 0.09, f: 0.02 }], 10), main), dye(at(soft(0.25, 0.27, 0.03, 0.02), 0, 1.06, 0.53, -0.3), second)]), coat).position.set(-tx, -ty, -tz);
  const wheels = [back, front].map((z, i) => { const roll = new THREE.Group(); const on = i ? helm : bike; roll.position.set(0, spec.wheel - (i ? ty : 0), z - (i ? tz : 0)); add(roll, parts.rubber, parts.dark); add(roll, parts.rim, parts.metal, false); on.add(roll); return roll; });
  const crank = moto ? null : add(bike, parts.crank, parts.metal, false);
  crank?.position.set(0, 0.32, -0.04);

  // The rider: a trunk between hips and shoulders, a head with its helmet, and limbs that reach for the machine.
  const long = Math.hypot(spec.chest[1] - spec.hip[1], spec.chest[2] - spec.hip[2]);
  const pants = new THREE.Color('#1d2126');
  const trunk = add(man, dye(tube([{ at: [0, -0.13, -0.01], r: 0.05 }, { at: [0, -0.09, -0.01], r: 0.15, f: 0.13 }, { at: [0, 0.04, 0], r: 0.165, f: 0.14 }, { at: [0, 0.18, 0.01], r: 0.15, f: 0.115 }, { at: [0, long - 0.1, 0], r: 0.195, f: 0.13 }, { at: [0, long, -0.01], r: 0.2, f: 0.11 }, { at: [0, long + 0.07, 0], r: 0.09, f: 0.08 }, { at: [0, long + 0.14, 0.02], r: 0.055 }], 16), (x, y) => (y < 0.03 ? pants : y > 0.2 && y < 0.3 ? second : Math.abs(x) > 0.15 ? deep : main)), cloth);
  const head = new THREE.Group(); man.add(head);
  add(head, moto
    ? join([dye(new THREE.SphereGeometry(0.172, 22, 16).scale(1, 1.02, 1.12), (x, y) => (Math.abs(x) < 0.04 && y > 0.02 ? second : y < -0.09 ? deep : main)), dye(at(soft(0.2, 0.1, 0.13, 0.04), 0, -0.1, 0.16), main), dye(at(soft(0.23, 0.02, 0.16, 0.008), 0, 0.11, 0.2, -0.22), second)])
    : dye(tube([{ at: [0, 0.075, -0.2], r: 0.02, f: 0.02 }, { at: [0, 0.055, -0.15], r: 0.1, f: 0.06 }, { at: [0, 0.05, -0.05], r: 0.128, f: 0.1 }, { at: [0, 0.055, 0.06], r: 0.112, f: 0.085 }, { at: [0, 0.05, 0.14], r: 0.03, f: 0.02 }], 16), (x) => (Math.abs(x) < 0.028 || Math.abs(Math.abs(x) - 0.07) < 0.012 ? second : main)), coat);
  add(head, parts.face, moto ? parts.visor : parts.dark, false);
  const sleeves = plain(0.85); sleeves.color.copy(moto ? main : new THREE.Color('#c98f68'));
  const legs = plain(0.85); legs.color.copy(moto ? main.clone().lerp(new THREE.Color(0x15181c), 0.7) : new THREE.Color('#c98f68'));
  const shorts = plain(0.8); shorts.color.copy(pants);
  const limbs = ([1, -1] as const).map((s) => ({
    s, arm: [add(man, parts.arm, moto ? sleeves : cloth), add(man, parts.fore, sleeves)] as const, leg: [add(man, parts.thigh, moto ? legs : shorts), add(man, parts.shin, legs)] as const,
    shoe: add(man, parts.shoe, parts.dark), glove: add(man, parts.glove, parts.dark, false),
  }));
  if (!moto) cloth.color.set(0xffffff);

  const [hip, chest, a, b, pole] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  let [pedal, tilt, down, stand, wheel, pitch, joy, steer] = [seed * 1.7, 0, 0, 0, 0, 0, 0, 0];
  return {
    g,
    /** Middle of the body, for the camera. */ lean,
    pose({ steer: want, speed, y, flip, air, fast, fall, slope, cheer, now, dt }: Riding) {
      const ease = (v: number, goal: number, rate: number) => v + (goal - v) * Math.min(1, dt * rate);
      steer = ease(steer, want, 9);
      down = ease(down, fall ? 1 : 0, fall ? 9 : 5);
      stand = ease(stand, air ? 1 : fast ? 0.6 : 0, 8);
      joy = ease(joy, cheer ? 1 : 0, 5);
      pitch = ease(pitch, air ? slope * 0.5 : slope, 12);
      tilt = ease(tilt, air ? steer * 0.12 : steer * Math.min(1, speed / (moto ? 24 : 13)) * (moto ? 0.62 : 0.5), 8);
      const { wheel: R } = spec;
      wheel += (speed * dt) / R; wheels[0]!.rotation.x = wheel; wheels[1]!.rotation.x = wheel;
      helm.rotation.y = -steer * (0.5 - 0.36 * Math.min(1, speed / 14));
      // Pedalling: slower than the wheels, and still in the air and on the ground.
      if (!moto && !air && !fall && speed > 0.4) pedal += Math.min(fast ? 13.5 : 10, speed * 0.62) * dt;
      crank?.rotation.set(pedal, 0, 0);
      const sway = !moto && fast ? Math.sin(pedal) * 0.09 : 0;
      lean.position.y = y; lean.rotation.z = (tilt + sway) * (1 - down);
      // A turn backward: the front goes up.
      spin.rotation.x = -flip - pitch;
      shade.scale.setScalar(1 / (1 + y * 0.35));

      // On the ground, the machine lies on its side and the rider rolls next to it.
      bike.rotation.z = 1.42 * down; bike.position.set(-0.75 * down, -mid + 0.12 * down, 0);
      man.position.set(0.5 * down, -mid - 0.62 * down, 0.5 * down); man.rotation.x = down * (0.95 + (fall ? Math.sin(now / 90) * 0.12 : 0)); man.rotation.z = -0.5 * down;
      const crouch = moto ? 0.12 : 0.05;
      hip.set(-steer * -0.05 * (moto ? 1.6 : 0.6), spec.hip[1] + stand * crouch + (moto ? Math.sin(now / 55 + seed) * 0.004 * Math.min(1, speed / 10) : 0), spec.hip[2] - stand * (moto ? 0.12 : -0.06));
      chest.set(steer * (moto ? 0.12 : 0.05), spec.chest[1] + stand * 0.02 + joy * 0.12, spec.chest[2] + stand * 0.06 - joy * 0.24);
      trunk.position.copy(hip); trunk.quaternion.setFromUnitVectors(UP, a.subVectors(chest, hip).normalize());
      head.position.set(chest.x * 1.15, chest.y + (moto ? 0.235 : 0.2), chest.z + (moto ? 0.1 : 0.13) * (1 - joy * 0.5)); head.rotation.set(-0.06 + joy * -0.2, -steer * 0.25, -tilt * 0.55);
      for (const { s, arm, leg, shoe, glove } of limbs) {
        // The hands follow the bars; at the end one or both go up.
        const h = helm.rotation.y;
        const [dx, dz] = [s * spec.hand[0], spec.hand[2] - tz];
        b.set(tx + dx * Math.cos(h) + dz * Math.sin(h), spec.hand[1], tz + dz * Math.cos(h) - dx * Math.sin(h));
        if (joy > 0.01 && s > 0) b.lerp(a.set(0.42, 2.05 + Math.sin(now / 120) * 0.08, 0.1), joy);
        if (down > 0.01) b.lerp(a.set(s * 0.5, spec.chest[1] + 0.32, spec.chest[2] + 0.12), down);
        a.set(chest.x + s * 0.175, chest.y - 0.02, chest.z);
        bones(arm, a, b, 0.3, 0.29, pole.set(s * (moto ? 1.1 : 0.55), moto ? 0.1 : -0.7, moto ? -0.3 : -0.35));
        glove.position.copy(b);
        const f = pedal + (s > 0 ? 0 : Math.PI);
        b.set(s * spec.foot[0], spec.foot[1] + 0.075 - Math.sin(f) * spec.crank, spec.foot[2] - 0.05 + Math.cos(f) * spec.crank);
        if (moto && !air && Math.abs(steer) > 0.55 && Math.sign(steer) === -s && speed > 8) b.lerp(a.set(s * 0.52, 0.3, 0.42), Math.min(1, (Math.abs(steer) - 0.55) * 2.2));
        if (down > 0.01) b.lerp(a.set(s * 0.26, 0.3 + s * 0.12, -0.42), down);
        a.set(hip.x + s * 0.09, hip.y - 0.03, hip.z + 0.02);
        bones(leg, a, b, 0.44, 0.45, pole.set(s * (moto ? 0.45 : 0.12), 0.25, 1));
        shoe.position.copy(b); shoe.position.y -= 0.02; shoe.rotation.x = moto ? 0 : 0.2 + Math.sin(f) * 0.22;
      }
    },
  };
}
export type Rider = ReturnType<typeof rider>;

/** The ramps, exactly where `rampAt` lifts: they follow the road, so a curve bends them too. */
export function ramps(track: Track, machine: Machine): THREE.Object3D[] {
  const high = SPECS[machine].ramp;
  const snow = track.land === 'nieve';
  const [light, deep] = track.land === 'desierto' ? ['#c98a52', '#7d4a28'] : snow ? ['#dfe9f5', '#6f8fb5'] : ['#c99a63', '#7b5634'];
  const boards = plain(0.75);
  return track.ramps.map((ramp) => {
    const parts: THREE.BufferGeometry[] = [];
    const place = (s: number, lat: number): [number, number] => { const i = Math.floor(s / 2); const [p, q] = [spot(track, ramp.i + i, lat), spot(track, ramp.i + i + 1, lat)]; const f = s / 2 - i; return [p.x + (q.x - p.x) * f, p.z + (q.z - p.z) * f]; };
    const quad = (corners: P3[], color: THREE.ColorRepresentation) => { const g = new THREE.BufferGeometry(); const [a, b, c, d] = corners as [P3, P3, P3, P3]; g.setAttribute('position', new THREE.Float32BufferAttribute([...a, ...b, ...c, ...a, ...c, ...d], 3)); g.computeVertexNormals(); parts.push(dye(g, color)); };
    const rows = 14;
    const top = (s: number) => (s / RAMP.long) * high + 0.015;
    const L = ramp.lat;
    for (let i = 0; i < rows; i++) {
      const [s0, s1] = [(i / rows) * RAMP.long, ((i + 0.93) / rows) * RAMP.long];
      const row = (from: number, end: number, up: number, color: string) => { const p = [[s0, from], [s0, end], [s1, end], [s1, from]].map(([s, lat]): P3 => { const [x, z] = place(s!, L + lat!); return [x, top(s!) + up, z]; }); quad(p, color); };
      row(-RAMP.wide, RAMP.wide, 0, i % 2 ? light : new THREE.Color(light).lerp(new THREE.Color(deep), 0.22).getStyle());
      // An arrow on it, and the edges in two colors.
      const k = i / rows;
      if (k > 0.2 && k < 0.85) { const w = 0.35 + (0.85 - k) * 1.9; row(-w, w, 0.012, '#ffd23a'); if (w > 0.75) row(-w + 0.62, w - 0.62, 0.02, light); }
      for (const s of [-1, 1]) row(s * RAMP.wide, s * (RAMP.wide - 0.26), 0.014, i % 2 ? '#f3f3ee' : '#d8352b');
    }
    for (const s of [-1, 1]) for (let i = 0; i < 7; i++) {
      const p = [[i, 0], [i + 1, 0], [i + 1, 1], [i, 1]].map(([m, up]): P3 => { const [x, z] = place(m!, L + s * RAMP.wide); return [x, up ? top(m!) - 0.01 : 0, z]; });
      quad(p, i % 2 ? deep : new THREE.Color(deep).multiplyScalar(0.8).getStyle());
    }
    const [e0, e1] = [place(RAMP.long, L - RAMP.wide), place(RAMP.long, L + RAMP.wide)];
    quad([[e0[0], 0, e0[1]], [e1[0], 0, e1[1]], [e1[0], high, e1[1]], [e0[0], high, e0[1]]], new THREE.Color(deep).multiplyScalar(0.55).getStyle());
    // Two flags, to see it from afar.
    for (const s of [-1, 1]) { const [x, z] = place(RAMP.long - 0.3, L + s * (RAMP.wide + 0.25)); parts.push(dye(bar(0.05, [x, 0, z], [x, high + 2.3, z]), '#e9ecef')); quad([[x, high + 2.3, z], [x, high + 1.55, z], [x + 0.9, high + 1.8, z + 0.25], [x + 0.9, high + 2.05, z + 0.25]], s > 0 ? '#ff5a2e' : '#ffd23a'); }
    const m = new THREE.Mesh(join(parts), boards);
    m.castShadow = m.receiveShadow = true;
    return m;
  });
}

/** What rides the waves near the shore, and stone or wood that the water lights from below. */
export function shore(stage: Stage, track: Track): { g: THREE.Group; move(): void } {
  const g = new THREE.Group();
  if (!track.water) return { g, move() { /* there is no sea */ } };
  const land = landOf(track);
  const rand = randomOf(track.n);
  const [z0, z1] = [Math.min(...track.z), Math.max(...track.z)];
  const hull = varnished(0.45, 0.6);
  const boat = () => join([
    dye(tube([{ at: [0, 0.5, 2.5], r: 0.05, f: 0.05 }, { at: [0, 0.3, 1.8], r: 0.55, f: 0.4 }, { at: [0, 0.2, 0], r: 0.95, f: 0.55 }, { at: [0, 0.25, -1.9], r: 0.7, f: 0.45 }, { at: [0, 0.3, -2], r: 0.05, f: 0.05 }], 14), (_, y) => (y < 0.12 ? '#b3372c' : y > 0.6 ? '#8a5c34' : '#f3f1ea')),
    dye(bar(0.06, [0, 0.3, 0.3], [0, 6.6, 0.2]), '#8a6a45'), dye(bar(0.045, [0, 1.1, 0.25], [0, 1.1, -2]), '#8a6a45'),
    ...([[[0, 6.4, 0.15], [0, 1.2, 0.15], [0.35, 1.2, -1.95]], [[0, 5.8, 0.35], [0, 0.9, 2.2], [0.25, 1, 0.5]]] as P3[][]).map((p, i) => { const s = new THREE.BufferGeometry(); s.setAttribute('position', new THREE.Float32BufferAttribute(p.flat(), 3)); s.computeVertexNormals(); return dye(s, i ? '#ffb13d' : '#fbf8ef'); }),
  ]);
  const floe = () => dye(tube([{ at: [0, -0.7, 0], r: 0.4 }, { at: [0, -0.1, 0], r: 2.3, f: 1.7 }, { at: [0, 0.42, 0], r: 2.1, f: 1.6 }, { at: [0, 0.5, 0], r: 0.1 }], 9, 0.1), (_, y) => (y > 0.3 ? '#f1f7ff' : '#7fc0de'));
  const model = track.land === 'nieve' ? floe() : boat();
  const things = Array.from({ length: track.land === 'nieve' ? 14 : 6 }, () => {
    const m = new THREE.Mesh(model, hull);
    const near = track.land === 'nieve' ? 44 : 58;
    m.position.set(-near - rand() * 75, SEA, z0 + rand() * (z1 - z0)); m.rotation.y = rand() * 6.28; m.scale.setScalar(track.land === 'nieve' ? 0.6 + rand() * 1.7 : 0.9 + rand() * 0.5); m.castShadow = true;
    g.add(m);
    return m;
  });
  // A pier by the bay; stacks of rock in the others.
  const wet = lapped(plain(0.8), stage, SEA, 3.2, 0.7);
  const pieces: THREE.BufferGeometry[] = [];
  if (track.land === 'costa') {
    const z = track.z[Math.min(track.n - 1, 24)]!;
    for (let i = 0; i < 15; i++) { const x = -21 - i * 2.2; pieces.push(dye(at(new THREE.BoxGeometry(2.05, 0.14, 3), x, 0.62, z), i % 2 ? '#a07d54' : '#8d6c46')); if (i % 2 === 0) for (const s of [-1, 1]) pieces.push(dye(bar(0.16, [x, Math.min(-1.5, land.height(x, z + s * 1.3)) - 0.5, z + s * 1.3], [x, 1.35, z + s * 1.3]), '#6d5338')); }
  } else for (let i = 0; i < 9; i++) {
    const [x, z] = [-38 - rand() * 45, z0 + rand() * (z1 - z0)];
    const [r, h] = [1.6 + rand() * 2.6, 3 + rand() * 8];
    const [c0, c1] = track.land === 'nieve' ? ['#4c5563', '#e8f0f8'] : ['#8a4a2a', '#d79660'];
    pieces.push(dye(tube([{ at: [x, land.height(x, z) - 1, z], r: r * 1.5 }, { at: [x + 0.3, SEA + 0.6, z], r: r * 1.15 }, { at: [x, h * 0.5, z + 0.4], r }, { at: [x + 0.4, h * 0.9, z], r: r * 0.95 }, { at: [x + 0.4, h, z], r: r * 0.5 }, { at: [x + 0.4, h + 0.1, z], r: 0.05 }], 11, 0.09), (_, y) => new THREE.Color(c0).lerp(new THREE.Color(c1), track.land === 'nieve' ? (y > h * 0.75 ? 1 : 0.1) : 0.35 + 0.35 * Math.sin(y * 2.1))));
  }
  const solid = new THREE.Mesh(join(pieces), wet);
  solid.castShadow = solid.receiveShadow = true;
  g.add(solid);
  return {
    g,
    move() {
      const t = stage.time.value;
      for (const m of things) { const { x, z } = m.position; const y = waveAt(x, z, t); m.position.y = SEA + y; m.rotation.x = (waveAt(x, z + 1.5, t) - y) * -0.5; m.rotation.z = (waveAt(x + 1.5, z, t) - y) * 0.5; }
    },
  };
}

/** The boxes: cut crystals, with the light that they gather under them. */
export const refill = (stage: Stage, machine: Machine) => crystal(stage, { size: 0.5, high: 1.05, color: GLOW[machine] });

export const fill = (machine: Machine, options: Options): Fill => {
  const track = trackOf(options.track!);
  return {
    setting: rideSetting(machine, track.id).setting,
    add: (stage) => {
      const model = rider(machine, { main: 0xffffff, second: 0xffffff }, rideParts(machine));
      const { x, z } = spot(track, 0, 0);
      stage.camera.position.set(x, 3, z - 7); stage.camera.lookAt(x, 1, z);
      stage.scene.add(world(stage, track, TITLES[machine]), model.g, refill(stage, machine).g, shore(stage, track).g, ...ramps(track, machine));
    },
  };
};
