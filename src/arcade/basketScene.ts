import * as THREE from 'three';
import { ARC, BALL_R, BOARD, COURT, HOOP, type Move } from '../../shared/arcade/basket.ts';
import { randomOf } from '../../shared/arcade/land.ts';
import { footballer } from './footballer.ts';
import { READY } from './gfx/bake.ts';
import { drift } from './gfx/particles.ts';
import type { Volume } from './gfx/post.ts';
import { at, dye, join, plain, stone, tube, varnished } from './gfx/shapes.ts';
import { crystal, lapped, openSea, waveAt } from './gfx/water.ts';
import type { Paint } from './looks.ts';
import { contact, type Setting, type Stage } from './scene.ts';
import type { Fill } from './warm.ts';

export const SHIRTS = [0x12a566, 0xd93a34] as const;
/** Height of the sea under the court. */
const SEA = -2.3;
/** The platform: half its size to the sides, and where it ends at the back and at the front. */
const DECK = { x: 18, back: -15.6, front: 10.6 };

const LAMPS = [[-17, -10.4], [17, -10.4], [-17.4, 4], [17.4, 4]].map(([x, z]) => ({ from: new THREE.Vector3(x, 8.2, z), to: new THREE.Vector3(x! * 0.45, 0, z! * 0.2) }));
/** The cones of light of the lamps, and the mist that the sun lights over the water. */
const air: Volume = {
  far: 90,
  uniforms: { uFrom: { value: LAMPS.map((l) => l.from) }, uTo: { value: LAMPS.map((l) => l.to.clone().sub(l.from).normalize()) } },
  code: /* glsl */`uniform vec3 uFrom[4]; uniform vec3 uTo[4];
    vec4 medium(vec3 p, vec3 dir) {
      if (p.y < ${SEA.toFixed(1)} || p.y > 10.) return vec4(0.);
      float mist = .4 + .9 * fbm3(p * vec3(.13, .3, .13) + vec3(uTime * .16, -uTime * .02, uTime * .06)); float sum = 0.;
      for (int i = 0; i < 4; i++) { vec3 v = p - uFrom[i]; float l = length(v); float c = dot(v / l, uTo[i]); sum += smoothstep(.86, .98, c) / (1. + l * l * .03) * (.4 + .8 * pow(max(0., dot(dir, -v / l)), 5.)); }
      float mu = max(0., dot(dir, uSun)); float out_ = smoothstep(${(DECK.x - 3).toFixed(1)}, ${(DECK.x + 10).toFixed(1)}, max(abs(p.x), abs(p.z + 2.5) + 4.)); float low = smoothstep(2.4, ${SEA.toFixed(1)}, p.y) * out_ * mist * mist;
      return vec4(vec3(1.15, .80, .46) * sum * mist * .05 + vec3(1.1, .66, .36) * low * (.002 + .02 * mu * mu * mu * mu), low * .004);
    }`,
};
/** The last hour of sun, which is behind the court. */
export const SETTING: Setting = {
  surfaces: ['concrete', 'water'],
  weather: { height: 11, turn: 203, haze: 0.85, power: 0.23, clouds: 0.4, fog: 0.0013, thin: 0.02, ground: 0x4a5a63 },
  grade: { exposure: 1.3, saturation: 1.14, contrast: 1.03, dark: [0.96, 0.99, 1.07], light: [1.04, 1, 0.95], bloom: 0.11, glow: 2.4, rays: 0.5, heat: 0 },
  volume: () => air, near: 0.4, far: 1200, ambient: 1.75, field: [22, 19],
};

