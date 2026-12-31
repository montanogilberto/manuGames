import * as THREE from 'three';
import { fbm, noise, randomOf, smooth } from '../../shared/arcade/land.ts';
import { ground, PARK, PARKS, type Park } from '../../shared/arcade/skate.ts';
import { READY, type Surface } from './gfx/bake.ts';
import type { Rgb } from './gfx/atmosphere.ts';
import { drift } from './gfx/particles.ts';
import type { Volume } from './gfx/post.ts';
import { at, dye, join, plain, plantMaterial, stone, tube } from './gfx/shapes.ts';
import { CAUSTICS, crystal, lapped, openSea, waveAt } from './gfx/water.ts';
import type { Setting, Stage } from './scene.ts';

/** The parks of patinetaGMO: a deck by the water with the concrete sunk in it. Another park needs its shape in `PARKS` (shared) and its look here. */

/** The water is higher than the floor of the park and lower than its deck, so it is seen from everywhere. */
export const LEVEL = 1.3;
/** Half of each side of the deck. */
const DECK = { x: 39, z: 28 } as const;
/** The lamps, which stand on the deck. */
const LAMPS: readonly (readonly [number, number])[] = [[-36, -24.5], [0, -26], [36, -24.5], [-36, 24.5], [0, 26], [36, 24.5]];
const LAMP_Y = 8.6;

const glsl = (c: Rgb) => `vec3(${c.map((v) => v.toFixed(3)).join(', ')})`;
/** Mist that lies on the water around the park, and what is left of it inside. */
const mist = (color: Rgb, dense: number, high: number, wind: string) => /* glsl */`
  float out2 = smoothstep(30., 52., max(abs(p.x) * .75, abs(p.z))); float tall = 1. - smoothstep(0., ${high.toFixed(1)}, p.y - ${LEVEL.toFixed(1)});
  float d = tall <= 0. ? 0. : smoothstep(.46, .78, fbm3(p * vec3(.05, .13, .05) - ${wind} * uTime)) * tall * (.12 + .88 * out2) * ${dense.toFixed(4)};
  float mu = max(0., dot(dir, uSun)); vec3 lit = ${glsl(color)} * (.55 + 1.8 * mu * mu * mu * mu) * d;`;
/** The light of the lamps on the air under them. */
const cones = (color: Rgb, power: number) => LAMPS.map(([x, z]) => /* glsl */`{ vec3 o = p - vec3(${(x * 0.955).toFixed(2)}, ${LAMP_Y.toFixed(1)}, ${(z * 0.925).toFixed(2)}); float down = -o.y; if (down > 0. && down < 8.) { float r = length(o.xz) / (down * .42 + .12); if (r < 1.) lit += ${glsl(color)} * (1. - r) * (1. - r) * ${power.toFixed(3)} / (1. + down * .5); } }`).join('\n');
const medium = (body: string): Volume['code'] => /* glsl */`vec4 medium(vec3 p, vec3 dir) { ${body} return vec4(lit, d); }`;

