import * as THREE from 'three';
import type { Options } from '../../shared/arcade/protocol.ts';
import { ground, PARKS, type Park } from '../../shared/arcade/skate.ts';
import { footballer } from './footballer.ts';
import { at, dye, join, varnished } from './gfx/shapes.ts';
import type { Paint } from './looks.ts';
import { parkWorld, settingOf } from './parkWorld.ts';
import { contact, label } from './scene.ts';
import type { Fill } from './warm.ts';

export const COLORS = [0xe63b32, 0x2f7de1, 0xf2b81f, 0x20b26b, 0x9a4fd6, 0xff7f2a];
const SKINS = [0xd9a47a, 0x8d5a3a, 0xf0c7a0, 0xb97a50, 0x6b422a, 0xe6b48c];
const SIZE = 0.78;
/** From the ground to where the shoes stand. */
const TOP = 0.185;

/** The board points to +Z and stands on y = 0. It is the same upside down, seen from the front. */
function boardShape(second: number): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const [n, half] = [22, 0.56];
  const paint = new THREE.Color(second);
  for (const [y, grip] of [[TOP, true], [TOP - 0.028, false]] as const) {
    const [p, index]: [number[], number[]] = [[], []];
    for (let i = 0; i <= n; i++) {
      const z = (i / n) * 2 * half - half;
      const end = Math.max(0, Math.abs(z) - 0.36) / 0.2;
      const wide = 0.145 * Math.sqrt(Math.max(0, 1 - Math.max(0, (Math.abs(z) - 0.42) / 0.1401) ** 2));
      for (const s of [-1, -0.5, 0, 0.5, 1]) p.push(s * wide, y + end * end * 0.085 + (Math.abs(s) === 1 ? 0.012 : 0), z);
      if (i < n) for (let k = 0; k < 4; k++) { const a = i * 5 + k; index.push(a, a + 5, a + 1, a + 1, a + 5, a + 6); }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setIndex(index); g.computeVertexNormals();
    parts.push(dye(g, grip ? '#17191d' : (x, _, z) => (Math.abs(Math.abs(z) - 0.16) < 0.035 || Math.abs(x + z * 0.35) < 0.035 ? '#fbf6ea' : paint)));
  }
  for (const z of [-0.33, 0.33]) {
    parts.push(dye(new THREE.BoxGeometry(0.09, 0.05, 0.13).translate(0, 0.135, z), '#aeb6bf'), dye(new THREE.CylinderGeometry(0.02, 0.02, 0.27, 8).rotateZ(Math.PI / 2).translate(0, 0.07, z), '#c9d0d8'));
    for (const x of [-0.125, 0.125]) parts.push(dye(new THREE.CylinderGeometry(0.07, 0.07, 0.066, 16).rotateZ(Math.PI / 2).translate(x, 0.07, z), '#f6efdc'), dye(new THREE.CylinderGeometry(0.028, 0.028, 0.07, 10).rotateZ(Math.PI / 2).translate(x, 0.07, z), paint));
  }
  for (const g of parts) g.deleteAttribute('uv');
  return join(parts);
}
function helmetShape(main: number): THREE.BufferGeometry {
  const paint = new THREE.Color(main);
  const shell = new THREE.SphereGeometry(0.262, 24, 12, 0, Math.PI * 2, 0, Math.PI * 0.56).scale(0.94, 0.98, 1.06).translate(0, 0.262, -0.012);
  return join([dye(shell, (x, y) => (Math.abs(x) < 0.035 && y > 0.3 ? '#fbf6ea' : paint)), dye(new THREE.TorusGeometry(0.252, 0.018, 6, 26).rotateX(Math.PI / 2).scale(0.96, 1, 1.07).translate(0, 0.218, -0.012), '#1c1f24'),
    ...[-1, 1].map((s) => dye(at(new THREE.BoxGeometry(0.012, 0.25, 0.03), s * 0.178, 0.12, 0.05, 0.15, 0, s * 0.22), '#1c1f24'))]);
}
/** A pad for knees and elbows. */
const padShape = (r: number) => dye(new THREE.SphereGeometry(r, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.62).rotateX(Math.PI / 2).scale(1, 1.25, 0.62), (_, y) => (Math.abs(y) < r * 0.45 ? '#3b424b' : '#1c1f24'));