/** Planks around, and the painted court with its lines: worked out for each point, so they are sharp from anywhere. */
function floor(stage: Stage): THREE.Mesh {
  const base = stage.bake.surface('concrete');
  const m = new THREE.MeshStandardMaterial();
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, stage.bake.noise, { aMap: { value: base.map }, aNormal: { value: base.normal }, aOrm: { value: base.orm } });
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vAt;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvAt = position.xz;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nprecision highp int; varying vec2 vAt; uniform sampler2D aMap, aNormal, aOrm; ${READY} vec3 landNormal; float landRough;
      float boxOf(vec2 p, vec2 b) { vec2 d = abs(p) - b; return length(max(d, 0.)) + min(max(d.x, d.y), 0.); }`)
      .replace('#include <map_fragment>', /* glsl */`
        vec2 p = vAt, f = vec2(${COURT.x.toFixed(2)}, ${COURT.z.toFixed(2)}); vec2 far = fwidth(p); float px = max(far.x, far.y);
        vec4 na = texture2D(aNormal, p * .3); float grain = texture2D(aMap, p * .3).g / .4; float broad = cloudy(p / 34.); float wear = cloudy2(p / 9.); vec2 bend = (na.xy * 2. - 1.) * .5;
        // Planks: each one with its own tone and veins, and a dark gap between them.
        float row = p.y / .32; float id = floor(row); float cut = p.x / 3.2 + fract(id * .37) * 3.; float tone = fract(sin(id * 12.99 + floor(cut) * 78.2) * 43758.5);
        float vein = cloudy2(vec2(p.x * .06 + tone * 5., p.y * 1.1)); float e1 = px / .32; float gap = smoothstep(.05 + e1, .02, min(fract(row), 1. - fract(row))) / (1. + e1 * 4.); gap = max(gap, smoothstep(.008 + px * .3, .002, min(fract(cut), 1. - fract(cut))) / (1. + px * 20.));
        vec3 color = mix(vec3(.26, .165, .095), vec3(.43, .30, .185), tone * .55 + vein * .5) * (1. - gap * .75); float rough = .78; bend.y += (fract(row) - .5) * .1;
        // The court is painted over a smooth base.
        float in_ = boxOf(p, f + .9); float onto = smoothstep(px, -px, in_);
        vec2 q = vec2(${HOOP.x.toFixed(2)} - abs(p.x), p.y); float arc = max(length(q) - ${ARC.r.toFixed(2)}, abs(p.y) - ${ARC.z.toFixed(2)}); if (q.x < 0.) arc = abs(p.y) - ${ARC.z.toFixed(2)};
        float key = boxOf(vec2(f.x - abs(p.x) - 2.9, p.y), vec2(2.9, 2.45)); float ring = length(p) - 1.8;
        vec3 paint = vec3(.045, .15, .27); paint = mix(paint, vec3(.075, .30, .42), smoothstep(px, -px, max(arc, boxOf(p, f)))); paint = mix(paint, vec3(.74, .42, .10), smoothstep(px, -px, min(key, ring)));
        paint = mix(vec3(.035, .085, .15), paint, smoothstep(px, -px, boxOf(p, f)));
        float d = abs(boxOf(p, f)); d = min(d, max(abs(p.x), abs(p.y) - f.y)); d = min(d, abs(ring)); d = min(d, max(abs(arc), abs(p.x) - f.x)); d = min(d, max(abs(key), abs(p.x) - f.x));
        d = min(d, max(abs(length(vec2(f.x - 5.8 - abs(p.x), p.y)) - 1.8), abs(p.x) - f.x + 5.8)); d = min(d, max(abs(length(q) - 1.25), -q.x));
        paint = mix(paint, vec3(.86, .88, .84), smoothstep(.035 + px, .035 - px * .4, d) * .95); paint *= (.72 + grain * .34) * (.86 + broad * .28); paint = mix(paint, vec3(.30, .29, .27) * grain, smoothstep(.66, .86, wear) * .35);
        color = mix(color * (.8 + broad * .4), paint, onto); landRough = mix(rough, .6 + wear * .22, onto); bend = mix(bend, (na.xy * 2. - 1.) * .22, onto);
        diffuseColor.rgb *= color; landNormal = normalize(vec3(bend.x, 1., bend.y));`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = landRough;').replace('#include <normal_fragment_maps>', 'normal = normalize((viewMatrix * vec4(landNormal, 0.)).xyz);');
  };
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(DECK.x * 2, DECK.front - DECK.back).rotateX(-Math.PI / 2).translate(0, 0, (DECK.front + DECK.back) / 2), m);
  mesh.receiveShadow = true;
  return mesh;
}

const box = (w: number, h: number, d: number, x: number, y: number, z: number, color: THREE.ColorRepresentation, rx = 0, ry = 0, rz = 0) => dye(at(new THREE.BoxGeometry(w, h, d), x, y, z, rx, ry, rz), color);

/** Ring, board and post, with a net that moves when the ball goes through it. */
function basketOf(side: 1 | -1, time: THREE.IUniform<number>) {
  const g = new THREE.Group();
  g.rotation.y = side > 0 ? 0 : Math.PI;
  const { x, y, r } = HOOP;
  const [mid, tall] = [(BOARD.low + BOARD.high) / 2, BOARD.high - BOARD.low];
  const team = SHIRTS[side > 0 ? 0 : 1]!;
  const face = BOARD.x - 0.035;
  const line = (w: number, h: number, yy: number, z: number, color: THREE.ColorRepresentation) => box(0.012, h, w, face, yy, z, color);
  const post = '#24303b';
  const steel = new THREE.Mesh(join([
    box(0.06, tall, BOARD.half * 2, BOARD.x, mid, 0, '#eef1ee'),
    ...[-1, 1].flatMap((s) => [line(0.07, tall, mid, s * (BOARD.half - 0.035), team), line(0.05, 0.46, y + 0.33, s * 0.3, '#22282e')]), line(BOARD.half * 2, 0.07, BOARD.high - 0.035, 0, team), line(BOARD.half * 2, 0.07, BOARD.low + 0.035, 0, team), line(0.65, 0.05, y + 0.56, 0, '#22282e'), line(0.65, 0.05, y + 0.1, 0, '#22282e'),
    dye(new THREE.TorusGeometry(r + 0.012, 0.022, 10, 36).rotateX(Math.PI / 2).translate(x, y, 0), '#ff5a1e'), box(BOARD.x - x - r, 0.05, 0.16, (BOARD.x + x + r) / 2, y - 0.02, 0, '#ff5a1e'),
    dye(tube([{ at: [16.1, 0, 0], r: 0.17 }, { at: [16, 2, 0], r: 0.15 }, { at: [15.4, 3.2, 0], r: 0.13 }, { at: [BOARD.x + 0.05, mid, 0], r: 0.08 }], 12), post), dye(tube([{ at: [15.9, 2.2, 0], r: 0.06 }, { at: [BOARD.x + 0.05, BOARD.high - 0.2, 0], r: 0.05 }], 8), post),
    // Padding, with the color of the team that shoots here.
    dye(tube([{ at: [16.1, 0.05, 0], r: 0.3 }, { at: [16.02, 1.75, 0], r: 0.28 }], 12), team), box(1, 0.14, 1, 16.1, 0.07, 0, '#2b333b'),
  ]), varnished(0.35, 0.6));
  steel.castShadow = steel.receiveShadow = true;
  const push = { uTime: time, uForce: { value: 0 } };
  const net = new THREE.Mesh(new THREE.CylinderGeometry(r, r * 0.62, 0.52, 20, 8, true), new THREE.ShaderMaterial({
    side: THREE.DoubleSide, transparent: true, depthWrite: false, uniforms: push,
    vertexShader: 'uniform float uTime, uForce; varying vec2 vAt; void main() { vec3 p = position; float k = .5 - p.y / .52; p.xz *= 1. + uForce * .7 * sin(k * 3.14159) * k; p.y -= uForce * .10 * k; p.x += (sin(uTime * 1.3 + p.y * 3.) * .018 + uForce * sin(uTime * 19.) * .05) * k; p.z += (cos(uTime * 1.1) * .018 + uForce * cos(uTime * 23.) * .04) * k; vAt = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.); }',
    fragmentShader: 'varying vec2 vAt; void main() { vec2 p = vec2(vAt.x * 12., vAt.y * 4.5); p = vec2(p.x + p.y, p.x - p.y) * .5; vec2 w = fwidth(p) + .001; vec2 g = abs(fract(p) - .5); vec2 l = smoothstep(.5 - .10 - w, vec2(.5 - .10) + w * .2, g); float a = max(l.x, l.y); a = mix(a, .4, smoothstep(.35, 1.1, max(w.x, w.y))); gl_FragColor = vec4(vec3(1.3, 1.22, 1.1), a * .92); }',
  }));
  net.position.set(x, y - 0.27, 0); net.renderOrder = 3;
  g.add(steel, net);
  let [shift, speed] = [0, 0];
  return {
    g,
    /** The ball went in: `force` is 1 for a normal basket. */
    hit(force = 1) { speed = 13 * force; },
    /** A spring: it goes back to its place with some swings. */
    move(dt: number) { const s = Math.min(dt, 0.033); speed += (-160 * shift - 7 * speed) * s; shift += speed * s; push.uForce.value = shift; },
  };
}

/** People made of one shape, sitting on the steps. The graphics card makes them jump, each at their own time. */
function crowd(stage: Stage, places: THREE.Vector3[]) {
  const shape = join([dye(new THREE.CapsuleGeometry(0.2, 0.34, 2, 7).translate(0, 0.42, 0), '#ffffff'), dye(new THREE.SphereGeometry(0.15, 9, 7).translate(0, 0.9, 0), '#c99873'), ...[-1, 1].map((s) => dye(at(new THREE.CapsuleGeometry(0.055, 0.34, 2, 5), s * 0.26, 0.56, 0.02), '#f0f0f0'))]);
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 });
  const uJoy = { value: new THREE.Vector2(0.12, 0.12) };
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, { uTime: stage.time, uJoy });
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec2 fan; uniform float uTime; uniform vec2 uJoy;')
      .replace('#include <color_vertex>', '#include <color_vertex>\nif (position.y > .745) vColor.rgb = mix(vec3(.13, .06, .035), vec3(.62, .36, .22), fract(fan.x * 7.3)) * (position.z < -.02 || position.y > .99 ? .3 : 1.);')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
      float joy = fan.y < .5 ? uJoy.x : uJoy.y; float beat = abs(sin(uTime * (3.2 + joy * 3.) + fan.x * 6.28)); transformed.y += beat * joy * .42; transformed.x += sin(uTime * 1.1 + fan.x * 20.) * .05;
      if (abs(position.x) > .19 && position.y < .8) { transformed.y += joy * .62 * smoothstep(.3, .75, joy); transformed.z += joy * .1; }`);
  };
  const all = new THREE.InstancedMesh(shape, m, places.length);
  const rand = randomOf(33);
  const fans = new Float32Array(places.length * 2);
  const [mat, q, up, tint] = [new THREE.Matrix4(), new THREE.Quaternion(), new THREE.Vector3(0, 1, 0), new THREE.Color()];
  places.forEach((p, i) => {
    const team = rand() < 0.5 ? 0 : 1;
    fans.set([rand(), team], i * 2);
    const k = 0.95 + rand() * 0.2;
    all.setMatrixAt(i, mat.compose(p, q.setFromAxisAngle(up, (rand() - 0.5) * 0.5), new THREE.Vector3(k, k, k)));
    all.setColorAt(i, rand() < 0.45 ? tint.set(SHIRTS[team]!) : tint.setHSL(rand(), 0.35 + rand() * 0.35, 0.35 + rand() * 0.45));
  });
  shape.setAttribute('fan', new THREE.InstancedBufferAttribute(fans, 2));
  all.computeBoundingSphere();
  return { all, joy: uJoy.value };
}

