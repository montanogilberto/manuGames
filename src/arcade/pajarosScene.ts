import * as THREE from 'three';
import { fbm, randomOf, smooth } from '../../shared/arcade/land.ts';
import { CARRY, fishAt, liftAt, PER_SCHOOL, SCHOOLS, sitesOf, type Nest } from '../../shared/arcade/pajaros.ts';
import { floorAt, groundAt, type MapId } from '../../shared/arcade/vuelo.ts';
import { READY } from './gfx/bake.ts';
import { at, dye, join, plain, tube, varnished } from './gfx/shapes.ts';
import { CAUSTICS, lapped, waveAt } from './gfx/water.ts';
import { paintOf } from './looks.ts';
import { contact, type Stage } from './scene.ts';
import { islandSetting, skyWorld } from './skyWorld.ts';
import type { Fill } from './warm.ts';

/** What pajarosGMO adds to the world of skyWorld.ts: birds, fish, nests and rising air. All of it is only for the eyes. */

type Vec = [number, number, number];
interface Species {
  name: string; /** Its color in the small map and in the marks of the screen. */ sign: string;
  back: string; belly: string; head: string; /** Small feathers of the wing, the long ones, and their ends. */ wing: string; flight: string; tip: string; beak: string; tail: string;
  /** Meters. */ bill: number; hook: number; neck: number; tailLong: number; /** Half of the angle of the fan. */ fan: number; legs: number; crest?: number; pouch?: true; collar?: string; size: number;
}
/** One for each seat. */
export const SPECIES: readonly Species[] = [
  { name: 'Águila', sign: '#f2b01e', back: '#5a3820', belly: '#6b4527', head: '#f6f1e4', wing: '#7a5030', flight: '#3a2516', tip: '#1c120b', beak: '#f7b21c', tail: '#f3eee2', bill: 0.3, hook: 0.16, neck: 0.1, tailLong: 0.75, fan: 0.42, legs: 0.2, size: 1.05 },
  { name: 'Guacamaya', sign: '#e4372b', back: '#d9261b', belly: '#c81f18', head: '#e23322', wing: '#f4bd1f', flight: '#1f66cf', tip: '#123f92', beak: '#efe5cf', tail: '#d3271c', bill: 0.22, hook: 0.22, neck: 0.04, tailLong: 1.75, fan: 0.12, legs: 0.12, collar: '#fbf5ea', size: 1 },
  { name: 'Pelícano', sign: '#f5f1e8', back: '#efeae0', belly: '#fbf8f1', head: '#fbf3da', wing: '#f6f2e9', flight: '#d9d4c8', tip: '#1c1e23', beak: '#f59a2c', tail: '#eeeae0', bill: 0.95, hook: 0.05, neck: 0.3, tailLong: 0.5, fan: 0.4, legs: 0.18, pouch: true, size: 1.08 },
  { name: 'Quetzal', sign: '#1fc48a', back: '#0f9c66', belly: '#d3222d', head: '#14ad70', wing: '#1fc088', flight: '#12473a', tip: '#0a1f1b', beak: '#f4cf3a', tail: '#22c995', bill: 0.17, hook: 0.05, neck: 0.03, tailLong: 2.1, fan: 0.07, legs: 0.1, crest: 0.2, size: 0.95 },
  { name: 'Flamenco', sign: '#ff8fb0', back: '#ff8ba0', belly: '#ffb0bb', head: '#ff9db0', wing: '#ff6f8a', flight: '#ff9aab', tip: '#231318', beak: '#f7d9d2', tail: '#ff7d95', bill: 0.3, hook: 0.16, neck: 0.75, tailLong: 0.4, fan: 0.35, legs: 1.05, size: 0.98 },
  { name: 'Martín pescador', sign: '#3b95f0', back: '#1d74d0', belly: '#f28d30', head: '#2283de', wing: '#2f93ee', flight: '#164f9c', tip: '#0b2550', beak: '#23262c', tail: '#1b66bb', bill: 0.62, hook: 0, neck: 0.03, tailLong: 0.6, fan: 0.3, legs: 0.1, crest: 0.26, collar: '#ffffff', size: 0.95 },
];
const hex = (n: number) => `#${n.toString(16).padStart(6, '0')}`;
export const signOf = (seat: number): string => { const p = paintOf(seat); return p ? hex(p.main) : SPECIES[seat % SPECIES.length]!.sign; };
export const trailOf = (seat: number): string | null => { const p = paintOf(seat); return p ? hex(p.trail) : null; };
function speciesOf(seat: number): Species {
  const s = SPECIES[seat % SPECIES.length]!;
  const p = paintOf(seat);
  return p ? { ...s, back: hex(p.main), wing: hex(p.main), head: hex(p.main), flight: hex(p.second), tail: hex(p.second) } : s;
}
const blend = (a: string, b: string, k: number) => new THREE.Color(a).lerp(new THREE.Color(b), k);