interface Look extends Pick<Setting, 'weather' | 'grade' | 'ambient'> {
  mist: Volume; /** Waves. */ tall: number;
  /** Tint of the concrete, and how much of its roughness stays: ice shines. */ floor: Rgb; rough: number;
  /** `vec4 paint(vec2 p, float y, float edge)`: color and how much of it. `edge`: meters to the lip of the park. */ paint: string;
  /** Sets `color` and `rough` of the deck. `n` is a noise. */ deck: string;
  low: Surface; lowTint: Rgb; high: Surface; highTint: Rgb; rock: Rgb; /** Heights between which one gives way to the other. */ from: number; to: number;
  star: number; dust: string; wall: string; trees: 'palm' | 'pine'; treeCount: number; lamp: string;
  /** Height of the land outside the deck. */ coast(x: number, z: number): number;
}
const far = (x: number, z: number) => Math.hypot(x * 0.8, z);
export const LOOKS: Record<string, Look> = {
  // Afternoon on the beach, painted in the colors of the sea.
  playa: {
    weather: { height: 29, turn: 122, haze: 0.9, power: 0.2, clouds: 0.42, fog: 0.0013, thin: 0.02, ground: 0x4f8d8a },
    grade: { exposure: 1.42, saturation: 1.16, contrast: 1.01, dark: [0.96, 1, 1.05], light: [1.03, 1, 0.96], bloom: 0.1, glow: 2.2, rays: 0.5, heat: 0 },
    ambient: 1.6, mist: { code: medium(mist([0.82, 0.92, 1], 0.02, 6, 'vec3(.06, 0., .03)')), far: 190 }, tall: 0.62, floor: [1.24, 1.2, 1.12], rough: 1,
    paint: /* glsl */`vec4 paint(vec2 p, float y, float edge) {
      float wave = sin(p.x * .42) * .9 + sin(p.x * .17 + 1.) * 1.3; float r = length(p); float a = atan(p.y, p.x);
      if (edge < 4.6) { float b = y + sin((p.x + p.y) * .5) * .16; return b > 1.75 ? vec4(.95, .33, .22, .9) : b > 1.35 ? vec4(.95, .92, .84, .9) : b > .5 ? vec4(.04, .52, .56, .9) : b > .32 ? vec4(.95, .92, .84, .8) : vec4(0.); }
      float band = p.y - 15.6 + wave * .35; if (abs(p.y) > 6.5 && abs(p.x) < 27.) { float s = abs(p.y) - 7.4 - wave * .4; if (s > 0. && s < .5) return vec4(.04, .52, .56, .85); if (s > .75 && s < 1.) return vec4(.98, .66, .16, .85); }
      if (y > 1.22) return vec4(.98, .66, .16, .85); if (r < 9.5 && y < .04 && abs(p.y) > 4.6) return fract(a * 3.8197) < .5 ? vec4(.95, .33, .22, .75) : vec4(0.);
      if (y < -.05) { float k = y + sin(a * 5.) * .03; return k < -1.05 ? vec4(.95, .92, .84, .85) : fract(k * 2.6) < .5 ? vec4(.03, .36, .6, .9) : vec4(.05, .6, .66, .9); }
      return vec4(0.); }`,
    deck: 'float plank = floor(p.y / .3); float cut = fract(p.x / 3.6 + fract(plank * .618) ); color = mix(vec3(.30, .19, .11), vec3(.50, .35, .22), .5 * fract(plank * .7548) + .5 * n) * (.7 + .5 * cloudy(vec2(p.x * .05, p.y * 1.7))); color *= mix(.25, 1., smoothstep(0., .03 + w, abs(fract(p.y / .3 + .5) - .5) * .3)) * mix(.4, 1., smoothstep(0., .01 + w * .4, min(cut, 1. - cut))); rough = .72;',
    low: 'sand', lowTint: [1.14, 1.12, 1.06], high: 'grass', highTint: [1.05, 1.08, 0.88], rock: [1, 0.95, 0.88], from: LEVEL + 1.9, to: LEVEL + 3.6,
    star: 0xffc22e, dust: '#d9cba6', wall: '#c9c2b2', trees: 'palm', treeCount: 170, lamp: '#e8efe9',
    coast(x, z) {
      const s = z - 20 + noise(x / 38, 2.7, 4) * 7 - Math.max(0, Math.abs(x) - 60) * 0.12;
      const beach = LEVEL - 5.2 + 6.5 * smooth(-26, 9, s);
      const isle = smooth(0.12, 0.42, noise(x / 170 + 3.3, z / 170, 8)) * smooth(230, 360, far(x, z)) * (30 + fbm(x / 60, z / 60, 3, 9) * 42);
      return beach + smooth(16, 110, s) * Math.max(0, fbm(x / 80, z / 80, 4, 6) + 0.22) * 30 - smooth(50, 200, far(x, z)) * (1 - smooth(-10, 20, s)) * 5 + isle;
    },
  },
  // Sunset in the desert, around a lagoon.
  oasis: {
    weather: { height: 11, turn: 148, haze: 1.9, power: 0.25, clouds: 0.3, fog: 0.0021, thin: 0.016, ground: 0xa87846, dust: [1.14, 0.94, 0.76] },
    grade: { exposure: 1.5, saturation: 1.14, contrast: 1.02, dark: [0.99, 0.97, 1.07], light: [1.06, 1, 0.92], bloom: 0.12, glow: 2.1, rays: 0.6, heat: 0.6 },
    ambient: 1.75, mist: { code: medium(mist([1.1, 0.72, 0.45], 0.022, 7, 'vec3(.09, 0., .05)') + cones([1, 0.62, 0.28], 0.085)), far: 150 }, tall: 0.3, floor: [1.36, 1.1, 0.86], rough: 0.95,
    paint: /* glsl */`vec4 paint(vec2 p, float y, float edge) {
      vec2 g = abs(fract(p / 1.6) - .5); float star = min(max(g.x, g.y), (g.x + g.y) * .7071); vec4 tile = star < .2 ? vec4(.9, .55, .14, .9) : star < .27 ? vec4(.93, .88, .76, .9) : star < .4 ? vec4(.03, .36, .42, .9) : vec4(.55, .17, .09, .88);
      if (edge < 4.6) return y > 1.9 ? vec4(.55, .17, .09, .88) : y > 1.75 ? vec4(.93, .88, .76, .9) : y > 1.02 ? tile : y > .88 ? vec4(.93, .88, .76, .9) : y > .3 ? vec4(.04, .42, .46, .85) : vec4(0.);
      if (y < -.04) return y < -1. ? tile : y < -.9 ? vec4(.93, .88, .76, .9) : vec4(.03, .36, .42, .88);
      if (y > 1.42 || (length(p) < 3. && y > .72)) return tile; float r = length(p); if (r > 5.2 && r < 5.5) return vec4(.03, .36, .42, .8); if (r > 5.7 && r < 6.5 && abs(p.x) < 6.3) return fract(atan(p.y, p.x) * 5.0930) < .5 ? vec4(.55, .17, .09, .8) : vec4(.93, .88, .76, .7);
      return vec4(0.); }`,
    deck: 'vec2 c = vec2(p.x / 1.5 + .5 * mod(floor(p.y / .75), 2.), p.y / .75); vec2 e = abs(fract(c) - .5); float id = fract(sin(dot(floor(c), vec2(12.98, 78.23))) * 43758.); color = mix(vec3(.46, .28, .16), vec3(.66, .45, .27), id * .6 + n * .4) * mix(.45, 1., smoothstep(0., .025 + w, min((.5 - e.x) * 1.5, (.5 - e.y) * .75))); rough = .86;',
    low: 'sand', lowTint: [1.06, 0.88, 0.7], high: 'sand', highTint: [1.02, 0.78, 0.56], rock: [1.4, 0.74, 0.46], from: LEVEL + 1.2, to: LEVEL + 8,
    star: 0x5ff0dc, dust: '#d9a869', wall: '#b98a5c', trees: 'palm', treeCount: 150, lamp: '#ffb765',
    coast(x, z) {
      const r = Math.max(Math.abs(x) - DECK.x, Math.abs(z) - DECK.z) * 0.45 + (Math.hypot(x * 0.72, z) - 28) * 0.55 + noise(x / 30, z / 30, 6) * 8;
      const dunes = Math.max(0, 1 - Math.abs(fbm(x / 70 + fbm(x / 150, z / 150, 2, 24), z / 105, 3, 21)) * 2.3) ** 2 * 15;
      return LEVEL - 3.6 + 5 * smooth(8, 44, r) + dunes * smooth(38, 110, r) + smooth(0.02, 0.12, fbm(x / 150, z / 150, 3, 23)) * smooth(190, 300, r) * 62;
    },
  },
  // A cold morning between icebergs.
  hielo: {
    weather: { height: 13, turn: 208, haze: 0.55, power: 0.21, clouds: 0.46, fog: 0.0017, thin: 0.01, ground: 0xb4c8dc },
    grade: { exposure: 1.32, saturation: 1.14, contrast: 1.03, dark: [0.91, 0.99, 1.11], light: [1.03, 1, 0.97], bloom: 0.11, glow: 2.2, rays: 0.5, heat: 0 },
    ambient: 1.45, mist: { code: medium(mist([0.86, 0.95, 1.08], 0.034, 6, 'vec3(.08, 0., .05)') + cones([0.45, 0.75, 1.1], 0.06)), far: 150 }, tall: 0.45, floor: [0.98, 1.16, 1.32], rough: 0.42,
    paint: /* glsl */`vec4 paint(vec2 p, float y, float edge) {
      float crack = smoothstep(.022, 0., abs(cloudy(p * .021) - .5)) + .6 * smoothstep(.016, 0., abs(cloudy2(p * .047 + .3) - .5)); vec4 ice = vec4(.75, .93, 1., crack * .75);
      if (edge < 4.6) return y > 1.9 ? vec4(.93, .96, 1., .92) : y > 1.5 ? vec4(.07, .2, .52, .85) : y > 1.3 ? vec4(.93, .96, 1., .85) : y > .35 ? vec4(.16, .52, .82, .55 + crack * .3) : ice;
      if (y < -.04) return y < -.95 ? vec4(.93, .96, 1., .8) : vec4(.05, .22, .55, .72); if (y > 1.) return vec4(.36, .16, .62, .8);
      float l = min(abs(abs(p.x) - 14.), abs(length(p) - 6.5)); if (l < .12) return vec4(.8, .12, .2, .8); if (abs(p.x) < .12 && abs(p.y) > 6.5) return vec4(.07, .2, .62, .8);
      return ice; }`,
    deck: 'color = mix(vec3(.64, .73, .86), vec3(.92, .95, 1.), smoothstep(.25, .7, n)); rough = .7;',
    low: 'rock', lowTint: [0.8, 0.9, 1.05], high: 'snow', highTint: [1, 1, 1], rock: [0.72, 0.84, 1.02], from: LEVEL + 0.1, to: LEVEL + 0.9,
    star: 0xff7ad0, dust: '#eef5ff', wall: '#9fb4c8', trees: 'pine', treeCount: 200, lamp: '#bfe4ff',
    coast(x, z) {
      const s = z - 21 + noise(x / 30, 7.7, 4) * 8;
      const ridge = Math.max(0, 1 - Math.abs(fbm(x / 170, z / 170, 5, 33)) * 2) ** 2;
      return LEVEL - 5 + 6.6 * smooth(-18, 9, s) + smooth(14, 80, s) * Math.max(0, fbm(x / 50, z / 50, 4, 31) + 0.3) * 13 + smooth(210, 420, far(x, z)) * (8 + ridge * 120);
    },
  },
};
export const settingOf = (id: string): Setting => { const l = LOOKS[id]!; return { weather: l.weather, grade: l.grade, ambient: l.ambient, volume: () => l.mist, field: [46, 40], surfaces: [...new Set<Surface>(['concrete', l.low, l.high, 'rock', 'water'])], near: 0.3, far: 2600 }; };