/** Half a ship: a hull with its deck, and a mast with a sail or a cabin. */
function boat(sail: boolean, color: THREE.ColorRepresentation): THREE.BufferGeometry {
  const hull = tube([[-2.6, 0.02, 0.5], [-2.5, 0.75, 0.42], [-1, 1, 0.55], [0.8, 0.95, 0.6], [2.2, 0.5, 0.55], [3.1, 0.05, 0.35]].map(([z, r, f]) => ({ at: [0, 0.35 + Math.max(0, z!) * 0.08, z!] as const, r: r!, f: f! })), 14);
  const parts = [dye(hull, (_, y) => (y < 0.2 ? '#7b2a22' : y > 0.78 ? '#b98a55' : color))];
  if (sail) {
    const cloth = (points: number[][]) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(points.flat(), 3)); g.computeVertexNormals(); return g; };
    parts.push(dye(tube([{ at: [0, 0.6, 0.4], r: 0.07 }, { at: [0, 7, 0.4], r: 0.04 }], 7), '#8a6a45'), dye(cloth([[0, 1.4, 0.3], [0, 6.8, 0.35], [0.35, 1.5, -2.5]]), '#f7ecd9'), dye(cloth([[0, 6.4, 0.5], [0, 1.2, 0.6], [0.3, 1.2, 2.8]]), '#f2dcc0'));
  } else parts.push(box(1.1, 0.95, 1.4, 0, 1.3, -0.4, '#f0ede4'), box(1.3, 0.1, 1.7, 0, 1.82, -0.4, '#c9502c'), box(1.12, 0.35, 0.9, 0, 1.45, -0.05, '#22323d'), dye(tube([{ at: [0, 1.8, -0.8], r: 0.04 }, { at: [0, 3.2, -0.8], r: 0.02 }], 6), '#6b5236'));
  return join(parts);
}