/** One feather lying flat: it starts at `from` and points back, turned `turn` toward the end of the wing. It has a shaft, a curve and a dark end. */
function feather(from: Vec, turn: number, long: number, wide: number, color: string, tip: string, droop = 0.05): THREE.BufferGeometry {
  const [dx, dz] = [Math.sin(turn), -Math.cos(turn)];
  const [p, index]: [number[], number[]] = [[], []];
  const cuts = 5;
  for (let i = 0; i <= cuts; i++) {
    const t = i / cuts;
    const half = (wide / 2) * Math.min(1, 0.45 + t * 2.4) * Math.sqrt(Math.max(0.02, 1 - t ** 5));
    const y = from[1] - droop * t * t * long;
    for (const s of [-1, 0, 1]) p.push(from[0] + dx * t * long - dz * s * half, y + (s ? 0 : wide * 0.11), from[2] + dz * t * long + dx * s * half);
    if (i) for (const s of [0, 1]) { const [a, b] = [(i - 1) * 3 + s, i * 3 + s]; index.push(a, a + 1, b, a + 1, b + 1, b); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setIndex(index); g.computeVertexNormals();
  return dye(g, (x, _, z) => { const t = ((x - from[0]) * dx + (z - from[2]) * dz) / long; return blend(color, tip, smooth(0.5, 0.95, t) * 0.92).multiplyScalar(0.86 + 0.2 * t + 0.1 * Math.sin(t * 21)); });
}

/** Lengths of the three pieces of a wing, from the body to its end. */
const [ARM, FORE, HAND] = [0.46, 0.56, 0.42];
function wingParts(s: Species) {
  const pale = `#${blend(s.wing, '#ffffff', 0.18).getHexString()}`;
  const bone = (long: number, r0: number, r1: number) => dye(tube([{ at: [-0.04, 0, 0], r: 0.02 }, { at: [0, 0, 0], r: r0 * 1.5, f: r0 }, { at: [long, 0, 0], r: r1 * 1.5, f: r1 }, { at: [long + 0.04, 0, 0], r: 0.02 }], 8), s.wing);
  /** Rows of small feathers over the roots of the long ones. */
  const rows = (long: number, reach: number, lift: number) => [0, 1, 2].flatMap((row) => Array.from({ length: Math.ceil(long / 0.085) }, (_, i) => feather([i * 0.085 + 0.02 + (row % 2) * 0.04, lift + 0.05 - row * 0.012, 0.09 - row * 0.13], 0.05, reach * (0.55 + row * 0.12), 0.125, row === 2 ? pale : s.wing, row === 2 ? s.flight : pale, 0.12)));
  const arm = join([bone(ARM, 0.075, 0.06), ...rows(ARM, 0.42, 0), ...Array.from({ length: 5 }, (_, i) => feather([i * 0.1 + 0.02, -0.01 + i * 0.004, -0.08], -0.06 + i * 0.02, 0.66 + i * 0.015, 0.17, s.flight, s.tip))]);
  const fore = join([bone(FORE, 0.06, 0.045), ...rows(FORE, 0.4, 0), ...Array.from({ length: 6 }, (_, i) => feather([i * 0.1 + 0.02, 0.012 + i * 0.004, -0.07], 0.02 + i * 0.025, 0.72 + i * 0.012, 0.16, s.flight, s.tip))]);
  // The long feathers open like fingers.
  const hand = join([bone(HAND, 0.045, 0.02), ...rows(HAND * 0.8, 0.32, 0), ...Array.from({ length: 8 }, (_, i) => { const k = i / 7; return feather([0.02 + k * HAND, 0.03 + i * 0.005, -0.05 + k * 0.04], 0.16 + k * 1.12, 0.78 + Math.sin(k * 2.6) * 0.32, 0.15 - k * 0.035, s.flight, s.tip, 0.03 - k * 0.1); })]);
  return { arm, fore, hand };
}
function bodyParts(s: Species) {
  // Fat in front, thin at the tail; the small feathers are drawn with light and dark scales.
  const cuts = 26;
  const rings = Array.from({ length: cuts + 1 }, (_, i) => { const t = i / cuts; const r = 0.27 * Math.pow(Math.sin(Math.PI * Math.min(1, 0.06 + t * 0.86)), 0.8) * (0.62 + t * 0.52); return { at: [0, 0.03 * Math.sin(t * 3.1), -0.82 + t * 1.42] as Vec, r, f: r * 0.92 }; });
  const scales = (x: number, y: number, z: number) => 0.86 + 0.2 * Math.abs(Math.sin(z * 24 + Math.sin(Math.atan2(x, y) * 9) * 1.2));
  const torso = dye(tube(rings, 24), (x, y, z) => blend(s.belly, s.back, smooth(-0.06, 0.07, y + fbm(x * 5, z * 5, 2, 9) * 0.06)).multiplyScalar(scales(x, y, z)));
  const legs = [-1, 1].flatMap((d) => {
    const [z0, long] = [-0.2, s.legs];
    const foot: Vec = [d * 0.12, -0.3, z0 - long];
    return [dye(tube([{ at: [d * 0.11, -0.12, z0 + 0.05], r: 0.075 }, { at: [d * 0.12, -0.25, z0 - 0.08], r: 0.035 }, { at: foot, r: 0.02 }], 7), (_, __, z) => (z > z0 - 0.06 ? s.belly : s.beak)), ...[-0.5, 0, 0.5].map((a) => dye(tube([{ at: foot, r: 0.02 }, { at: [foot[0] + Math.sin(a) * 0.08, foot[1] - 0.05, foot[2] - 0.09], r: 0.018 }, { at: [foot[0] + Math.sin(a) * 0.09, foot[1] - 0.11, foot[2] - 0.08], r: 0.004 }], 5), s.beak))];
  });
  const body = join([torso, ...legs]);

  // The head turns on its own, so the neck starts inside the body.
  const n = s.neck;
  const crown: Vec = [0, 0.1 + n * 0.32, 0.2 + n * 0.85];
  const neck = dye(tube([0, 0.33, 0.66, 1].map((t) => ({ at: [0, -0.03 + (crown[1] - 0.02) * t + Math.sin(t * 6.28) * n * -0.07, -0.12 + (crown[2] + 0.1) * t] as Vec, r: 0.2 - t * (n > 0.2 ? 0.11 : 0.05), f: 0.18 - t * (n > 0.2 ? 0.1 : 0.04) })), 14), (x, y, z) => (s.collar && z > crown[2] - 0.17 && z < crown[2] - 0.06 ? blend(s.collar, s.collar, 0) : blend(s.back, s.head, smooth(-0.05, crown[2] - 0.05, z))).multiplyScalar(scales(x, y, z)));
  const skull = dye(at(new THREE.SphereGeometry(0.155, 20, 16).scale(0.92, 0.95, 1.2), ...crown), (x, _, z) => (s.collar && s.hook > 0.1 && z > crown[2] + 0.02 && Math.abs(x) > 0.07 ? s.collar : blend(s.head, s.back, 0.12 * Math.abs(Math.sin(z * 40 + x * 22)))));
  const [b, h] = [s.bill, s.hook];
  const beak = dye(tube([{ at: [0, crown[1] - 0.01, crown[2] + 0.12], r: 0.03 }, { at: [0, crown[1], crown[2] + 0.15], r: 0.075, f: 0.07 }, { at: [0, crown[1] + 0.005, crown[2] + 0.15 + b * 0.5], r: 0.06, f: 0.05 }, { at: [0, crown[1] - h * 0.3, crown[2] + 0.15 + b * 0.88], r: 0.036, f: 0.04 }, { at: [0, crown[1] - h, crown[2] + 0.15 + b], r: 0.004 }], 12), (_, __, z) => (s.legs > 1 && z > crown[2] + 0.15 + b * 0.55 ? '#1a1416' : s.beak));
  const jaw = dye(tube(s.pouch ? [{ at: [0, crown[1] - 0.05, crown[2] + 0.06], r: 0.05 }, { at: [0, crown[1] - 0.13, crown[2] + 0.28], r: 0.075, f: 0.1 }, { at: [0, crown[1] - 0.1, crown[2] + 0.62], r: 0.055, f: 0.07 }, { at: [0, crown[1] - 0.035, crown[2] + 1.02], r: 0.01 }] : [{ at: [0, crown[1] - 0.05, crown[2] + 0.12], r: 0.05, f: 0.03 }, { at: [0, crown[1] - 0.05, crown[2] + 0.15 + b * 0.62], r: 0.012 }], 10), s.pouch ? '#ffb95c' : `#${blend(s.beak, '#000000', 0.25).getHexString()}`);
  const eyes = [-1, 1].flatMap((d) => [dye(at(new THREE.SphereGeometry(0.036, 12, 10), d * 0.122, crown[1] + 0.04, crown[2] + 0.085), s.name === 'Águila' ? '#ffc93c' : '#fff6dd'), dye(at(new THREE.SphereGeometry(0.024, 10, 8), d * 0.139, crown[1] + 0.043, crown[2] + 0.094), '#0a0a0c'), dye(at(new THREE.SphereGeometry(0.008, 6, 5), d * 0.156, crown[1] + 0.056, crown[2] + 0.103), '#ffffff'), dye(at(new THREE.SphereGeometry(0.05, 10, 6).scale(0.5, 0.25, 1.1), d * 0.12, crown[1] + 0.082, crown[2] + 0.08, 0.2, 0, d * -0.3), s.back)]);
  const crest = s.crest ? Array.from({ length: 7 }, (_, i) => at(feather([0, 0, 0], (i - 3) * 0.12, s.crest! * (1 + (i % 2) * 0.35), 0.07, s.head, s.back, -1.6), 0, crown[1] + 0.12 - i * 0.006, crown[2] + 0.06 - i * 0.022)) : [];
  const head = join([neck, skull, beak, jaw, ...eyes, ...crest]);

  const count = s.fan > 0.2 ? 9 : 6;
  const tail = join([...Array.from({ length: count }, (_, i) => { const k = (i / (count - 1)) * 2 - 1; return feather([k * 0.05, 0.03 - Math.abs(k) * 0.02 + i * 0.002, 0.08], -k * s.fan, s.tailLong * (s.fan > 0.2 ? 1 - Math.abs(k) * 0.12 : 1 - Math.abs(k) * 0.45), 0.17, s.tail, s.name === 'Guacamaya' ? '#1f66cf' : s.tail === s.back ? s.tip : `#${blend(s.tail, s.back, 0.4).getHexString()}`, 0.1); }), ...Array.from({ length: 6 }, (_, i) => feather([(i - 2.5) * 0.05, 0.06, 0.16], (i - 2.5) * -0.09, 0.42, 0.13, s.back, s.back, 0.1))]);
  return { body, head, tail };
}

const SILVER = { back: '#2f5f8f', side: '#cfe0ea', fin: '#5f86a4' };
const GOLD = { back: '#f59a12', side: '#ffd75a', fin: '#ff9a1f' };
/** A fish a little over a meter long, that looks to +Z. */
function fishShape({ back, side, fin }: typeof SILVER): THREE.BufferGeometry {
  const body = dye(tube([[-0.5, 0.02, 0.03], [-0.42, 0.035, 0.06], [-0.2, 0.09, 0.15], [0.08, 0.13, 0.21], [0.32, 0.11, 0.17], [0.47, 0.06, 0.09], [0.54, 0.01, 0.02]].map(([z, r, f]) => ({ at: [0, 0, z!] as Vec, r: r!, f: f! })), 12), (_, y, z) => blend(side, back, smooth(-0.02, 0.1, y)).multiplyScalar(0.85 + 0.25 * Math.abs(Math.sin(z * 30 + y * 18))));
  const flat = (...p: number[]) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.computeVertexNormals(); return dye(g, fin); };
  return join([body, flat(0, 0, -0.44, 0, 0.27, -0.78, 0, 0.02, -0.64, 0, 0, -0.44, 0, 0.02, -0.64, 0, -0.25, -0.78), flat(0, 0.18, 0.16, 0, 0.32, -0.06, 0, 0.13, -0.2), flat(0.1, -0.06, 0.2, 0.32, -0.16, 0.02, 0.09, -0.12, 0.06), flat(-0.1, -0.06, 0.2, -0.32, -0.16, 0.02, -0.09, -0.12, 0.06),
    ...[-1, 1].map((s) => dye(at(new THREE.SphereGeometry(0.028, 8, 6), s * 0.075, 0.04, 0.4), '#0b0d10'))]);
}

/** Shared by all the birds, so they are made once per match. */
export function birdParts() {
  const plumage = plain(0.72);
  const scales = varnished(0.22, 1, 0.35);
  const gold = varnished(0.18, 1, 0.6);
  gold.emissive.set(0xff9a10); gold.emissiveIntensity = 0.45;
  return { plumage, scales, gold, fish: fishShape(SILVER), goldFish: fishShape(GOLD) };
}
export type BirdParts = ReturnType<typeof birdParts>;
/** What a bird is doing, for its pose. */
export interface Flight { /** Nose up. */ p: number; /** Lean, positive to the right. */ r: number; speed: number; flapping: boolean; /** Standing still in the air, before the match. */ hover: boolean }

export function birdModel(seat: number, parts: BirdParts) {
  const s = speciesOf(seat);
  const g = new THREE.Group();
  /** Leans and goes up and down apart from the name over it. */
  const body = new THREE.Group();
  body.rotation.order = 'YXZ';
  body.scale.setScalar(s.size * 1.18);
  const mesh = (geometry: THREE.BufferGeometry, to: THREE.Object3D, material: THREE.Material = parts.plumage) => { const m = new THREE.Mesh(geometry, material); m.castShadow = true; to.add(m); return m; };
  const shapes = bodyParts(s);
  mesh(shapes.body, body);
  const [head, tail] = [new THREE.Group(), new THREE.Group()];
  head.position.set(0, 0.08, 0.48); tail.position.set(0, 0.02, -0.72);
  mesh(shapes.head, head); mesh(shapes.tail, tail);
  body.add(head, tail);
  const wing = wingParts(s);
  const wings = [1, -1].map((side) => {
    // The right wing is the left one in a mirror, so both move with the same numbers.
    const [mirror, shoulder, elbow, wrist] = [new THREE.Group(), new THREE.Group(), new THREE.Group(), new THREE.Group()];
    mirror.scale.x = side; mirror.position.set(side * 0.13, 0.12, 0.26);
    elbow.position.x = ARM; wrist.position.x = FORE;
    mesh(wing.arm, shoulder); mesh(wing.fore, elbow); mesh(wing.hand, wrist);
    elbow.add(wrist); shoulder.add(elbow); mirror.add(shoulder); body.add(mirror);
    return { side, shoulder, elbow, wrist };
  });
  const catchOf = Array.from({ length: CARRY }, (_, i) => {
    const slot = new THREE.Group();
    slot.position.set([0, -0.2, 0.2][i]!, -0.46 - (i ? 0.05 : 0), [-0.12, -0.32, -0.34][i]!); slot.scale.setScalar(0.72); slot.visible = false;
    const [plainOne, goldOne] = [mesh(parts.fish, slot, parts.scales), mesh(parts.goldFish, slot, parts.gold)];
    body.add(slot);
    return { slot, plainOne, goldOne };
  });
  g.add(body);
  let [phase, power, fold] = [seat * 1.7, 0, 0];
  return {
    g, body, sign: signOf(seat),
    /** Moves the wings. true = a wing has just gone down, for the sound and the feathers. */
    pose({ p, r, speed, flapping, hover }: Flight, dt: number, now: number): boolean {
      const ease = (k: number) => 1 - Math.exp(-k * dt);
      const dive = hover ? 0 : smooth(-0.25, -0.75, p) * 0.9 + smooth(30, 42, speed) * 0.35;
      power += ((hover ? 0.62 : flapping ? 1 : smooth(19, 12, speed) * 0.45) - power) * ease(flapping ? 14 : 6);
      fold += (Math.min(1, dive) * (flapping ? 0.3 : 1) - fold) * ease(5);
      const before = phase;
      phase += dt * (hover ? 8.5 : 9 + power * 5) * (power > 0.03 ? 1 : 0.15);
      const beat = power > 0.4 && Math.floor((before + 1.2) / 6.28318) !== Math.floor((phase + 1.2) / 6.28318);
      // The end of the wing arrives later than its root, and the wing closes a little on the way up.
      const [a, b, c] = [Math.sin(phase), Math.sin(phase - 0.75), Math.sin(phase - 1.35)];
      const up = Math.max(0, Math.cos(phase)) * power;
      const quiver = Math.sin(now / 90 + seat) * 0.015 * (1 - power);
      for (const { side, shoulder, elbow, wrist } of wings) {
        // The wing inside the turn closes a little more.
        const inside = Math.max(0, r * -side) * 0.16;
        shoulder.rotation.set(power * Math.cos(phase) * -0.18, fold * 0.42 + up * 0.1, 0.16 + a * power * 0.78 - fold * 0.12 + quiver);
        elbow.rotation.set(0, fold * 0.3 + up * 0.28 + inside, -0.1 + b * power * 0.36 - fold * 0.05);
        wrist.rotation.set(0, fold * 0.62 + up * 0.45 + inside, 0.08 + c * power * 0.5 + quiver * 2 - fold * 0.05);
      }
      const k = ease(12);
      body.rotation.x += ((hover ? -0.5 : -p * 0.95) - body.rotation.x) * k;
      body.rotation.z += (r * 0.95 - body.rotation.z) * k;
      body.position.y = -a * power * 0.13;
      head.rotation.set(hover ? 0.45 : Math.max(-0.5, Math.min(0.5, p * 0.45)), -r * 0.35, -r * 0.4);
      tail.rotation.set(p * 0.22 + (hover ? 0.5 : 0), 0, r * 0.32);
      tail.scale.x = hover || speed < 15 ? 1.25 : 1 - fold * 0.35;
      for (const { slot } of catchOf) if (slot.visible) slot.rotation.set(0.12, Math.sin(now / 70 + slot.position.x * 9) * 0.28, 0);
      return beat;
    },
    carry(fish: number, golds: number) { catchOf.forEach(({ slot, plainOne, goldOne }, i) => { slot.visible = i < fish; goldOne.visible = i < golds; plainOne.visible = i >= golds; }); },
  };
}
export type BirdModel = ReturnType<typeof birdModel>;

/** Height of the waves of each place, as in skyWorld.ts. */
const TALL: Record<MapId, number> = { islas: 1.2, canon: 0.45, glaciar: 0.9 };
/** Height of what is under a bird: the ground, or the waves. */
export function surfaceAt(map: MapId, x: number, z: number, time: number): number {
  const ground = groundAt(map, x, z);
  return ground > 0 ? ground : Math.max(ground, waveAt(x, z, time, TALL[map] * smooth(-0.2, 5, -ground)));
}

/** A rock that comes out of the sea or the land, with a nest on top. */
function nestModel({ x, y, z, base }: Nest, seat: number, rock: THREE.Material, straw: THREE.Material): THREE.Group {
  const g = new THREE.Group();
  const s = speciesOf(seat);
  const rand = randomOf(seat * 31 + 5);
  const [low, high] = [base - 3, y - 0.75];
  const sides = 26; const cuts = Math.max(8, Math.round((high - low) / 1.6));
  const column = new THREE.CylinderGeometry(1, 1, high - low, sides, cuts);
  const p = column.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    const [px, py, pz] = [p.getX(i), p.getY(i), p.getZ(i)];
    if (Math.hypot(px, pz) < 0.5) continue;
    const t = py / (high - low) + 0.5;
    // Layers of rock: hard ones stick out, and the foot is wider.
    const r = 3.1 + (1 - t) ** 2 * 3.2 + fbm(px * 1.4 + seat * 5, pz * 1.4 + py * 0.16, 3, 71) * 1.7 + fbm(seat * 3, py * 0.42, 2, 72) * 1.5;
    p.setXYZ(i, px * r, py, pz * r);
  }
  column.computeVertexNormals();
  const uv = column.getAttribute('uv');
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 3, uv.getY(i) * (high - low) / 9);
  const pillar = new THREE.Mesh(column, rock);
  pillar.position.y = (low + high) / 2; pillar.castShadow = pillar.receiveShadow = true;

  const parts: THREE.BufferGeometry[] = [dye(new THREE.CylinderGeometry(2.7, 1.9, 0.7, 20).translate(0, -0.35, 0), (px, _, pz) => blend('#6b5030', '#a58554', 0.5 + fbm(px * 2, pz * 2, 2, 8)))];
  for (let i = 0; i < 130; i++) {
    const [a, r, h] = [rand() * 6.283, 2.35 + rand() * 0.75, -0.55 + rand() * 1.05];
    const [long, off] = [1 + rand() * 1.2, (rand() - 0.5) * 0.5];
    const [cx, cz, tx, tz] = [Math.cos(a) * r, Math.sin(a) * r, -Math.sin(a + off), Math.cos(a + off)];
    const tilt = (rand() - 0.5) * 0.5;
    parts.push(dye(tube([{ at: [cx - tx * long * 0.6, h - tilt, cz - tz * long * 0.6], r: 0.03 }, { at: [cx, h + 0.05, cz], r: 0.055 }, { at: [cx + tx * long * 0.6, h + tilt, cz + tz * long * 0.6], r: 0.02 }], 4), ['#6b4a2a', '#8a6539', '#a98451', '#5a3d23'][i % 4]!));
  }
  // Its own feathers say whose nest it is.
  for (let i = 0; i < 14; i++) parts.push(at(feather([0, 0, 0], 0, 1.3 + rand() * 0.5, 0.34, i % 2 ? s.wing : s.flight, i % 2 ? s.flight : s.tip, 0.25), Math.cos(i * 0.4488) * 2.7, 0.15, Math.sin(i * 0.4488) * 2.7, 0.95 + rand() * 0.3, -i * 0.4488 - Math.PI / 2, 0));
  for (let i = 0; i < 3; i++) parts.push(dye(at(new THREE.SphereGeometry(0.36, 14, 12).scale(1, 1.28, 1), Math.cos(i * 2.1) * 0.5 - 1, 0.3, Math.sin(i * 2.1) * 0.5, 0.5, i, 0.4), (px, py, pz) => (fbm(px * 6, pz * 6 + py * 5, 2, 12) > 0.12 ? '#b08d68' : '#f1e6d2')));
  const nest = new THREE.Mesh(join(parts), straw);
  nest.position.y = y; nest.castShadow = nest.receiveShadow = true;
  g.add(pillar, nest);
  g.position.set(x, 0, z);
  return g;
}

