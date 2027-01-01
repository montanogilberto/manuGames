import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { reachFor, Spring, Steps, type Reach } from './gfx/limbs.ts';
import { contact } from './scene.ts';

/** Bones, with their parent and their place in it. */
const BONES = [
  ['hips', -1, 0, 1.06, 0], ['chest', 0, 0, 0.3, 0], ['head', 1, 0, 0.5, 0.01],
  ['armL', 1, -0.33, 0.36, 0], ['foreL', 3, 0, -0.36, 0], ['armR', 1, 0.33, 0.36, 0], ['foreR', 5, 0, -0.36, 0],
  ['thighL', 0, -0.16, -0.05, 0], ['shinL', 7, 0, -0.45, 0], ['footL', 8, 0, -0.45, 0], ['thighR', 0, 0.16, -0.05, 0], ['shinR', 10, 0, -0.45, 0], ['footR', 11, 0, -0.45, 0],
] as const;
type Bone = (typeof BONES)[number][0];
const at = BONES.reduce<THREE.Vector3[]>((all, [, parent, x, y, z]) => { all.push(new THREE.Vector3(x, y, z).add(all[parent] ?? new THREE.Vector3())); return all; }, []);
const number = (b: Bone) => BONES.findIndex(([name]) => name === b);

/** Height from the center of a bone, radius to the side, radius to the front, color, and how much of the ring follows the next bone. */
type Ring = [y: number, r: number, f: number, color: THREE.ColorRepresentation, follow?: number, z?: number, x?: number];
/** Skin around a line of rings. Near a joint the points follow two bones, so that it bends without breaking. */
function flesh(bone: Bone, other: Bone, rings: Ring[], sides = 12): THREE.BufferGeometry {
  const [p, c, si, sw, index]: number[][] = [[], [], [], [], []];
  const [b, o] = [number(bone), number(other)];
  const color = new THREE.Color();
  rings.forEach(([y, r, f, tint, follow = 0, z = 0, x = 0], i) => {
    color.set(tint);
    for (let s = 0; s < sides; s++) {
      const a = (s / sides) * Math.PI * 2;
      p!.push(at[b]!.x + x + Math.cos(a) * r, at[b]!.y + y, at[b]!.z + z + Math.sin(a) * f);
      c!.push(color.r, color.g, color.b); si!.push(b, o, 0, 0); sw!.push(1 - follow, follow, 0, 0);
      if (i) { const [q, n, s2] = [(i - 1) * sides, i * sides, (s + 1) % sides]; index!.push(q + s, q + s2, n + s, q + s2, n + s2, n + s); }
    }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(p!, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(c!, 3));
  g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si!, 4)); g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw!, 4));
  g.setIndex(index!);
  // The rings go down for the limbs and up for the body; the light needs them all to face out.
  if (rings.at(-1)![0] > rings[0]![0]) g.setIndex(index!.reverse());
  g.computeVertexNormals();
  return g;
}
function body(shirt: number, skin: number, keeper: boolean, hair: number, pants?: number): THREE.BufferGeometry {
  const S = new THREE.Color(shirt);
  const [dark, trim] = [S.clone().multiplyScalar(0.55), new THREE.Color('#f4f5f2')];
  const shorts = pants !== undefined ? new THREE.Color(pants) : keeper ? new THREE.Color('#1d2229') : trim;
  const arm = (a: Bone, f: Bone) => [
    flesh(a, f, [[0.1, 0.01, 0.01, S], [0.08, 0.09, 0.1, S], [0, 0.135, 0.135, S], [-0.14, 0.13, 0.13, S], [-0.21, 0.125, 0.125, trim], [-0.215, 0.09, 0.09, keeper ? S : skin], [-0.3, 0.085, 0.085, keeper ? S : skin, 0.25], [-0.36, 0.082, 0.082, keeper ? S : skin, 0.5], [-0.42, 0.08, 0.08, keeper ? S : skin, 0.8]]),
    flesh(f, f, [[0.02, 0.08, 0.08, keeper ? S : skin], [-0.12, 0.083, 0.08, keeper ? S : skin], [-0.28, 0.062, 0.06, keeper ? S : skin], ...(keeper ? [[-0.29, 0.1, 0.075, trim], [-0.42, 0.115, 0.07, trim], [-0.48, 0.02, 0.02, trim]] as Ring[] : [[-0.32, 0.055, 0.075, skin], [-0.42, 0.045, 0.075, skin], [-0.47, 0.01, 0.01, skin]] as Ring[])]),
  ];
  const leg = (t: Bone, h: Bone, f: Bone) => [
    flesh(t, h, [[0.1, 0.12, 0.14, shorts, 0], [0, 0.178, 0.185, shorts], [-0.2, 0.185, 0.19, shorts], [-0.27, 0.185, 0.188, S], [-0.275, 0.12, 0.125, skin], [-0.36, 0.108, 0.115, skin, 0.2], [-0.45, 0.1, 0.108, skin, 0.5], [-0.53, 0.098, 0.1, skin, 0.85]]),
    flesh(h, f, [[-0.03, 0.098, 0.105, skin], [-0.1, 0.1, 0.105, S], [-0.12, 0.112, 0.12, trim, 0, -0.01], [-0.2, 0.112, 0.125, S, 0, -0.018], [-0.33, 0.085, 0.09, S], [-0.44, 0.072, 0.08, S, 0.4]]),
    flesh(f, f, [[0.05, 0.075, 0.085, '#15181c'], [-0.02, 0.085, 0.13, '#15181c', 0, 0.03], [-0.06, 0.09, 0.185, '#15181c', 0, 0.075], [-0.095, 0.092, 0.2, '#f0d23a', 0, 0.085], [-0.115, 0.085, 0.19, '#f0d23a', 0, 0.085], [-0.116, 0.01, 0.01, '#15181c', 0, 0.08]]),
  ];
  return mergeGeometries([
    flesh('hips', 'chest', [[-0.16, 0.05, 0.05, shorts], [-0.12, 0.24, 0.18, shorts], [0.02, 0.265, 0.19, shorts], [0.07, 0.262, 0.19, S, 0.1], [0.16, 0.262, 0.185, S, 0.4], [0.26, 0.28, 0.19, S, 0.8]], 18),
    flesh('chest', 'chest', [[-0.05, 0.28, 0.19, S], [0.14, 0.32, 0.205, S], [0.28, 0.335, 0.2, S], [0.38, 0.3, 0.18, S], [0.45, 0.17, 0.14, S], [0.462, 0.125, 0.125, dark], [0.47, 0.09, 0.095, skin], [0.6, 0.085, 0.09, skin]], 18),
    // Face and hair.
    flesh('head', 'head', [[0.02, 0.07, 0.08, skin, 0, 0.02], [0.05, 0.135, 0.155, skin, 0, 0.03], [0.14, 0.18, 0.2, skin, 0, 0.02], [0.24, 0.195, 0.215, skin], [0.31, 0.196, 0.215, skin], [0.36, 0.178, 0.2, skin], [0.4, 0.12, 0.14, skin]], 18),
    flesh('head', 'head', [[0.15, 0.17, 0.13, hair, 0, -0.085], [0.24, 0.206, 0.165, hair, 0, -0.065], [0.33, 0.215, 0.215, hair, 0, -0.025], [0.4, 0.185, 0.2, hair, 0, -0.012], [0.45, 0.11, 0.13, hair, 0, -0.01], [0.465, 0.01, 0.01, hair]], 18),
    ...[-1, 1].map((s) => flesh('head', 'head', [[0.2, 0.004, 0.004, '#f7f7f7', 0, 0.2, s * 0.07], [0.215, 0.028, 0.02, '#15171a', 0, 0.2, s * 0.07], [0.245, 0.028, 0.02, '#15171a', 0, 0.2, s * 0.07], [0.26, 0.004, 0.004, '#15171a', 0, 0.2, s * 0.07]], 8)),
    ...arm('armL', 'foreL'), ...arm('armR', 'foreR'), ...leg('thighL', 'shinL', 'footL'), ...leg('thighR', 'shinR', 'footR'),
  ])!;
}