/** Everything that is not a player or the ball. */
export function pier(stage: Stage) {
  const { quality, time } = stage;
  const { power } = SETTING.weather;
  const g = new THREE.Group();
  // The sky behind the camera, so that the faces are not in the dark.
  const front = new THREE.DirectionalLight(0xffe2c4, 1.5);
  front.position.set(6, 9, 20);
  g.add(front);
  const hoops = [basketOf(-1, time), basketOf(1, time)] as const;
  g.add(floor(stage), openSea(stage, { reach: 1100, level: SEA, power, tall: 1, bottom: () => -14 }), ...hoops.map((h) => h.g));

  // What holds the platform: beams and posts in the water, which throws its light on them.
  const wood = lapped(plain(0.86), stage, SEA, 3.2, 1.3);
  const [middle, deep] = [(DECK.front + DECK.back) / 2, DECK.front - DECK.back];
  const under: THREE.BufferGeometry[] = [box(DECK.x * 2, 0.3, 0.3, 0, -0.17, DECK.front - 0.15, '#5a3d25'), box(DECK.x * 2, 0.3, 0.3, 0, -0.17, DECK.back + 0.15, '#5a3d25'), ...[-1, 1].map((s) => box(0.3, 0.3, deep, s * (DECK.x - 0.15), -0.17, middle, '#5a3d25'))];
  const leg = (x: number, z: number, top = -0.02, r = 0.24) => dye(tube([{ at: [x, top, z], r }, { at: [x, SEA + 0.5, z], r: r * 1.04 }, { at: [x, SEA - 4, z], r: r * 1.2 }], 10), (_, y) => (y < SEA + 0.3 ? '#2c3a2c' : y < SEA + 1 ? '#54432f' : '#7a5636'));
  for (let x = -DECK.x + 0.6; x <= DECK.x; x += (DECK.x * 2 - 1.2) / 8) for (const z of [DECK.front - 0.5, DECK.back + 0.5]) under.push(leg(x, z));
  for (let z = DECK.back + 5; z < DECK.front - 2; z += 5) for (const s of [-1, 1]) under.push(leg(s * (DECK.x - 0.5), z), box(0.12, 0.12, 5.6, s * (DECK.x - 0.5), -1.2, z - 2.5, '#6b4a2e', 0.35));
  // A walkway toward the beach, with its rail.
  for (let i = 0; i < 15; i++) { const z = DECK.back - 2 - i * 4; under.push(box(4.4, 0.16, 3.94, -11, -0.12, z, i % 2 ? '#8a6643' : '#7d5b3a'), leg(-13, z, 1, 0.13), leg(-9, z, 1, 0.13), ...[-13, -9].map((x) => box(0.07, 0.07, 4, x, 0.95, z, '#d8c7a4'))); }
  // Rocks where the waves break, and buoys.
  const rand = randomOf(12);
  for (const [x, z, k] of [[-27, -9, 2.4], [-30, -13, 3.6], [27, -21, 3], [31, -18, 4.2], [-24, 8, 1.4], [24, 6, 1.2]] as const) under.push(dye(at(stone([k, k * 0.8, k * 0.9], quality.tier === 'low' ? 2 : 3, x, 0.6), x, SEA - 0.2, z, 0, rand() * 6), (_, y) => (y < SEA + 0.35 ? '#33392f' : '#8b7c6b')));
  const piles = new THREE.Mesh(join(under), wood);
  piles.castShadow = piles.receiveShadow = true;
  g.add(piles);

  // Steps for the people, lamps, a low rail and the strings of light bulbs.
  const solid: THREE.BufferGeometry[] = [];
  const bulbs: THREE.BufferGeometry[] = [];
  const seats: THREE.Vector3[] = [];
  for (let r = 0; r < 3; r++) {
    const [y, z] = [0.42 + r * 0.46, -11.6 - r * 1.05];
    for (const s of [-1, 1]) { solid.push(box(11.5, 0.12, 0.95, s * 6.6, y, z, r % 2 ? '#c08a55' : '#b37c49'), box(11.5, 0.3, 0.06, s * 6.6, y - 0.2, z + 0.45, s < 0 ? '#1f7f68' : '#b4513c')); for (let x = 1.4; x < 12; x += 0.82) if (rand() < 0.88 * Math.max(0.6, quality.detail)) seats.push(new THREE.Vector3(s * x, y + 0.05, z)); for (const x of [1.2, 6.6, 12]) solid.push(box(0.12, y, 0.12, s * x, y / 2, z, '#3a434b')); }
  }
  for (const { from, to } of LAMPS) {
    solid.push(dye(tube([{ at: [from.x * 1.02, 0, from.z], r: 0.13 }, { at: [from.x * 1.02, from.y + 0.2, from.z], r: 0.07 }], 9), '#27323c'));
    const look = new THREE.Matrix4().lookAt(to, from, new THREE.Vector3(0, 1, 0)).setPosition(from);
    solid.push(dye(new THREE.CylinderGeometry(0.2, 0.42, 0.42, 14).rotateX(Math.PI / 2).translate(0, 0, -0.16).applyMatrix4(look), '#27323c'));
    bulbs.push(dye(new THREE.CircleGeometry(0.34, 16).translate(0, 0, 0.06).applyMatrix4(look), '#ffffff'));
  }
  const rail = (from: [number, number], to: [number, number], posts: number) => { for (let i = 0; i <= posts; i++) { const k = i / posts; const [x, z] = [from[0] + (to[0] - from[0]) * k, from[1] + (to[1] - from[1]) * k]; solid.push(box(0.1, 0.8, 0.1, x, 0.4, z, '#e8dcc2')); } solid.push(dye(tube([{ at: [from[0], 0.76, from[1]], r: 0.04 }, { at: [to[0], 0.76, to[1]], r: 0.04 }], 6), '#d9c39a')); };
  for (const s of [-1, 1]) rail([s * (DECK.x - 0.2), DECK.back + 0.3], [s * (DECK.x - 0.2), DECK.front - 0.3], 9);
  // Each string hangs between two posts.
  const string = (a: THREE.Vector3, b: THREE.Vector3, sag: number, many: number) => {
    const points = Array.from({ length: many + 1 }, (_, i) => { const k = i / many; return new THREE.Vector3().lerpVectors(a, b, k).add(new THREE.Vector3(0, -sag * 4 * k * (1 - k), 0)); });
    solid.push(dye(tube(points.map((p) => ({ at: p.toArray(), r: 0.015 })), 4), '#1c2228'));
    for (const p of points.slice(1, -1)) bulbs.push(dye(new THREE.SphereGeometry(0.085, 8, 6).translate(p.x, p.y - 0.1, p.z), '#ffffff'));
  };
  const [tl, tr, fl, fr] = LAMPS.map(({ from }) => new THREE.Vector3(from.x * 1.02, from.y - 0.3, from.z)) as [THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3];
  const pole = new THREE.Vector3(0, 7.6, -14.6);
  solid.push(dye(tube([{ at: [0, 0, -14.6], r: 0.12 }, { at: [0, 7.8, -14.6], r: 0.07 }], 9), '#27323c'));
  string(tl, pole, 1.2, 14); string(pole, tr, 1.2, 14); string(tl, fl, 1.1, 12); string(tr, fr, 1.1, 12);
  // Pedestals for the crystals.
  const stones: ReturnType<typeof crystal>[] = [];
  for (const [x, z, color] of [[-15.6, -9.7, 0x7fe3ff], [15.6, -9.7, 0xffb27f], [-16.6, 8.6, 0x9dffcf], [16.6, 8.6, 0xff9db0]] as const) {
    solid.push(dye(new THREE.CylinderGeometry(0.42, 0.55, 0.4, 8).translate(x, 0.2, z), '#d5c4a3'));
    const c = crystal(stage, { size: 0.5, high: 1.15, color });
    c.g.position.set(x, 0, z); stones.push(c); g.add(c.g);
  }
  const body = new THREE.Mesh(join(solid), plain(0.7));
  body.receiveShadow = true;
  const glow = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
  glow.color.setRGB(9, 5.6, 2.6);
  g.add(body, new THREE.Mesh(join(bulbs), glow));
  const { all, joy } = crowd(stage, seats);
  g.add(all);

  // Far away: islands. Closer: boats that go up and down with the same waves.
  const hills: THREE.BufferGeometry[] = [];
  for (const [x, z, w, h, seed] of [[-260, -520, 150, 62, 1], [-120, -640, 120, 40, 2], [210, -560, 170, 74, 3], [390, -430, 110, 48, 4], [-430, -330, 120, 56, 5], [95, -380, 34, 22, 6]] as const) hills.push(dye(stone([w, h, w * 0.6], 3, seed, 0.8), (_, y) => (y < 6 ? '#b99d72' : y < h * 0.65 ? '#4c6a42' : '#7a7263')).translate(x, SEA - 4, z));
  g.add(new THREE.Mesh(join(hills), plain(0.95)));
  const paintwork = lapped(plain(0.5), stage, SEA, 2.4, 1.1);
  const fleet = [[true, '#f3efe6', -27, -34, 0.7], [true, '#2d6f8f', 36, -52, -0.9], [false, '#e7b13b', 25, -30, 2.2], [false, '#d9d4c8', -52, -46, 1.2], [true, '#f3efe6', 8, -86, 1.6]].map(([sail, color, x, z, turn]) => {
    const m = new THREE.Mesh(boat(sail as boolean, color as string), paintwork);
    m.position.set(x as number, SEA, z as number); m.rotation.order = 'YXZ'; m.rotation.y = turn as number; m.scale.setScalar(1.35);
    g.add(m);
    return m;
  });
  g.add(drift({ count: Math.round(260 * quality.detail), color: new THREE.Color(1.5, 1.05, 0.6), size: 0.05, wind: [0.5, 0.08, 0.25], box: [44, 14, 44], alpha: 0.5 }, time));
  return {
    g, hoops, /** How happy the people of each team are, from 0 to 1. */ joy,
    move(dt: number, now: number) {
      for (const h of hoops) h.move(dt);
      for (const c of stones) c.move(now);
      const t = time.value;
      for (const m of fleet) {
        const { x, z } = m.position;
        const [s, c] = [Math.sin(m.rotation.y) * 2.4, Math.cos(m.rotation.y) * 2.4];
        const [front, back, one, two] = [waveAt(x + s, z + c, t), waveAt(x - s, z - c, t), waveAt(x + c * 0.5, z - s * 0.5, t), waveAt(x - c * 0.5, z + s * 0.5, t)];
        m.position.y = SEA + (front + back) / 2 - 0.15; m.rotation.x = -Math.atan2(front - back, 4.8); m.rotation.z = Math.atan2(one - two, 2.4) * 0.7;
      }
    },
  };
}