const spread = 'varying vec3 vAt; void main() { vec4 p = modelMatrix * vec4(position, 1.); vAt = p.xyz; gl_Position = projectionMatrix * viewMatrix * p; }';
/** Rising air: a column of mist that turns, worked out step by step inside it, and leaves that it carries. */
function thermals(stage: Stage, map: MapId): THREE.Group {
  const { time, quality, bake, sky } = stage;
  const g = new THREE.Group();
  const all = sitesOf(map).thermals;
  const steps = quality.tier === 'low' ? 5 : quality.tier === 'medium' ? 9 : 14;
  const light = new THREE.Vector3(sky.light.r, sky.light.g, sky.light.b).multiplyScalar(0.75).addScalar(0.35);
  for (const t of all) {
    const high = t.top - t.base;
    const m = new THREE.Mesh(new THREE.CylinderGeometry(t.r, t.r, high, 24, 1), new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.BackSide, defines: { STEPS: steps }, uniforms: { ...bake.noise, uTime: time, uLight: { value: light }, uSite: { value: new THREE.Vector4(t.x, t.z, t.base, t.top) }, uR: { value: t.r } }, vertexShader: spread,
      fragmentShader: /* glsl */`precision highp int; uniform float uTime, uR; uniform vec3 uLight; uniform vec4 uSite; varying vec3 vAt; ${READY}
        void main() {
          vec3 dir = normalize(vAt - cameraPosition); vec2 o = cameraPosition.xz - uSite.xy; float a = max(dot(dir.xz, dir.xz), 1e-5), b = dot(o, dir.xz), c = dot(o, o) - uR * uR; float d = b * b - a * c; if (d <= 0.) discard; d = sqrt(d);
          float from = max(0., (-b - d) / a), to = (-b + d) / a; vec2 slab = (uSite.zw - cameraPosition.y) / (abs(dir.y) < 1e-4 ? 1e-4 : dir.y); from = max(from, min(slab.x, slab.y)); to = min(to, max(slab.x, slab.y)); if (to <= from) discard;
          float s = (to - from) / float(STEPS), sum = 0., t = from + s * fract(52.98 * fract(dot(gl_FragCoord.xy, vec2(.0671, .00583))));
          for (int i = 0; i < STEPS; i++, t += s) {
            vec3 p = cameraPosition + dir * t; vec2 q = (p.xz - uSite.xy) / uR; float r = length(q); float high = (p.y - uSite.z) / (uSite.w - uSite.z);
            float w = p.y * .075 - uTime * .9; q = mat2(cos(w), sin(w), -sin(w), cos(w)) * q;
            float n = noise3(vec3(q * 3.2, p.y * .06 - uTime * .55)) * .65 + noise3(vec3(q * 7., p.y * .16 - uTime * 1.3)) * .35;
            sum += smoothstep(.44, .78, n) * smoothstep(1., .55, r) * smoothstep(0., .06, high) * smoothstep(1., .55, high) * smoothstep(3., 26., t) * s;
          }
          float alpha = 1. - exp(-sum * .06); gl_FragColor = vec4(uLight, alpha * .46);
        }`,
    }));
    m.position.set(t.x, (t.base + t.top) / 2, t.z); m.renderOrder = 3;
    g.add(m);
  }
  const each = Math.round(70 * quality.detail);
  const quad = new THREE.PlaneGeometry(1, 1);
  const leaves = new THREE.InstancedBufferGeometry();
  leaves.index = quad.index; leaves.setAttribute('position', quad.getAttribute('position')); leaves.instanceCount = each * all.length;
  leaves.setAttribute('aSite', new THREE.InstancedBufferAttribute(Float32Array.from(all.flatMap((t) => Array.from({ length: each }, () => [t.x, t.z, t.base, t.top]).flat())), 4));
  leaves.setAttribute('aSeed', new THREE.InstancedBufferAttribute(Float32Array.from({ length: each * all.length * 4 }, () => Math.random()), 4));
  const color = { islas: [0.75, 0.95, 0.42], canon: [1, 0.66, 0.34], glaciar: [1, 1, 1.05] }[map];
  const flying = new THREE.Mesh(leaves, new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: { uTime: time, uLight: { value: light }, uColor: { value: new THREE.Vector3(...color) } },
    vertexShader: /* glsl */`attribute vec4 aSite, aSeed; uniform float uTime; varying vec2 vAt; varying float vA, vS;
      void main() {
        float h = fract(aSeed.x + uTime * (.09 + aSeed.y * .07)); float a = aSeed.z * 6.283 + uTime * (1.1 + aSeed.y) + h * 5.; float r = ${all[0]!.r.toFixed(1)} * (.2 + .65 * aSeed.w) * (.75 + .25 * h);
        vec3 p = vec3(aSite.x + cos(a) * r, mix(aSite.z, aSite.w, h), aSite.y + sin(a) * r); float t = uTime * (2. + aSeed.y * 4.) + aSeed.z * 30.; vec2 q = position.xy * vec2(.22, .5) * (.7 + aSeed.w);
        vec3 side = vec3(cos(t), sin(t * .7) * .6, sin(t)); vec3 up = normalize(cross(side, vec3(sin(t * .4), .4, cos(t * .4)))); vAt = position.xy * 2.; vS = aSeed.y; vA = smoothstep(0., .1, h) * smoothstep(1., .8, h);
        gl_Position = projectionMatrix * viewMatrix * vec4(p + side * q.x + up * q.y, 1.);
      }`,
    fragmentShader: 'uniform vec3 uLight, uColor; varying vec2 vAt; varying float vA, vS; void main() { float a = smoothstep(1., .8, abs(vAt.x) + vAt.y * vAt.y) * vA; if (a < .01) discard; gl_FragColor = vec4(uColor * uLight * (.55 + .6 * vS), a); }',
  }));
  flying.frustumCulled = false; flying.renderOrder = 4;
  g.add(flying);
  return g;
}