export interface Riding {
  /** Turning it, -1 to 1. */ steer: number; speed: number; vy: number; air: boolean; rail: boolean; pushing: boolean;
  /** 0 = on the board; then from 0 to 1, falling and getting up. */ fall: number; /** Turn of the board on its own, 0 to 1. */ flip: number;
  /** 1 when the body looks where it goes, -1 when it goes backwards. */ way: number; happy: boolean; now: number; dt: number;
}
const { lerp, smoothstep, clamp } = THREE.MathUtils;
const LIMB = 0.45;
const [ax, ay, az, m4, qa, qb, qc, hip, foot] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Matrix4(), new THREE.Quaternion(), new THREE.Quaternion(), new THREE.Quaternion(), new THREE.Vector3(), new THREE.Vector3()];
const [X, EULER] = [new THREE.Vector3(1, 0, 0), new THREE.Euler()];

export function skaterModel(seat: number, paint: Paint | null) {
  const [main, second] = [paint?.main ?? COLORS[seat % COLORS.length]!, paint?.second ?? COLORS[(seat + 2) % COLORS.length]!];
  const g = new THREE.Group();
  /** Follows the slope of the ground. */
  const lean = new THREE.Group();
  const board = new THREE.Group();
  const wood = varnished(0.42, 0.6);
  const deck = new THREE.Mesh(boardShape(second), wood);
  deck.castShadow = true; deck.position.y = -TOP * 0.7; board.add(deck);
  const player = footballer(main, SKINS[seat % SKINS.length]!, false, seat);
  const { bones } = player;
  // Its own shadow would jump with it.
  player.g.children[1]!.visible = false;
  // Riders stand sideways on the board.
  const body = new THREE.Group();
  body.scale.setScalar(SIZE); body.rotation.y = -Math.PI / 2; body.add(player.g);
  const helmet = new THREE.Mesh(helmetShape(second), wood);
  helmet.castShadow = true; bones.head.add(helmet);
  const knee = padShape(0.125);
  for (const b of ['shinL', 'shinR'] as const) { const m = new THREE.Mesh(knee, wood); m.position.set(0, -0.01, 0.07); bones[b].add(m); }
  const elbow = padShape(0.095);
  for (const b of ['foreL', 'foreR'] as const) { const m = new THREE.Mesh(elbow, wood); m.position.set(0, 0, -0.05); m.rotation.y = Math.PI; bones[b].add(m); }
  lean.add(board, body); g.add(lean);
  const shade = contact(1.5, 1.7, 0.55);
  /** What the body is doing now; each change of pose passes through the ones in between. */
  const is = { crouch: 0.2, push: 0, tuck: 0, open: 0.4, twist: 0.4, tilt: 0, down: 0, grind: 0, joy: 0, nose: 0, way: 1 };
  let stroke = seat;
  const normal = new THREE.Vector3(0, 1, 0);
  /** Puts a shoe in its place: the knee goes where both halves of the leg meet, always to the front. */
  const step = (side: -1 | 1, x: number, y: number, z: number, turn: number) => {
    const [thigh, shin, shoe] = side < 0 ? [bones.thighL, bones.shinL, bones.footL] : [bones.thighR, bones.shinR, bones.footR];
    qa.copy(bones.hips.quaternion);
    foot.set(x, y, z).sub(bones.hips.position).applyQuaternion(qb.copy(qa).invert()).sub(hip.set(side * 0.16, -0.05, 0));
    const far = clamp(foot.length(), 0.25, LIMB * 1.985);
    ay.copy(foot).normalize().negate(); az.set(side * 0.35, 0, 1); ax.crossVectors(ay, az).normalize(); az.crossVectors(ax, ay);
    const bend = Math.acos(far / (2 * LIMB));
    thigh.quaternion.setFromRotationMatrix(m4.makeBasis(ax, ay, az)).multiply(qb.setFromAxisAngle(X, -bend));
    shin.quaternion.setFromAxisAngle(X, bend * 2);
    qc.copy(qa).multiply(thigh.quaternion).multiply(shin.quaternion).invert();
    shoe.quaternion.copy(qc).multiply(qb.setFromEuler(EULER.set(0, turn, 0)));
  };
  return {
    g, lean, board, shade,
    pose({ steer, speed, vy, air, rail, pushing, fall, flip, way, happy, now, dt }: Riding) {
      const k = (rate: number) => 1 - Math.exp(-rate * dt);
      const to = (key: keyof typeof is, want: number, rate = 11) => { is[key] += (want - is[key]) * k(rate); };
      const falling = fall > 0;
      // Going fast it only pushes now and then.
      stroke = pushing && !air && !falling ? (stroke + dt * 1.15) % 1 : is.push < 0.05 ? 0 : (stroke + dt * 1.15) % 1;
      to('push', pushing && !air && !rail && !falling && speed < 10.8 ? 1 : 0, 8);
      to('tuck', air ? clamp(0.55 + Math.abs(vy) * -0.03 + (flip ? 0.4 : 0), 0.15, 0.95) : 0, air ? 12 : 16);
      to('crouch', falling ? 0.5 : rail ? 0.55 : air ? 0.35 : is.push > 0.5 ? 0.24 : 0.36 + Math.min(0.12, Math.abs(steer) * 0.12), air ? 9 : 15);
      to('open', rail ? 1.5 : air ? 1.15 : 0.5 + Math.abs(steer) * 0.35, 9);
      to('grind', rail ? 1 : 0, 14); to('joy', happy ? 1 : 0, 7); to('way', way, 9);
      to('tilt', falling || air ? 0 : steer * Math.min(1, speed / 7), 9);
      to('nose', air ? clamp(vy * 0.07, -0.25, 0.45) : 0, 12);
      to('twist', rail ? 0.1 : 0.45, 8);
      is.down = falling ? smoothstep(fall, 0, 0.22) * (1 - smoothstep(fall, 0.66, 0.97)) : 0;
      const { down, tuck, push, crouch, tilt, joy, grind } = is;

      const roll = falling ? smoothstep(fall, 0, 0.35) * (1 - smoothstep(fall, 0.7, 0.92)) : 0;
      const pop = Math.sin(Math.min(1, flip) * Math.PI) * 0.12;
      const lift = tuck * 0.3;
      // The wheels go on both sides of the rail.
      board.position.set(0, TOP * 0.7 + lift - pop - grind * 0.075 + roll * 0.06, roll * is.way * -1.5);
      board.rotation.set(-is.nose - Math.sin(now / 90) * grind * 0.03, roll * 2.2, -flip * Math.PI * 2 + tilt * -0.1 + roll * 2.4);
      lean.rotation.z = tilt * 0.24 * is.way;

      // The body, in its own space: +X is the front of the board and +Z its toes.
      const on = (TOP + lift - grind * 0.075) / SIZE;
      const wave = Math.sin(now / 420 + seat) * 0.012;
      const { hips, chest, head } = bones;
      const swing = Math.sin(stroke * Math.PI * 2);
      const high = lerp(on + 1.06 - crouch * 0.72 - tuck * 0.2 + wave + push * 0.06, 0.34, down);
      hips.position.set(is.way * (0.05 * push + down * 0.75), high, -0.06 - crouch * 0.18 + tilt * 0.12 * is.way + down * 0.05);
      hips.rotation.set(0.16 + crouch * 0.42 - down * 0.75, is.way * (0.3 * push + is.twist * 0.25), -is.way * (0.1 * push) + is.nose * 0.3);
      chest.rotation.set(0.1 + crouch * 0.38 + push * 0.12 - down * 0.35 - joy * 0.35, is.way * (is.twist * 0.5 + push * 0.35), Math.sin(now / 130) * 0.07 * grind);
      // The head looks where it goes.
      head.rotation.set(-0.12 - crouch * 0.45 + down * 0.35, is.way * (1.02 - push * 0.35) * (1 - down * 0.7), 0);
      const { open } = is;
      for (const s of [-1, 1] as const) {
        const [arm, fore] = s < 0 ? [bones.armL, bones.foreL] : [bones.armR, bones.foreR];
        const w = Math.sin(now / 160 + s) * grind * 0.16;
        arm.rotation.set(lerp(-0.3 - crouch * 0.3 - push * swing * s * 0.6, -0.7, down) - joy * 1.9, 0, s * lerp(lerp(open + w, 0.35, joy), 0.9, down));
        fore.rotation.set(lerp(-0.55, -0.35, down) + joy * 0.35, 0, s * 0.12);
      }
      if (down > 0.02) { // Sitting on the floor, with the legs forward.
        for (const s of [-1, 1] as const) step(s, hips.position.x + s * 0.26, lerp(on + 0.12, 0.14, down), lerp(0, 0.78, down), s * 0.25);
        return;
      }
      const [front, rear] = is.way >= 0 ? [1, -1] as const : [-1, 1] as const;
      const ankle = on + 0.115 + pop * 1.4;
      step(front, front * lerp(0.4, 0.22, push), ankle + Math.max(0, is.nose) * 0.22, 0, front * lerp(0.25, 0.9, push));
      // The other foot leaves the board, steps on the ground beside it and goes back.
      const t = stroke;
      const [reach, up] = t < 0.55 ? [lerp(0.3, -0.75, t / 0.55), 0] : [lerp(-0.75, 0.3, smoothstep(t, 0.55, 1)), Math.sin(((t - 0.55) / 0.45) * Math.PI) * 0.26];
      step(rear, lerp(rear * 0.4, is.way * reach, push), lerp(ankle - Math.max(0, is.nose) * 0.1, 0.12 + up, push), push * 0.34, lerp(rear * 0.15, is.way * 1.3, push));
    },
    /** Tilts it with the ground at that place, or straightens it in the air. `yaw`: where the body looks. */
    settle(park: Park, x: number, y: number, z: number, yaw: number, flat: boolean, dt: number) {
      g.position.set(x, y, z);
      ay.set(0, 1, 0);
      const [e, floor] = [0.3, ground(park, x, z)];
      az.set(ground(park, x - e, z) - ground(park, x + e, z), 2 * e, ground(park, x, z - e) - ground(park, x, z + e)).normalize();
      // The shadow stays on the ground.
      shade.position.set(x, floor + 0.035, z); shade.quaternion.setFromUnitVectors(ay, az);
      shade.scale.setScalar(clamp(1 - (y - floor) * 0.16, 0.35, 1));
      // The slope is smooth and the turn is exact.
      normal.lerp(flat ? ay : az, 1 - Math.exp(-(flat ? 9 : 24) * dt)).normalize();
      g.quaternion.setFromUnitVectors(ay, normal).multiply(qb.setFromEuler(EULER.set(0, yaw, 0)));
    },
  };
}
export type SkaterModel = ReturnType<typeof skaterModel>;

export const fill = (options: Options): Fill => {
  const id = Object.hasOwn(PARKS, options.park ?? '') ? options.park! : 'playa';
  return {
    setting: settingOf(id),
    add: (stage) => {
      const m = skaterModel(0, null);
      m.settle(PARKS[id]!, 0, 0, 15.5, Math.PI, false, 1);
      m.pose({ steer: 0, speed: 0, vy: 0, air: false, rail: false, pushing: false, fall: 0, flip: 0, way: 1, happy: false, now: 0, dt: 1 });
      const world = parkWorld(stage, id);
      world.move(0);
      stage.camera.position.set(3, 4, 22); stage.camera.lookAt(0, 1, 8);
      stage.scene.add(world.g, m.g, m.shade, label('gmo'));
    },
  };
};