/** Orange leather with its black seams. */
export function ballMesh(): THREE.Mesh {
  const m = new THREE.MeshPhysicalMaterial({ roughness: 0.55, clearcoat: 0.25, clearcoatRoughness: 0.4 });
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vBall;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvBall = position;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vBall;').replace('#include <map_fragment>', `
      vec3 b = normalize(vBall); float d = min(abs(b.x), abs(b.y)); d = min(d, abs(length(vec2(abs(b.x) - 1.05, b.y)) - .62)); float e = fwidth(d) + .004;
      diffuseColor.rgb = mix(vec3(.86, .27, .045), vec3(.02, .014, .012), smoothstep(.035 + e, .035 - e * .5, d));`);
  };
  const ball = new THREE.Mesh(new THREE.SphereGeometry(BALL_R * 1.12, 28, 20), m);
  ball.castShadow = true;
  return ball;
}
export const ballShade = () => contact(0.8, 0.8, 0.5);

export interface Acting {
  speed: number; /** Height of the feet. */ h: number; move: Move; /** Has the ball. */ has: boolean; /** Ready to defend, from 0 to 1. */ guard: number; cheer: boolean; sad: boolean; now: number; dt: number; /** The ball, for the eyes of whoever does not have it. */ ballX: number; ballZ: number;
}
/** Where the ball is in the hands, for someone at 0,0 who looks at +Z. */
export interface Held { x: number; y: number; z: number; /** It has just touched the ground. */ bounced: boolean }
type Bones = Record<string, THREE.Bone>;

/** The body of golGMO with the clothes and the moves of basketball. */
export function player(shirt: number, skin: number, seed: number, paint: Paint | null) {
  const man = footballer(shirt, skin, false, seed);
  const mesh = man.g.children[0] as THREE.SkinnedMesh;
  const shade = man.g.children[1]!;
  const by = Object.fromEntries(mesh.skeleton.bones.map((b) => [b.name, b])) as Bones;
  dress(mesh, shirt, skin, paint);
  const hold: Held = { x: 0.36, y: 0.9, z: 0.6, bounced: false };
  /** How much each pose is over the body, from 0 to 1. */
  const on = { dribble: 0, aim: 0, up: 0, block: 0 };
  let [beat, rising, shot, throwing] = [seed * 0.37, 0, 1, 1];
  let [oldX, oldZ, vx, vz] = [0, 0, 0, 0];
  const put = (bone: string, x: number, y: number, z: number, k: number) => { const r = by[bone]!.rotation; r.x += (x - r.x) * k; r.y += (y - r.y) * k; r.z += (z - r.z) * k; };
  const soft = THREE.MathUtils.smoothstep;
  return {
    g: man.g, hold,
    /** The ball has just left the hands: a shot, or a pass. */
    release(kind: 'shot' | 'pass') { if (kind === 'shot') shot = 0; else throwing = 0; },
    move({ speed, h, move, has, guard, cheer, sad, now, dt, ballX, ballZ }: Acting) {
      const flying = h > 0.05;
      // How it really moves over the court, softened. A jump to another place is not a step.
      const here = man.g.position;
      const [dx, dz] = [here.x - oldX, here.z - oldZ];
      const real = dt > 0 && Math.hypot(dx, dz) < 1.5 ? 1 / dt : 0;
      const soon = Math.min(1, dt * 14);
      vx += (dx * real - vx) * soon; vz += (dz * real - vz) * soon; oldX = here.x; oldZ = here.z;
      const turn = man.g.rotation.y;
      man.move({ speed: flying ? 0 : speed, cheer: cheer && !flying, sad, guard: flying ? 0 : guard, now, dt, vx, vz, lookX: has ? here.x + Math.sin(turn) * 20 : ballX, lookZ: has ? here.z + Math.cos(turn) * 20 : ballZ, flying });
      const near = (from: number, want: boolean, rate: number) => from + ((want ? 1 : 0) - from) * Math.min(1, dt * rate);
      on.dribble = near(on.dribble, has && move === 0 && !flying, 14); on.aim = near(on.aim, move === 1, 16); on.up = near(on.up, move === 2, 18); on.block = near(on.block, move === 3 && shot >= 1, 16);
      rising = move === 1 ? rising + dt : 0;
      shot = Math.min(1, shot + dt / 0.55); throwing = Math.min(1, throwing + dt / 0.3);
      shade.position.y = 0.025 - h;
      hold.bounced = false;
      if (has && move === 0) { const was = beat % 1; beat += dt * (1.75 + speed * 0.07); if (beat % 1 < was) hold.bounced = true; }
      const high = 1 - (2 * (beat % 1) - 1) ** 2;
      if (on.dribble > 0.01) {
        const k = on.dribble; const hand = Math.max(0, high - 0.45) / 0.55;
        put('armR', -0.22 - hand * 0.22, 0, 0.16, k); put('foreR', -0.5 - hand * 0.55, 0, 0, k);
        // The other arm keeps rivals away.
        put('armL', -0.45, 0, -0.5, k * 0.7); put('foreL', -1.1, 0, 0, k * 0.7);
        by.hips!.rotation.x += 0.16 * k; by.chest!.rotation.x += 0.08 * k; by.head!.rotation.x -= 0.2 * k;
        if (speed < 2) for (const s of ['L', 'R']) { by[`thigh${s}`]!.rotation.x -= 0.34 * k; by[`shin${s}`]!.rotation.x += 0.5 * k; by[`foot${s}`]!.rotation.x -= 0.16 * k; }
      }
      // Knees first, and then the whole body goes up under the ball.
      const lift = soft(rising, 0.12, 0.42);
      const over = shot < 1 ? 1 - soft(shot, 0.6, 1) : 0;
      if (on.aim > 0.01 || over > 0) {
        const k = Math.max(on.aim, over); const go = over > on.aim ? 1 : lift; const dip = (1 - go) * k;
        put('armR', THREE.MathUtils.lerp(-1.15, -2.75, go), 0, 0.02, k); put('foreR', over > on.aim ? -0.12 : THREE.MathUtils.lerp(-1.35, -0.75, go), 0, 0, k);
        put('armL', THREE.MathUtils.lerp(-1.15, -2.55, go), 0, over > on.aim ? -0.25 : -0.02, k); put('foreL', THREE.MathUtils.lerp(-1.35, -0.85, go), 0, 0, k);
        for (const s of ['L', 'R']) { put(`thigh${s}`, -0.75 * dip - 0.05, 0, 0, k); put(`shin${s}`, 1.15 * dip + 0.12, 0, 0, k); put(`foot${s}`, -0.4 * dip + 0.45 * go, 0, 0, k); }
        by.hips!.position.y -= 0.17 * dip; put('head', -0.28, 0, 0, k);
      }
      if (on.up > 0.01) {
        const k = on.up;
        put('armR', -2.85, 0, 0.12, k); put('foreR', -0.25, 0, 0, k); put('armL', -1.3, 0, -0.55, k); put('foreL', -0.7, 0, 0, k);
        put('thighL', -1.25, 0, -0.08, k); put('shinL', 1.5, 0, 0, k); put('thighR', 0.2, 0, 0.05, k); put('shinR', 0.75, 0, 0, k); put('footR', 0.6, 0, 0, k); put('chest', -0.12, 0.15, 0, k); put('head', -0.35, 0, 0, k);
      }
      if (on.block > 0.01) {
        const k = on.block;
        put('armR', -2.95, 0, 0.1, k); put('armL', -2.8, 0, -0.18, k); put('foreR', -0.08, 0, 0, k); put('foreL', -0.12, 0, 0, k); put('head', -0.35, 0, 0, k); put('chest', -0.1, 0, 0, k);
        for (const [s, bend] of [['L', 0.75], ['R', 0.45]] as const) { put(`thigh${s}`, 0.05, 0, 0, k); put(`shin${s}`, bend, 0, 0, k); put(`foot${s}`, 0.55, 0, 0, k); }
      }
      if (throwing < 1) { const k = 1 - soft(throwing, 0.5, 1); for (const [s, z] of [['L', -0.05], ['R', 0.05]] as const) { put(`arm${s}`, -1.5, 0, z, k); put(`fore${s}`, -0.1, 0, 0, k); } }
      const low = BALL_R * 1.12;
      const [x, y, z] = move === 2 ? [0.3, 2.62, 0.3] : move === 1 ? [0, THREE.MathUtils.lerp(1.42, 2.52, lift), THREE.MathUtils.lerp(0.46, 0.3, lift)] : [0.36, low + (1.02 - low) * high, 0.58];
      const k = move === 0 ? 1 : Math.min(1, dt * 20);
      hold.x += (x - hold.x) * k; hold.y += (y - hold.y) * k; hold.z += (z - hold.z) * k;
    },
  };
}
export type Player = ReturnType<typeof player>;

/** Paints the clothes again: shirt without sleeves, wide shorts, low socks and light shoes. */
function dress(mesh: THREE.SkinnedMesh, shirt: number, skin: number, paint: Paint | null): void {
  const { position, color, skinIndex } = mesh.geometry.attributes as Record<string, THREE.BufferAttribute>;
  const { bones } = mesh.skeleton;
  const S = new THREE.Color(shirt);
  const [short, flesh, white] = [S.clone().multiplyScalar(0.62), new THREE.Color(skin), new THREE.Color('#f4f5f2')];
  const [shoe, sole] = paint ? [new THREE.Color(paint.main), new THREE.Color(paint.second)] : [new THREE.Color('#f1efe8'), S.clone().lerp(white, 0.1)];
  mesh.updateMatrixWorld(true);
  const place = new THREE.Vector3();
  const heights = bones.map((b) => b.getWorldPosition(place).y);
  for (let i = 0; i < position!.count; i++) {
    const bone = skinIndex!.getX(i);
    const { name } = bones[bone]!;
    const y = position!.getY(i) - heights[bone]!;
    const c = name === 'hips' ? (y < 0.05 ? short : null) : name.startsWith('thigh') ? (y > -0.23 ? short : y > -0.272 ? white : null) : name.startsWith('shin') ? (y > -0.25 ? flesh : white)
      : name.startsWith('foot') ? (y < -0.08 ? sole : shoe) : name.startsWith('arm') ? (y < 0.02 ? flesh : null) : name.startsWith('fore') && y < -0.2 && y > -0.3 ? white : null;
    if (c) color!.setXYZ(i, c.r, c.g, c.b);
  }
}

export const fill = (): Fill => ({ setting: SETTING, add: (stage) => { stage.camera.position.set(0, 8, 20); stage.camera.lookAt(0, 2, 0); stage.scene.add(pier(stage).g, ballMesh(), player(0xffffff, 0xffffff, 0, null).g); } });