/** Varyings with the place in the world and the way each point faces. */
function placed(s: { vertexShader: string }): void {
  s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vAt; varying vec3 vUp;').replace('#include <project_vertex>', '#include <project_vertex>\nvAt = (modelMatrix * vec4(transformed, 1.)).xyz; vUp = normal;');
}
/** Concrete with its joints, its paint and its wear, and the deck around it. */
function parkMaterial(stage: Stage, look: Look): THREE.MeshStandardMaterial {
  const { bake } = stage;
  const c = bake.surface('concrete');
  const m = new THREE.MeshStandardMaterial({ roughness: 1 });
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, { ...bake.noise, cMap: { value: c.map }, cNormal: { value: c.normal }, cOrm: { value: c.orm } });
    placed(s);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', /* glsl */`#include <common>
      precision highp int; varying vec3 vAt; varying vec3 vUp; uniform sampler2D cMap, cNormal, cOrm; ${READY}
      vec3 parkNormal; float parkRough, parkAo; ${look.paint}`)
      .replace('#include <map_fragment>', /* glsl */`
        vec3 up = normalize(vUp); vec2 p = vAt.xz; float n = cloudy(p * .013 + .2); float fine = cloudy2(p * .11); float w = length(fwidth(p)) * .7; float away = smoothstep(18., 60., length(vViewPosition));
        vec2 pa = p * .19, pb = mat2(.8, .6, -.6, .8) * p * .051; vec4 bump = texture2D(cNormal, pa); vec3 orm = texture2D(cOrm, pa).rgb;
        vec3 color = mix(texture2D(cMap, pa).rgb, texture2D(cMap, pb).rgb, .35 + .4 * away) * ${glsl(look.floor)}; float rough = orm.g; parkAo = orm.r;
        float edge = min(${PARK.x.toFixed(1)} - abs(p.x), ${PARK.z.toFixed(1)} - abs(p.y)); vec2 bend = (bump.xy * 2. - 1.) * (1. - away * .8);
        if (edge > 0.) {
          vec4 k = paint(p, vAt.y, edge); float worn = smoothstep(.3, .52, fine * .6 + n * .5) * .3 + .7; color = mix(color, k.rgb * (.72 + .5 * fine), k.a * worn);
          // Joints between slabs, and the marks that wheels leave where everyone passes.
          vec2 q = abs(fract(p / 4. + .5) - .5) * 4.; color *= mix(.5, 1., smoothstep(.012, .03 + w, min(q.x, q.y)));
          float rub = smoothstep(.6, .75, cloudy(vec2(p.x * .012 + p.y * .003, p.y * .16))) + smoothstep(.62, .78, cloudy2(vec2(p.x * .15, p.y * .011 + .4))); color *= 1. - rub * .16;
          rough = mix(rough, .62, k.a * .6) * ${look.rough.toFixed(2)}; color *= .84 + .32 * n;
          // Light has a harder time reaching the bottom of the slopes.
          parkAo *= mix(.78, 1., smoothstep(0., 2.2, vAt.y + 1.2 * smoothstep(2., 9., edge)));
        } else { ${look.deck} bend *= .5; }
        diffuseColor.rgb *= color; parkRough = clamp(rough, .08, 1.); parkNormal = normalize(up + vec3(bend.x, 0., bend.y) * .55 * ${look.rough.toFixed(2)});`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = parkRough;')
      .replace('#include <normal_fragment_maps>', 'normal = normalize((viewMatrix * vec4(parkNormal, 0.)).xyz);')
      .replace('#include <aomap_fragment>', 'reflectedLight.indirectDiffuse *= parkAo; reflectedLight.indirectSpecular *= parkAo;');
  };
  return m;
}
/** The same heights that hold up the wheels, one point every few centimeters. */
function parkMesh(stage: Stage, park: Park, look: Look): THREE.Mesh {
  const cell = stage.quality.tier === 'low' ? 0.5 : 0.25;
  const [w, d] = [(DECK.x * 2) / cell, (DECK.z * 2) / cell];
  const [p, up] = [new Float32Array((w + 1) * (d + 1) * 3), new Float32Array((w + 1) * (d + 1) * 3)];
  const index = new Uint32Array(w * d * 6);
  const v = new THREE.Vector3();
  let i = 0;
  for (let j = 0; j <= d; j++) for (let k = 0; k <= w; k++) {
    const [x, z] = [k * cell - DECK.x, j * cell - DECK.z];
    const n = j * (w + 1) + k;
    p.set([x, ground(park, x, z), z], n * 3);
    v.set(ground(park, x - 0.06, z) - ground(park, x + 0.06, z), 0.12, ground(park, x, z - 0.06) - ground(park, x, z + 0.06)).normalize().toArray(up, n * 3);
    if (k < w && j < d) { index.set([n, n + w + 1, n + 1, n + 1, n + w + 1, n + w + 2], i); i += 6; }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(p, 3)); g.setAttribute('normal', new THREE.BufferAttribute(up, 3)); g.setIndex(new THREE.BufferAttribute(index, 1));
  const mesh = new THREE.Mesh(g, parkMaterial(stage, look));
  mesh.receiveShadow = mesh.castShadow = true;
  return mesh;
}

/** Sand, grass or snow by height, and rock on the slopes. Under the water, the light dances and the red is lost. */
function landMaterial(stage: Stage, look: Look): THREE.MeshStandardMaterial {
  const { bake, time } = stage;
  const [a, b, r] = [bake.surface(look.low), bake.surface(look.high), bake.surface('rock')];
  const m = new THREE.MeshStandardMaterial({ roughness: 1 });
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, { ...bake.noise, uTime: time, aMap: { value: a.map }, aNormal: { value: a.normal }, bMap: { value: b.map }, bNormal: { value: b.normal }, rMap: { value: r.map } });
    placed(s);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', /* glsl */`#include <common>
      precision highp int; varying vec3 vAt; varying vec3 vUp; uniform float uTime; uniform sampler2D aMap, aNormal, bMap, bNormal, rMap; ${READY} ${CAUSTICS}
      vec3 landNormal; float landRough;`)
      .replace('#include <map_fragment>', /* glsl */`
        vec3 up = normalize(vUp); vec2 p = vAt.xz; float broad = cloudy(p / 380.); float fine = cloudy2(p / 50.); float away = smoothstep(40., 240., length(vViewPosition)); float high = vAt.y - ${LEVEL.toFixed(2)};
        vec2 pa = p * .14, pb = mat2(.8, .6, -.6, .8) * p * .023; float k = smoothstep(${look.from.toFixed(1)}, ${look.to.toFixed(1)}, vAt.y + (fine - .5) * ${((look.to - look.from) * 1.2).toFixed(1)});
        vec3 color = mix(mix(texture2D(aMap, pa).rgb, texture2D(aMap, pb).rgb, .3 + .5 * away) * ${glsl(look.lowTint)}, mix(texture2D(bMap, pa).rgb, texture2D(bMap, pb).rgb, .3 + .5 * away) * ${glsl(look.highTint)}, k);
        vec2 bend = (mix(texture2D(aNormal, pa).xy, texture2D(bNormal, pa).xy, k) * 2. - 1.) * (1. - away * .8); landRough = .9;
        float slope = smoothstep(.84, .66, up.y + (fine - .5) * .16);
        if (slope > .01) { vec3 q = vAt * .05; vec3 cr = mix(texture2D(rMap, q.zy).rgb, texture2D(rMap, q.xy).rgb, step(abs(up.x), abs(up.z))) * ${glsl(look.rock)} * (.8 + .35 * sin(vAt.y * .5 + fine * 5.)); color = mix(color, cr, slope); }
        color *= .76 + broad * .5; float wet = smoothstep(.7, .08, high + .12 * sin(uTime * .8 + p.x * .06)); color *= 1. - wet * .4; landRough = mix(landRough, .25, wet * step(0., high));
        if (high < 0.) { float c = caustics(mod(p * .7, 6.28318) - 250., uTime * .55 + 23.); color *= exp(high * vec3(.34, .07, .045)) * (1. + c * 3.4 * smoothstep(0., -.6, high) * exp(high * .24)); }
        diffuseColor.rgb *= color; landNormal = normalize(vec3(up.x + bend.x, up.y, up.z + bend.y));`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = landRough;')
      .replace('#include <normal_fragment_maps>', 'normal = normalize((viewMatrix * vec4(landNormal, 0.)).xyz);');
  };
  return m;
}
/** Under the deck, where nothing of this is seen. */
const under = (x: number, z: number) => Math.abs(x) < DECK.x - 4 && Math.abs(z) < DECK.z - 4;
/** One grid, with small squares near the park and larger ones toward the horizon. */
function landMesh(stage: Stage, look: Look): THREE.Mesh {
  const n = stage.quality.land;
  const reach = (i: number) => { const t = (i / n) * 2 - 1; return Math.sign(t) * (Math.abs(t) * 150 + Math.abs(t) ** 5 * 1100); };
  const [p, index]: [Float32Array, number[]] = [new Float32Array((n + 1) ** 2 * 3), []];
  for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) {
    const [x, z] = [reach(i), reach(j)];
    const k = j * (n + 1) + i;
    const near = Math.abs(x) < DECK.x + 5 && Math.abs(z) < DECK.z + 5;
    p.set([x, under(x, z) ? -4 : near ? Math.min(PARK.lip - 0.15, look.coast(x, z)) : look.coast(x, z), z], k * 3);
    if (i < n && j < n) index.push(k, k + n + 1, k + 1, k + 1, k + n + 1, k + n + 2);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(p, 3)); g.setIndex(index); g.computeVertexNormals();
  const mesh = new THREE.Mesh(g, landMaterial(stage, look));
  mesh.receiveShadow = true;
  return mesh;
}

/** Each leaf is a spine that falls, with its blades to both sides. */
function palm(seed: number): THREE.BufferGeometry {
  const rand = randomOf(seed);
  const bend = 0.7 + rand() * 0.9;
  const parts = [dye(tube(Array.from({ length: 8 }, (_, i) => { const t = i / 7; return { at: [bend * t * t, -0.4 + t * 6.8, 0] as const, r: 0.3 - t * 0.13 + (i % 2) * 0.015 }; }), 8), (_, y) => (Math.floor(y * 3.2) % 2 ? '#7d6243' : '#937450'), (_, y) => Math.max(0, y) * 0.006)];
  for (let f = 0; f < 13; f++) {
    const [long, turn, lift] = [2.7 + rand() * 0.9, f * 2.4 + rand() * 0.3, 0.75 - (f % 3) * 0.5];
    const p: number[] = [];
    const on = (t: number, s: number): [number, number, number] => [t * long, lift * t * 1.7 - t * t * (1.5 + lift * 0.9) - Math.abs(s) * 0.22, s];
    for (let i = 0; i < 9; i++) for (const s of [-1, 1]) {
      const [t, wide] = [i / 9, 0.62 * Math.sin(Math.PI * Math.min(1, 0.22 + (i / 9) * 0.8))];
      p.push(...on(t, 0), ...on(t + 0.13, 0), ...on(Math.min(1.08, t + 0.2), s * wide));
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.computeVertexNormals();
    const light = f % 3 === 0 ? '#7fae3f' : f % 3 === 1 ? '#5c9636' : '#3f7a30';
    parts.push(dye(at(g, bend, 6.4, 0, 0, turn, 0), light, (x, _, z) => 0.03 + Math.hypot(x - bend, z) * 0.045));
  }
  for (let i = 0; i < 4; i++) parts.push(dye(new THREE.IcosahedronGeometry(0.17, 1).translate(bend + Math.cos(i * 1.6) * 0.22, 6.2, Math.sin(i * 1.6) * 0.22), '#6b4526', 0.04));
  for (const g of parts) g.deleteAttribute('uv');
  return join(parts);
}
const pine = (): THREE.BufferGeometry => join([dye(new THREE.CylinderGeometry(0.16, 0.3, 2, 6).translate(0, 0.7, 0), '#4c3524'), ...[0, 1, 2, 3].map((i) => dye(new THREE.ConeGeometry(2.1 - i * 0.45, 2.2, 9).translate(0, 2.2 + i * 1.25, 0), (x, y) => (y > 1.9 + i * 1.25 || x > 1.2 - i * 0.3 ? '#e4edf5' : '#1f5a3c'), (_, y) => y * 0.012))]);
function plants(shape: THREE.BufferGeometry, material: THREE.Material, places: readonly (readonly [x: number, y: number, z: number, size: number, turn: number])[]): THREE.InstancedMesh {
  const [m, q, up] = [new THREE.Matrix4(), new THREE.Quaternion(), new THREE.Vector3(0, 1, 0)];
  const all = new THREE.InstancedMesh(shape, material, Math.max(1, places.length));
  places.forEach(([x, y, z, k, turn], i) => all.setMatrixAt(i, m.compose(new THREE.Vector3(x, y, z), q.setFromAxisAngle(up, turn), new THREE.Vector3(k, k, k))));
  all.count = places.length; all.castShadow = all.receiveShadow = true; all.computeBoundingSphere();
  return all;
}
/** Places on dry land, more of them close to the park. */
function around(look: Look, count: number, seed: number, low: number, size: readonly [number, number]): [number, number, number, number, number][] {
  const rand = randomOf(seed);
  const places: [number, number, number, number, number][] = [];
  for (let tries = 0; tries < count * 20 && places.length < count; tries++) {
    const [a, r] = [rand() * Math.PI * 2, 34 + rand() ** 1.7 * 170];
    const [x, z] = [Math.cos(a) * r * 1.25, Math.sin(a) * r];
    if (Math.abs(x) < DECK.x + 2.5 && Math.abs(z) < DECK.z + 2.5) continue;
    const y = look.coast(x, z);
    if (y < LEVEL + low || y > LEVEL + 26 || Math.abs(look.coast(x + 1.5, z) - y) > 0.9) continue;
    places.push([x, y - 0.15, z, size[0] + rand() * (size[1] - size[0]), rand() * 6.28]);
  }
  return places;
}

/** What floats around the park: sailboats, rafts with a lantern, or ice. */
function floats(id: string, material: THREE.Material, count: number): { x: number; z: number; g: THREE.Group; sink: number }[] {
  const rand = randomOf(17);
  return Array.from({ length: count }, (_, i) => {
    const g = new THREE.Group();
    // Only where there is deep water: across the park from the shore.
    const a = id === 'oasis' ? rand() * 6.28 : Math.PI * (1.08 + 0.84 * ((i + 0.3 + rand() * 0.4) / count));
    const r = id === 'oasis' ? 7 + rand() * 5 : 14 + (i % 3) * 22 + rand() * 14;
    const [c, s] = [Math.cos(a), Math.sin(a)];
    const edge = Math.min(DECK.x / Math.max(0.01, Math.abs(c)), DECK.z / Math.max(0.01, Math.abs(s)));
    const [x, z] = [c * (edge + r), s * (edge + r)];
    let shape: THREE.BufferGeometry;
    if (id === 'hielo') { const k = 1.4 + rand() * 3.6; shape = dye(stone([k * 1.3, k * (0.7 + rand() * 0.7), k], 2, i + 3, 0.75), (_, y) => (y < 0.15 ? '#5fb4d8' : y < 0.5 ? '#a9dcf0' : '#eef7fc')); }
    else if (id === 'playa') {
      const sail = new THREE.BufferGeometry(); sail.setAttribute('position', new THREE.Float32BufferAttribute([0, 1.1, 0.1, 0, 6.6, 0.1, 0.35, 1.2, -2.7, 0, 1.2, 0.4, 0, 5.6, 0.25, 0.3, 1.1, 2.4], 3)); sail.computeVertexNormals();
      const color = ['#f4efe2', '#ef6a4c', '#2f9fb0', '#f3b53a'][i % 4]!;
      shape = join([dye(tube([{ at: [0, 0.3, -2.4], r: 0.5, f: 0.3 }, { at: [0, 0.25, -1], r: 0.85, f: 0.42 }, { at: [0, 0.28, 0.8], r: 0.75, f: 0.4 }, { at: [0, 0.45, 2.6], r: 0.06, f: 0.1 }], 12), (_, y) => (y > 0.42 ? '#8a5a34' : '#f2f2ee')), dye(new THREE.CylinderGeometry(0.05, 0.07, 6.4, 6).translate(0, 3.6, 0.2), '#d8cbb0'), dye(sail, (_, y) => (y > 3 && y < 4 ? '#ffffff' : color))]);
    } else shape = join([...[-0.6, -0.2, 0.2, 0.6].map((o) => dye(new THREE.CylinderGeometry(0.2, 0.2, 2.4, 8).rotateX(Math.PI / 2).translate(o, 0.12, 0), '#7a5330')), dye(new THREE.CylinderGeometry(0.03, 0.03, 1.5, 5).translate(0, 0.9, 0), '#4c3524'), dye(new THREE.SphereGeometry(0.28, 10, 8).scale(1, 1.25, 1).translate(0, 1.5, 0), '#ffb14a')]);
    const m = new THREE.Mesh(shape, material);
    m.castShadow = true; m.rotation.y = rand() * 6.28; g.add(m);
    return { x, z, g, sink: id === 'hielo' ? -0.25 : -0.05 };
  });
}

/** Rails, lips, lamps, benches and what else stands on the deck: two draws, one of metal and one matte. */
function furniture(id: string, park: Park): { metal: THREE.BufferGeometry; matte: THREE.BufferGeometry } {
  const metal: THREE.BufferGeometry[] = [];
  const matte: THREE.BufferGeometry[] = [];
  const bar = (a: readonly [number, number, number], b: readonly [number, number, number], r: number, sides = 10) => tube([{ at: a, r }, { at: b, r }], sides);
  const paint = { playa: '#f05a3c', oasis: '#d9992b', hielo: '#c9314f' }[id] ?? '#cccccc';
  for (const { x0, z0, x1, z1, h } of park.rails) {
    metal.push(dye(bar([x0, h - 0.065, z0], [x1, h - 0.065, z1], 0.065, 12), '#dfe4ea'));
    for (const [x, z] of [[x0, z0], [x1, z1]] as const) metal.push(dye(new THREE.SphereGeometry(0.066, 10, 8).translate(x, h - 0.065, z), '#dfe4ea'));
    const posts = Math.max(2, Math.round(Math.hypot(x1 - x0, z1 - z0) / 2.6) + 1);
    for (let i = 0; i < posts; i++) {
      const t = (i + 0.02) / (posts - 0.96);
      const [x, z] = [x0 + (x1 - x0) * t, z0 + (z1 - z0) * t];
      const y = ground(park, x, z);
      metal.push(dye(bar([x, y - 0.1, z], [x, h - 0.08, z], 0.045, 8), paint), dye(new THREE.CylinderGeometry(0.15, 0.17, 0.05, 12).translate(x, y + 0.02, z), '#6f7780'));
    }
  }
  // The lip of the park.
  const [X, Z, Y] = [PARK.x + 0.03, PARK.z + 0.03, PARK.lip];
  for (const s of [-1, 1]) metal.push(dye(bar([-X, Y, s * Z], [X, Y, s * Z], 0.075, 10), '#c5ccd4'), dye(bar([s * X, Y, -Z], [s * X, Y, Z], 0.075, 10), '#c5ccd4'));
  for (const [x, z] of LAMPS) {
    const [ix, iz] = [x * -0.045, z * -0.075];
    metal.push(dye(tube([{ at: [x, Y, z], r: 0.14 }, { at: [x, Y + 0.5, z], r: 0.09 }, { at: [x, LAMP_Y - 0.4, z], r: 0.06 }, { at: [x + ix * 0.4, LAMP_Y + 0.12, z + iz * 0.4], r: 0.055 }, { at: [x + ix, LAMP_Y + 0.1, z + iz], r: 0.05 }], 10), '#39424c'));
    metal.push(dye(new THREE.CylinderGeometry(0.12, 0.36, 0.24, 14, 1, true).translate(x + ix, LAMP_Y + 0.02, z + iz), '#39424c'));
  }
  const rand = randomOf(5);
  const deckAt = (i: number): [number, number, number] => { const side = i % 4; const t = (Math.floor(i / 4) + 0.5) / 3 * 2 - 1; return side < 2 ? [t * 27 + 6, side ? 25.6 : -25.6, side ? Math.PI : 0] : [side === 2 ? 36.4 : -36.4, t * 15 + 3, side === 2 ? -Math.PI / 2 : Math.PI / 2]; };
  for (let i = 0; i < 12; i++) {
    const [x, z, turn] = deckAt(i);
    const wood = id === 'hielo' ? '#7d5b43' : '#9a6a3f';
    // A bench that looks at the park.
    const seat = [-0.17, 0, 0.17].map((o) => new THREE.BoxGeometry(2, 0.05, 0.14).translate(0, 0.46, o));
    const back = [0.68, 0.86].map((y) => new THREE.BoxGeometry(2, 0.13, 0.045).translate(0, y, -0.3));
    for (const g of [...seat, ...back]) matte.push(dye(at(g, x, Y, z, 0, turn, 0), wood));
    for (const o of [-0.85, 0.85]) matte.push(dye(at(new THREE.BoxGeometry(0.07, 0.46, 0.5).translate(o, 0.23, 0), x, Y, z, 0, turn, 0), '#39424c'), dye(at(new THREE.BoxGeometry(0.07, 0.6, 0.05).translate(o, 0.68, -0.33), x, Y, z, 0, turn, 0), '#39424c'));
    const [px, pz] = [x + Math.cos(turn) * 3.6, z - Math.sin(turn) * 3.6];
    if (id === 'hielo') { // Blocks of ice.
      for (let k = 0; k < 3; k++) matte.push(dye(at(new THREE.BoxGeometry(0.9, 0.55, 0.7), px + (k - 1) * 0.5 * Math.cos(turn), Y + (k === 1 ? 0.82 : 0.27), pz - (k - 1) * 0.95 * Math.sin(turn), 0, turn + rand() * 0.3, 0), k === 1 ? '#d9f1fb' : '#a6d8ec'));
    } else { // Parasols on the beach, awnings in the desert.
      const tint = (id === 'playa' ? ['#ef5b43', '#1f9aa8', '#f4b32e'] : ['#b8432a', '#0f6f78', '#d9992b'])[i % 3]!;
      matte.push(dye(new THREE.CylinderGeometry(0.035, 0.035, 2.7, 6).translate(px, Y + 1.35, pz), '#e8e0cf'));
      matte.push(dye(new THREE.ConeGeometry(1.7, 0.62, 12, 1, true).translate(px, Y + 2.62, pz), (gx, _, gz) => (Math.floor(((Math.atan2(gz - pz, gx - px) + Math.PI) / Math.PI) * 6 + 0.02) % 2 ? tint : '#f6f0e2')));
    }
  }
  return { metal: join(metal.map(bare)), matte: join(matte.map(bare)) };
}
const bare = (g: THREE.BufferGeometry) => { g.deleteAttribute('uv'); return g; };
/** The wall under the deck and its posts, which stand in the water. */
function piles(look: Look): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const [X, Z] = [DECK.x, DECK.z];
  const wood = look.trees === 'pine' ? '#6f5a4a' : '#7c5a3a';
  for (const s of [-1, 1]) {
    parts.push(dye(new THREE.BoxGeometry(X * 2, 6, 0.3, 40, 6).translate(0, PARK.lip - 3.03, s * (Z - 0.16)), look.wall), dye(new THREE.BoxGeometry(0.3, 6, Z * 2, 6, 30).rotateY(0).translate(s * (X - 0.16), PARK.lip - 3.03, 0), look.wall));
    for (let i = 0; i <= 12; i++) parts.push(dye(new THREE.CylinderGeometry(0.2, 0.23, 6.4, 9, 5).translate(-X + (i / 12) * X * 2, PARK.lip - 2.75, s * (Z + 0.2)), wood));
    for (let i = 0; i <= 8; i++) parts.push(dye(new THREE.CylinderGeometry(0.2, 0.23, 6.4, 9, 5).translate(s * (X + 0.2), PARK.lip - 2.75, -Z + (i / 8) * Z * 2), wood));
  }
  return join(parts.map(bare));
}
/** The star that turns inside the ring of light. */
function starShape(size: number): THREE.BufferGeometry {
  const line = new THREE.Shape();
  for (let i = 0; i < 10; i++) { const [r, a] = [i % 2 ? size * 0.48 : size, (i / 10) * Math.PI * 2 + Math.PI / 2]; if (i) line.lineTo(Math.cos(a) * r, Math.sin(a) * r); else line.moveTo(Math.cos(a) * r, Math.sin(a) * r); }
  line.closePath();
  return new THREE.ExtrudeGeometry(line, { depth: size * 0.16, bevelEnabled: true, bevelThickness: size * 0.16, bevelSize: size * 0.12, bevelSegments: 1 }).translate(0, 0, -size * 0.08);
}

/** Everything of the place, and its stars. */
export function parkWorld(stage: Stage, id: string) {
  const [look, park] = [LOOKS[id]!, PARKS[id]!];
  const { quality, time, sky } = stage;
  const g = new THREE.Group();
  const mesh = (shape: THREE.BufferGeometry, material: THREE.Material) => { const m = new THREE.Mesh(shape, material); m.castShadow = m.receiveShadow = true; g.add(m); return m; };
  const { metal, matte } = furniture(id, park);
  mesh(metal, plain(0.26, 0.9)); mesh(matte, plain(0.8));
  const wet = lapped(plain(0.8), stage, LEVEL, 1.6, 0.7);
  mesh(piles(look), wet);
  g.add(parkMesh(stage, park, look), landMesh(stage, look));
  const tall = look.tall;
  g.add(openSea(stage, { reach: 2400, level: LEVEL, power: look.weather.power, tall, bottom: (x, z) => (under(x, z) ? LEVEL + 3 : look.coast(x, z)) }));
  // The bulbs shine by themselves.
  const bulbs = new THREE.InstancedMesh(new THREE.SphereGeometry(0.2, 12, 8), new THREE.MeshBasicMaterial({ color: new THREE.Color(look.lamp).multiplyScalar(id === 'playa' ? 1 : 6) }), LAMPS.length);
  LAMPS.forEach(([x, z], i) => bulbs.setMatrixAt(i, new THREE.Matrix4().makeTranslation(x - x * 0.045, LAMP_Y - 0.06, z - z * 0.075)));
  g.add(bulbs);

  const leaf = plantMaterial(time);
  const trees = around(look, Math.round(look.treeCount * quality.detail), 3, id === 'hielo' ? 0.7 : 0.45, [0.75, 1.45]);
  if (look.trees === 'palm') {
    // Some of them on the deck, in the corners.
    const own = [[-37, -20], [37, -20], [-37, 20], [37, 20], [-18, -26.4], [18, -26.4]].map(([x, z], i) => [x!, PARK.lip, z!, 0.85 + (i % 3) * 0.1, i * 1.9] as const);
    const kinds = [palm(1), palm(2)];
    kinds.forEach((shape, k) => g.add(plants(shape, leaf, [...trees, ...own].filter((_, i) => i % 2 === k))));
  } else g.add(plants(pine(), leaf, trees));
  g.add(plants(dye(stone([1.3, 0.9, 1.1], 1, 5, 0.7), id === 'oasis' ? '#b06a40' : id === 'hielo' ? '#c4d3e0' : '#8a857a'), leaf, around(look, Math.round(90 * quality.detail), 7, -1.4, [0.4, 1.9])));
  const afloat = floats(id, wet, Math.max(4, Math.round((id === 'hielo' ? 16 : 9) * quality.detail)));
  for (const f of afloat) g.add(f.g);

  const day = sky.light.clone().multiplyScalar(0.8);
  const many = (n: number) => Math.round(n * quality.detail);
  g.add(id === 'hielo' ? drift({ count: many(1500), color: new THREE.Color(1.1, 1.2, 1.35), size: 0.07, wind: [1.2, -1.5, 0.5], box: [44, 24, 44], alpha: 0.85 }, time)
    : drift({ count: many(id === 'oasis' ? 700 : 320), color: day, size: id === 'oasis' ? 0.045 : 0.035, wind: id === 'oasis' ? [1.8, 0.15, 0.9] : [0.7, 0.1, 0.4], box: [44, 16, 44], alpha: 0.55 }, time));

  const stars = park.stars.map(([x, z]) => {
    const c = crystal(stage, { size: 0.5, high: 1.15, color: look.star });
    const glass = c.g.children[0] as THREE.Mesh<THREE.BufferGeometry, THREE.MeshPhysicalMaterial>;
    glass.geometry.dispose(); glass.geometry = starShape(0.5); glass.material.opacity = 0.92; glass.material.emissiveIntensity = 0.55;
    c.g.position.set(x, ground(park, x, z), z);
    g.add(c.g);
    return c;
  });
  return {
    g, stars,
    move(now: number): void {
      for (const s of stars) if (s.g.visible) s.move(now);
      for (const f of afloat) {
        const y = waveAt(f.x, f.z, time.value, tall);
        f.g.position.set(f.x, LEVEL + y + f.sink, f.z);
        f.g.rotation.set((waveAt(f.x, f.z + 1.5, time.value, tall) - y) * -0.4, 0, (waveAt(f.x + 1.5, f.z, time.value, tall) - y) * 0.4);
      }
    },
  };
}