/** Places where a bird would fly through rising air, for the screen. */
export const inThermal = (map: MapId, x: number, y: number, z: number): boolean => liftAt(map, x, y, z) > 1.5;

/** Everything of the game that is not a bird. */
export function fishingWorld(stage: Stage, map: MapId, seats: number, me: number) {
  const { time, bake, quality, sparks, sky } = stage;
  const g = new THREE.Group();
  const { nests, schools } = sitesOf(map);
  const { map: color, normal, orm } = bake.surface('rock');
  const tint = { islas: 0xd9cdb8, canon: 0xe08a58, glaciar: 0xb4cbe6 }[map];
  // The water throws its light on the foot of the rocks.
  const rock = lapped(new THREE.MeshStandardMaterial({ color: tint, map: color, normalMap: normal, roughnessMap: orm }), stage, 0, 6, 0.5);
  const straw = plain(0.9);
  const parts = birdParts();
  const piles: THREE.Mesh[][] = [];
  for (let seat = 0; seat < seats; seat++) {
    const n = nests[seat]!;
    const model = nestModel(n, seat, rock, straw);
    piles.push(Array.from({ length: 6 }, (_, i) => { const f = new THREE.Mesh(parts.fish, parts.scales); f.position.set(0.7 + (i % 3) * 0.42 - 0.2, n.y + 0.12 + Math.floor(i / 3) * 0.24, -0.6 + (i % 3) * 0.55); f.rotation.set(0, i * 1.3, Math.PI / 2); f.scale.setScalar(1.3); f.visible = false; model.add(f); return f; }));
    g.add(model);
  }
  if (me >= 0) {
    // Light over our own nest, to find it from afar.
    const c = new THREE.Color(signOf(me));
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(2.6, 1.6, 60, 20, 1, true).translate(0, 30, 0), new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, uniforms: { uTime: time, uTint: { value: new THREE.Vector3(c.r, c.g, c.b) } },
      vertexShader: 'varying float vH; varying vec3 vN, vV; void main() { vH = uv.y; vec4 p = modelViewMatrix * vec4(position, 1.); vN = normalMatrix * normal; vV = p.xyz; gl_Position = projectionMatrix * p; }',
      fragmentShader: 'uniform float uTime; uniform vec3 uTint; varying float vH; varying vec3 vN, vV; void main() { float edge = abs(dot(normalize(vN), normalize(vV))); float a = pow(1. - vH, 2.) * smoothstep(0., .03, vH) * edge * edge * (.8 + .2 * sin(vH * 40. - uTime * 3.)) * smoothstep(14., 45., length(vV)); gl_FragColor = vec4((uTint + .15) * a * .55, 1.); }',
    }));
    const n = nests[me]!;
    beam.position.set(n.x, n.y, n.z); beam.renderOrder = 4;
    g.add(beam);
  }
  g.add(thermals(stage, map));

  // The fish are drawn after the sea, which does not know that they are near its surface; the water over them is worked out here.
  const swim = new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.3, metalness: 0.25, transparent: true, opacity: 0.94 });
  swim.onBeforeCompile = (s) => {
    s.uniforms.uTime = time;
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform float uTime;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n#ifdef USE_INSTANCING\n transformed.x += sin(uTime * 11. + position.z * 4.5 + instanceMatrix[3].x * 2.) * .11 * smoothstep(.4, -.7, position.z);\n#endif');
    s.fragmentShader = s.fragmentShader.replace('#include <map_fragment>', '#include <map_fragment>\n diffuseColor.rgb *= vec3(.62, .95, 1.);');
  };
  const shoal = new THREE.InstancedMesh(parts.fish, lapped(swim, stage, -0.4, 3, 1.5), SCHOOLS * PER_SCHOOL);
  shoal.frustumCulled = false; shoal.renderOrder = 2; shoal.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  g.add(shoal);
  // Light that gathers over each school, and says from afar that something moves there.
  const glitter = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { uTime: time, uLight: { value: new THREE.Vector3(sky.light.r, sky.light.g, sky.light.b) } },
    vertexShader: 'varying vec2 vAt; varying vec3 vP; void main() { vAt = uv * 2. - 1.; vec4 p = modelMatrix * vec4(position, 1.); vP = p.xyz; gl_Position = projectionMatrix * viewMatrix * p; }',
    fragmentShader: `uniform float uTime; uniform vec3 uLight; varying vec2 vAt; varying vec3 vP; ${CAUSTICS} void main() { float r = length(vAt); float c = caustics(mod(vP.xz * .55, 6.28318) - 250., uTime * .7 + 23.); float rings = pow(max(0., sin(r * 16. - uTime * 2.4)), 8.) * .22 * smoothstep(1., .5, r); gl_FragColor = vec4((uLight * .5 + vec3(.1, .3, .3)) * (min(c, 1.6) * .75 + rings) * smoothstep(1., .35, r), 1.); }`,
  });
  const pools = schools.map((s) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(26, 26).rotateX(-Math.PI / 2), glitter); m.position.set(s.x, 0.15, s.z); m.renderOrder = 2; g.add(m); return m; });
  const shine = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { uTime: time },
    vertexShader: 'varying vec2 vAt; void main() { vAt = position.xy * 2.; vec4 p = modelViewMatrix * vec4(0., 0., 0., 1.); p.xy += position.xy * 7.; p.z += .8; gl_Position = projectionMatrix * p; }',
    fragmentShader: 'uniform float uTime; varying vec2 vAt; void main() { float r = length(vAt); float a = atan(vAt.y, vAt.x) + uTime * .5; float rays = pow(abs(cos(a * 3.)), 12.) * .5 + pow(abs(cos(a * 4. - uTime)), 18.) * .35; float k = exp(-r * 5.) * 1.5 + rays * exp(-r * 3.2) * smoothstep(1., .4, r); gl_FragColor = vec4(vec3(1.6, .95, .25) * k * smoothstep(1., .6, r), 1.); }',
  });
  const goldSkin = parts.gold.clone(); goldSkin.transparent = true; goldSkin.emissiveIntensity = 0.8;
  const golds = schools.map(() => {
    const m = new THREE.Group();
    const fish = new THREE.Mesh(parts.goldFish, goldSkin); fish.scale.setScalar(1.7); fish.renderOrder = 2;
    const glow = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), shine); glow.renderOrder = 3;
    m.rotation.order = 'YXZ'; m.add(fish, glow); m.visible = false; g.add(m);
    return { m, wet: true };
  });
  const [m4, q, e, size, place] = [new THREE.Matrix4(), new THREE.Quaternion(), new THREE.Euler(0, 0, 0, 'YXZ'), new THREE.Vector3(), new THREE.Vector3()];
  const tall = TALL[map];
  const many = quality.tier === 'low' ? 0.4 : quality.tier === 'medium' ? 0.7 : 1;
  /** Water that jumps, from 0 to 1 or more. */
  const splash = (x: number, z: number, strong: number, go: Vec = [0, 0, 0]) => {
    sparks.puff({ kind: 'smoke', at: [x, 0.7, z], go: [go[0] * 0.3, 3.2 * strong, go[2] * 0.3], spread: 2.2 * strong, life: 0.8, size: 0.9 * strong, grow: 2.6, color: '#eef8ff', alpha: 0.6, weight: 5, drag: 0.8 }, Math.ceil(9 * many * strong));
    sparks.puff({ kind: 'spark', at: [x, 0.4, z], go: [go[0] * 0.5, 6.5 * strong, go[2] * 0.5], spread: 3.4 * strong, life: 0.75, size: 0.09, color: '#dff4ff', power: 1.5, weight: 14 }, Math.ceil(26 * many * strong));
  };
  return {
    g, parts, splash, many,
    /** Fish of each nest: how many have been delivered there. */
    fill(seat: number, delivered: number) { piles[seat]?.forEach((f, i) => { f.visible = i < delivered; }); },
    /** `ms` is the time of the match, and the bits say which fish are there. */
    move(ms: number, fish: number, gold: number) {
      const wave = (x: number, z: number) => waveAt(x, z, time.value, tall);
      for (let s = 0; s < SCHOOLS; s++) {
        for (let i = 0; i < PER_SCHOOL; i++) {
          const n = s * PER_SCHOOL + i;
          const f = fishAt(map, s, i, ms);
          const here = (fish & (1 << n)) !== 0;
          shoal.setMatrixAt(n, m4.compose(place.set(f.x, f.y + wave(f.x, f.z) * 0.8, f.z), q.setFromEuler(e.set(0, f.a, 0)), size.setScalar(here ? 1.6 : 0)));
        }
        pools[s]!.visible = ((fish >> (s * PER_SCHOOL)) & (2 ** PER_SCHOOL - 1)) !== 0;
        pools[s]!.position.y = 0.15 + wave(schools[s]!.x, schools[s]!.z) * 0.5;
        const one = golds[s]!;
        one.m.visible = (gold & (1 << s)) !== 0;
        if (!one.m.visible) continue;
        const f = fishAt(map, s, PER_SCHOOL, ms);
        one.m.position.set(f.x, f.y + wave(f.x, f.z) * 0.8, f.z); one.m.rotation.set(-f.p, f.a, 0);
        const wet = f.y < 0;
        if (wet !== one.wet) { one.wet = wet; splash(f.x, f.z, 0.7); }
        if (!wet && Math.random() < 0.5 * many) sparks.puff({ kind: 'spark', at: [f.x, f.y, f.z], go: [0, 0.6, 0], spread: 1.4, life: 0.7, size: 0.08, color: '#ffc83a', power: 7, weight: 4 });
      }
      shoal.instanceMatrix.needsUpdate = true;
    },
  };
}
export type FishingWorld = ReturnType<typeof fishingWorld>;