/** What the body is doing, for `Footballer.move`. */
export interface Doing { /** Meters per second. */ speed: number; cheer: boolean; sad: boolean; /** Ready to stop the ball. */ guard: number; now: number; dt: number; /** How it moves over the grass, in meters per second. */ vx: number; vz: number; /** What it looks at, in the world. */ lookX: number; lookZ: number; /** Off the ground: the feet hold nothing. */ flying?: boolean; /** From 0 to 1: the ball is in the hands. */ carry?: number; /** From 0 to 1: the leg is back, ready to shoot. */ load?: number; /** From 0 to 1: an arm straight up, with what it shows. */ raise?: number }
type Pose = Record<Bone, [x: number, y: number, z: number]> & { rise: number };
const empty = (): Pose => ({ ...Object.fromEntries(BONES.map(([b]) => [b, [0, 0, 0]])), rise: 0 }) as unknown as Pose;

/** From the hip to the knee, from the knee to the ankle, and from the ankle to the grass. */
const [THIGH, SHIN, ANKLE] = [0.45, 0.45, 0.116];
const LEGS = [['thighL', 'shinL', 'footL'], ['thighR', 'shinR', 'footR']] as const;

export function footballer(shirt: number, skin: number, keeper: boolean, seed: number, pants?: number) {
  const g = new THREE.Group();
  const bones = BONES.map(([name, , x, y, z]) => { const b = new THREE.Bone(); b.name = name; b.position.set(x, y, z); return b; });
  BONES.forEach(([, parent], i) => { if (parent >= 0) bones[parent]!.add(bones[i]!); });
  const mesh = new THREE.SkinnedMesh(body(shirt, skin, keeper, [0x1a1310, 0x3b2314, 0x0f0f12, 0x6a4522][seed % 4]!, pants), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.72 }));
  mesh.add(bones[0]!); mesh.updateMatrixWorld(true);
  mesh.bind(new THREE.Skeleton(bones));
  mesh.castShadow = mesh.receiveShadow = true;
  // The limbs leave the shape it had when it was made.
  mesh.frustumCulled = false;
  const shade = contact(1.5, 1.5, 0.5);
  g.add(mesh, shade);
  const by = Object.fromEntries(bones.map((b) => [b.name, b])) as Record<Bone, THREE.Bone>;
  const now = empty();
  let [kick, lunge, joy, planted, oldX, oldZ, turned] = [1, 1, 0, 0, 0, 0, 0];
  /** A dive, from 0 to 1, and to which side of the body: -1 or 1. The same for a fall. */
  let [dive, way, fall] = [1, 1, 1];
  const steps = new Steps({ base: 0.9, perSpeed: 0.27, wide: 0.15, lift: 0.09, liftFast: 0.34, fast: 7.5 });
  // The weight of the body: it leans to speed up, to brake and to turn, and it takes a moment to straighten.
  const [ahead, aside, hitX, hitZ] = [new Spring(1.7, 0.75), new Spring(1.7, 0.75), new Spring(2.1, 0.42), new Spring(2.1, 0.42)];
  const leg: Reach = { x: 0, z: 0, bend: 0, stretch: 0 };
  const [spot, back] = [new THREE.Vector3(), new THREE.Quaternion()];
  return {
    g, /** For the games that place the body by themselves, instead of calling `move`. */ bones: by,
    /** Which foot has just stepped, and where the feet are, for prints and dust. */ steps,
    kick() { kick = 0; },
    /** Puts a leg in to take the ball. */
    lunge() { lunge = 0; },
    /** The keeper throws itself to its left (-1) or to its right (1). */
    dive(side: -1 | 1) { dive = 0; way = side; },
    /** Somebody took the ball from it with a slide. */
    fall() { fall = 0; },
    /** Somebody ran into it, in the direction (x, z) of the world. Only for the eyes. */
    bump(x: number, z: number) { const [c, s] = [Math.cos(g.rotation.y), Math.sin(g.rotation.y)]; hitX.hit(Math.max(-3, Math.min(3, x * s + z * c))); hitZ.hit(-Math.max(-3, Math.min(3, x * c - z * s))); },
    move({ speed, cheer, sad, guard, now: t, dt, vx, vz, lookX, lookZ, flying, carry = 0, load = 0, raise = 0 }: Doing) {
      const angle = g.rotation.y;
      const [c, s] = [Math.cos(angle), Math.sin(angle)];
      const step = Math.max(dt, 1e-3);
      // What the speed changed since the last image, seen from the body. A jump to another place is not a push.
      const [px, pz] = [vx - oldX, vz - oldZ];
      const pushed = Math.hypot(px, pz) < 6 ? 1 / step : 0;
      oldX = vx; oldZ = vz;
      ahead.to(Math.max(-0.3, Math.min(0.3, (px * s + pz * c) * pushed * 0.012)), dt); aside.to(Math.max(-0.28, Math.min(0.28, (px * c - pz * s) * pushed * 0.014)), dt);
      hitX.to(0, dt); hitZ.to(0, dt);
      steps.move(g.position.x, g.position.z, angle, vx, vz, dt);
      const run = Math.min(1, speed / 7);
      // The arms go with the feet: when a foot lands, it is at its most forward.
      const stride = steps.phase * Math.PI * 2 + Math.PI / 2;
      kick = Math.min(1, kick + dt / 0.42); lunge = Math.min(1, lunge + dt / 0.5);
      joy += ((cheer ? 1 : 0) - joy) * Math.min(1, dt * 8);
      const p = empty();
      // Running: each leg pushes back straight, folds, and comes forward. A negative turn goes to the front.
      for (const [s, thigh, shin, foot, arm, fore] of [[0, 'thighL', 'shinL', 'footL', 'armR', 'foreR'], [Math.PI, 'thighR', 'shinR', 'footR', 'armL', 'foreL']] as const) {
        const a = stride + s;
        p[thigh][0] = (-Math.sin(a) * 0.82 - 0.24) * run; p[shin][0] = (0.32 + Math.max(0, Math.cos(a + 0.35)) * 1.5) * run + 0.06; p[foot][0] = (0.25 - Math.cos(a) * 0.28) * run;
        p[arm][0] = -Math.sin(a) * 0.95 * run + Math.sin(t / 900 + s + seed) * 0.04; p[fore][0] = -1.45 * run - 0.18;
      }
      p.armL[2] = -0.13 - 0.05 * run; p.armR[2] = 0.13 + 0.05 * run;
      p.chest[1] = Math.sin(stride) * 0.2 * run; p.hips[1] = -Math.sin(stride) * 0.11 * run; p.hips[0] = 0.13 * run + ahead.value + hitX.value; p.hips[2] = -aside.value + hitZ.value; p.chest[2] = aside.value * 0.45 - hitZ.value * 0.3; p.chest[0] = 0.06 * run + Math.sin(t / 750 + seed) * 0.018; p.head[0] = -0.12 * run; p.head[1] = -p.chest[1] * 0.8;
      p.rise = Math.abs(Math.cos(stride)) * 0.075 * run - 0.07 * run;
      if (guard > 0) { // Knees bent, arms open.
        for (const side of ['L', 'R'] as const) { const s = side === 'L' ? -1 : 1; p[`thigh${side}`][0] -= 0.5 * guard; p[`shin${side}`][0] += 0.85 * guard; p[`foot${side}`][0] -= 0.35 * guard; p[`thigh${side}`][2] = s * 0.2 * guard; p[`arm${side}`][2] = s * (0.13 + 0.75 * guard); p[`arm${side}`][0] -= 0.45 * guard; p[`fore${side}`][0] -= 0.5 * guard; }
        p.hips[0] += 0.22 * guard; p.rise -= 0.1 * guard;
      }
      if (kick < 1) { // The leg goes back and then through the ball, over what the body was doing.
        const over = Math.sin(Math.PI * Math.min(1, kick * 1.02)) ** 0.5;
        const swing = kick < 0.22 ? (kick / 0.22) * 0.9 : 0.9 - THREE.MathUtils.smoothstep(kick, 0.22, 0.55) * 2.2;
        p.thighR[0] = THREE.MathUtils.lerp(p.thighR[0], swing, over); p.shinR[0] = THREE.MathUtils.lerp(p.shinR[0], kick < 0.3 ? 1.35 : 0.12, over); p.footR[0] = 0.4 * over;
        p.armL[0] = THREE.MathUtils.lerp(p.armL[0], -swing * 0.9, over); p.armL[2] -= 0.55 * over; p.armR[2] += 0.45 * over; p.chest[1] = -swing * 0.35 * over; p.chest[0] -= 0.12 * over;
      }
      // Down on one side with the leg stretched, and up again.
      const reach = lunge < 1 ? Math.sin(Math.PI * lunge) ** 0.7 : 0;
      if (reach) {
        p.thighR[0] = THREE.MathUtils.lerp(p.thighR[0], -1.15, reach); p.shinR[0] = THREE.MathUtils.lerp(p.shinR[0], 0.15, reach); p.footR[0] = 0.35 * reach; p.thighL[0] = THREE.MathUtils.lerp(p.thighL[0], -0.75, reach); p.shinL[0] = THREE.MathUtils.lerp(p.shinL[0], 1.75, reach);
        p.hips[0] -= 0.3 * reach; p.chest[0] += 0.3 * reach; p.armL[2] -= 0.7 * reach; p.armR[2] += 0.7 * reach; p.rise -= 0.36 * reach;
      }
      if (carry > 0) for (const side of ['L', 'R'] as const) { const s = side === 'L' ? -1 : 1; const m = THREE.MathUtils.lerp; p[`arm${side}`][0] = m(p[`arm${side}`][0], -0.75, carry); p[`arm${side}`][2] = m(p[`arm${side}`][2], -s * 0.12, carry); p[`fore${side}`][0] = m(p[`fore${side}`][0], -1.15, carry); }
      if (load > 0) { p.thighR[0] += (0.75 - p.thighR[0]) * load; p.shinR[0] += (1.3 - p.shinR[0]) * load; p.armL[0] += (-0.9 - p.armL[0]) * load; p.armL[2] -= 0.4 * load; p.armR[2] += 0.4 * load; p.hips[0] += 0.08 * load; }
      if (raise > 0) { const m = THREE.MathUtils.lerp; p.armR = [m(p.armR[0], -3.0, raise), 0, m(p.armR[2], 0.12, raise)]; p.foreR[0] = m(p.foreR[0], -0.05, raise); }
      dive = Math.min(1, dive + dt / 1.05); fall = Math.min(1, fall + dt / 0.75);
      if (dive < 1) {
        // Off one leg, stretched in the air with both hands to the ball, down on its side, and up again.
        const out = THREE.MathUtils.smoothstep(dive, 0, 0.2) * (1 - THREE.MathUtils.smoothstep(dive, 0.68, 1));
        const m = THREE.MathUtils.lerp;
        const [near, far] = way > 0 ? (['R', 'L'] as const) : (['L', 'R'] as const);
        for (const side of ['L', 'R'] as const) { p[`arm${side}`] = [m(p[`arm${side}`][0], -2.75, out), 0, m(p[`arm${side}`][2], (side === 'L' ? 1 : -1) * 0.1, out)]; p[`fore${side}`][0] = m(p[`fore${side}`][0], -0.15, out); }
        p[`thigh${near}`][0] = m(p[`thigh${near}`][0], -0.15, out); p[`shin${near}`][0] = m(p[`shin${near}`][0], 0.25, out); p[`thigh${far}`][0] = m(p[`thigh${far}`][0], -0.85, out); p[`shin${far}`][0] = m(p[`shin${far}`][0], 1.25, out);
        p.hips[2] = m(p.hips[2], -way * 1.4, out); p.hips[0] = m(p.hips[0], 0, out); p.chest[0] = m(p.chest[0], -0.1, out); p.chest[1] = 0;
        p.rise += Math.sin(Math.PI * Math.min(1, dive / 0.42)) * 0.35 - THREE.MathUtils.smoothstep(dive, 0.18, 0.42) * out * 0.78;
      }
      if (fall < 1) { // Forward, on its hands, and up.
        const down = Math.sin(Math.PI * fall) ** 0.6;
        p.hips[0] += 1.15 * down; p.rise -= 0.62 * down; p.armL[0] = THREE.MathUtils.lerp(p.armL[0], -1.9, down); p.armR[0] = THREE.MathUtils.lerp(p.armR[0], -1.9, down); p.thighL[0] += 0.1 * down; p.shinL[0] += 0.7 * down; p.thighR[0] -= 0.5 * down; p.shinR[0] += 1.1 * down; p.head[0] -= 0.5 * down;
      }
      // The head goes after the ball, as far as a neck can; the shoulders help a little.
      const [lx, lz] = [lookX - g.position.x, lookZ - g.position.z];
      const near = Math.hypot(lx, lz);
      const want = near < 0.3 ? 0 : Math.max(-1.15, Math.min(1.15, Math.atan2(lx * c - lz * s, lx * s + lz * c)));
      turned += (want - turned) * Math.min(1, dt * 7);
      if (!sad) { p.head[1] += turned * 0.72 * (1 - joy); p.chest[1] += turned * 0.18 * (1 - joy); p.head[0] += near < 6 ? 0.2 * (1 - near / 6) : 0; }
      if (joy > 0.02) {
        const hop = Math.abs(Math.sin(t / 165));
        for (const side of ['L', 'R'] as const) { const s = side === 'L' ? -1 : 1; p[`arm${side}`][0] = THREE.MathUtils.lerp(p[`arm${side}`][0], -2.75 + Math.sin(t / 90 + s) * 0.18, joy); p[`arm${side}`][2] = THREE.MathUtils.lerp(p[`arm${side}`][2], -s * 0.28, joy); p[`fore${side}`][0] = THREE.MathUtils.lerp(p[`fore${side}`][0], -0.25, joy); p[`shin${side}`][0] += hop * 0.7 * joy; p[`thigh${side}`][0] -= hop * 0.35 * joy; }
        p.rise += hop * 0.6 * joy; p.head[0] = -0.3 * joy;
      }
      if (sad) { p.head[0] += 0.5; p.chest[0] += 0.18; p.armL[0] = p.armR[0] = -0.1; }
      // Every change of pose passes through the ones in between.
      const k = Math.min(1, dt * (kick < 1 || dive < 1 ? 34 : 17));
      for (const [name] of BONES) { const [n, want] = [now[name], p[name]]; for (const i of [0, 1, 2] as const) n[i] += (want[i] - n[i]) * k; by[name].rotation.set(...n); }
      now.rise += (p.rise - now.rise) * k;
      by.hips.position.y = 1.06 + now.rise;
      // The feet stay where they stepped; the legs do what they need to reach them. A kick, a jump or a tackle is not about the ground.
      planted += ((flying || kick < 1 || lunge < 1 || dive < 1 || fall < 1 || load > 0.05 || joy > 0.05 ? 0 : 1) - planted) * Math.min(1, dt * 14);
      if (planted < 0.02) return;
      back.copy(by.hips.quaternion).invert();
      LEGS.forEach(([thigh, shin, foot], i) => {
        const f = steps.feet[i as 0 | 1];
        const [dx, dz] = [f.x - g.position.x, f.z - g.position.z];
        const hip = by[thigh];
        spot.set(dx * c - dz * s, f.y + ANKLE - by.hips.position.y, dx * s + dz * c).applyQuaternion(back).sub(hip.position);
        reachFor(leg, spot.x, spot.y, spot.z, THIGH, SHIN);
        const mix = THREE.MathUtils.lerp;
        hip.rotation.set(mix(hip.rotation.x, leg.x, planted), mix(hip.rotation.y, 0, planted), mix(hip.rotation.z, leg.z, planted));
        by[shin].rotation.x = mix(by[shin].rotation.x, leg.bend, planted);
        // Flat on the grass; in the air, the toes hang and then come up to land on the heel.
        by[foot].rotation.x = mix(by[foot].rotation.x, -(by.hips.rotation.x + leg.x + leg.bend) + (f.down ? 0 : Math.sin(Math.PI * f.air) * 0.6 - f.air * 0.25), planted);
      });
    },
  };
}
export type Footballer = ReturnType<typeof footballer>;