/** The shadow right under a bird. It tells how high it flies, which matters to catch fish. */
export function under(): { mesh: THREE.Mesh; at(map: MapId, x: number, y: number, z: number, a: number, floor: number): void } {
  const mesh = contact(3.6, 2.4, 0.6);
  mesh.renderOrder = 3; mesh.rotation.order = 'YXZ';
  const { uniforms } = mesh.material as THREE.ShaderMaterial;
  return {
    mesh,
    at(map, x, y, z, a, floor) {
      const high = y - floor;
      mesh.visible = high < 45;
      uniforms.uK!.value = 0.62 * (1 - high / 45);
      mesh.scale.setScalar(1 + high * 0.03);
      // On a slope it lies down with the ground.
      const [sx, sz] = [floorAt(map, x + 1, z) - floorAt(map, x - 1, z), floorAt(map, x, z + 1) - floorAt(map, x, z - 1)];
      const [s, c] = [Math.sin(a), Math.cos(a)];
      mesh.position.set(x, floor + 0.12 + Math.hypot(sx, sz) * 0.12, z);
      mesh.rotation.set(-Math.atan((sx * s + sz * c) / 2), a, Math.atan((sx * c - sz * s) / 2));
    },
  };
}

/** For warm.ts: one image with everything that has its own shader. */
export const fill = (map: MapId): Fill => ({
  setting: islandSetting(map),
  add: (stage) => {
    const world = fishingWorld(stage, map, 1, 0);
    const { x, y, z } = sitesOf(map).nests[0]!;
    const bird = birdModel(0, world.parts);
    bird.carry(3, 1); bird.pose({ p: 0, r: 0, speed: 20, flapping: false, hover: false }, 0.016, 0);
    bird.g.position.set(x, y + 3, z);
    const shade = under();
    shade.at(map, x, y + 3, z, 0, y);
    world.move(0, -1, -1);
    stage.scene.add(skyWorld(stage, map), world.g, bird.g, shade.mesh);
    stage.camera.position.set(x - Math.sin(1) * 9, y + 6, z - 9); stage.camera.lookAt(x, y + 2, z);
  },
});
