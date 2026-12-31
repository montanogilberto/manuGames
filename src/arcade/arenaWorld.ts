import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { fbm, noise, randomOf, smooth } from '../../shared/arcade/land.ts';
import { ARENA, ARENAS } from '../../shared/arcade/robots.ts';
import { READY, type Surface } from './gfx/bake.ts';
import type { Rgb } from './gfx/atmosphere.ts';
import { drift } from './gfx/particles.ts';
import type { Volume } from './gfx/post.ts';
import { at, dye, join, plain, plantMaterial, stone, tube } from './gfx/shapes.ts';
import { CAUSTICS, lapped, openSea } from './gfx/water.ts';
import type { Setting, Stage } from './scene.ts';

/** The arenas of roboGMO: a platform over the sea, with its obstacles exactly where the server has them. Another arena needs its posts in `ARENAS` (shared) and its look here. */

/** Height of the water; the floor is at 0. */
const LEVEL = -1.5;
/** Half of the platform, with its parapet. */
const EDGE = ARENA + 1.1;
/** Domes of energy that the air can show at the same time. */
export const DOMES = 4;

const glsl = (c: Rgb) => `vec3(${c.map((v) => v.toFixed(3)).join(', ')})`;
/** Mist that lies on the water around the platform, and the light of the pulses on the air. */
const air = (color: Rgb, dense: number, high: number) => /* glsl */`
  uniform vec4 uDomes[${DOMES}]; uniform vec3 uDomeColors[${DOMES}];
  vec4 medium(vec3 p, vec3 dir) {
    float out2 = smoothstep(${(ARENA - 1).toFixed(1)}, ${(ARENA + 14).toFixed(1)}, max(abs(p.x), abs(p.z))); float tall = 1. - smoothstep(0., ${high.toFixed(1)}, p.y - ${LEVEL.toFixed(1)});
    float d = tall <= 0. ? 0. : smoothstep(.42, .76, fbm3(p * vec3(.06, .14, .06) - vec3(.07, 0., .04) * uTime)) * tall * (.1 + .9 * out2) * ${dense.toFixed(4)};
    float mu = max(0., dot(dir, uSun)); vec3 lit = ${glsl(color)} * (.6 + 1.8 * mu * mu * mu * mu) * d;
    for (int i = 0; i < ${DOMES}; i++) if (uDomes[i].w > 0.) { float r = length(p - vec3(uDomes[i].x, .4, uDomes[i].y)) - uDomes[i].z; lit += uDomeColors[i] * uDomes[i].w * (exp(-r * r * .9) + (r < 0. ? .03 : 0.)); }
    return vec4(lit, d);
  }`;

interface Look extends Pick<Setting, 'weather' | 'grade' | 'ambient'> {
  mist: { color: Rgb; dense: number; high: number }; /** Waves. */ tall: number;
  floor: Surface; tint: Rgb; rough: number;
  /** `vec4 paint(vec2 p)`: color and how much of it. */ paint: string;
  /** Light of the lines on the floor and of the parapet. */ glow: Rgb;
  low: Surface; lowTint: Rgb; high: Surface; highTint: Rgb; /** Meters over the water between which one gives way to the other. */ from: number; to: number;
  wall: string; dust: string; trees: 'palm' | 'pine' | null;
  /** Height of the bottom of the sea and of the land around. */ coast(x: number, z: number): number;
}
const away = (x: number, z: number) => Math.max(Math.abs(x), Math.abs(z)) - EDGE;
const HEX = /* glsl */`
  float hexEdge(vec2 p, float size) { p /= size; vec2 r = vec2(1., 1.7320508); vec2 a = mod(p, r) - r * .5, b = mod(p - r * .5, r) - r * .5; vec2 g = dot(a, a) < dot(b, b) ? a : b; g = abs(g); return (.5 - max(dot(g, r * .5), g.x)) * size; }
  float tone(vec2 p, float size) { p /= size; vec2 r = vec2(1., 1.7320508); vec2 a = mod(p, r) - r * .5, b = mod(p - r * .5, r) - r * .5; vec2 id = p - (dot(a, a) < dot(b, b) ? a : b); return fract(sin(dot(floor(id * 2. + .5), vec2(12.98, 78.23))) * 43758.); }`;

export const LOOKS: Record<string, Look> = {
  // Noon among islands: a training ground of the coast guard.
  isla: {
    weather: { height: 44, turn: 148, haze: 0.8, power: 0.2, clouds: 0.4, fog: 0.0012, thin: 0.02, ground: 0x3d8890 },
    grade: { exposure: 1.3, saturation: 1.16, contrast: 1.02, dark: [0.96, 1, 1.05], light: [1.03, 1, 0.97], bloom: 0.12, glow: 1.9, rays: 0.4, heat: 0 },
    ambient: 1.5, mist: { color: [0.85, 0.94, 1], dense: 0.02, high: 5 }, tall: 0.6, floor: 'concrete', tint: [1.02, 1.04, 1.04], rough: 0.9, glow: [0.1, 0.95, 1],
    paint: /* glsl */`vec4 paint(vec2 p) { float r = length(p); float a = atan(p.y, p.x); float m = max(abs(p.x), abs(p.y));
      if (m > 21.6) return fract((p.x + p.y) * .42) < .5 ? vec4(.95, .66, .1, .9) : vec4(.05, .07, .09, .9);
      if (r > 3.1 && r < 6.4) return abs(r - 4.75) > 1.4 ? vec4(.94, .94, .9, .9) : vec4(.03, .42, .52, .85);
      if (r > 6.4 && r < 10.5 && fract(a * 1.27324 + .5) < .14) return vec4(.94, .94, .9, .8); if (abs(r - 17.) < .3) return vec4(.93, .36, .2, .85);
      return tone(p, 2.2) < .16 ? vec4(.03, .42, .52, .4) : vec4(0.); }`,
    low: 'sand', lowTint: [1.14, 1.12, 1.06], high: 'grass', highTint: [1.05, 1.1, 0.88], from: 1.4, to: 3.2, wall: '#d8d6cb', dust: '#e4ddc8', trees: 'palm',
    coast: (x, z) => { const r = away(x, z); return LEVEL - 0.7 - 5 * smooth(-2, 30, r) + smooth(0.02, 0.36, fbm(x / 60 + 4.1, z / 60, 3, 8) + 0.05) * smooth(9, 34, r) * (9 + 26 * smooth(50, 200, r)); },
  },
  // Sunset over a drowned temple.
  ruinas: {
    weather: { height: 17, turn: 128, haze: 1.8, power: 0.25, clouds: 0.3, fog: 0.002, thin: 0.016, ground: 0xa87846, dust: [1.14, 0.94, 0.76] },
    grade: { exposure: 1.5, saturation: 1.14, contrast: 1.02, dark: [0.99, 0.97, 1.07], light: [1.06, 1, 0.92], bloom: 0.13, glow: 1.9, rays: 0.55, heat: 0.5 },
    ambient: 1.75, mist: { color: [1.1, 0.74, 0.46], dense: 0.024, high: 6 }, tall: 0.3, floor: 'concrete', tint: [1.42, 1.1, 0.8], rough: 1, glow: [1, 0.45, 0.08],
    paint: /* glsl */`vec4 paint(vec2 p) { float r = length(p); float m = max(abs(p.x), abs(p.y)); vec2 g = abs(fract(p / 1.7) - .5); float star = min(max(g.x, g.y), (g.x + g.y) * .7071);
      vec4 tile = star < .2 ? vec4(.9, .55, .14, .9) : star < .27 ? vec4(.93, .88, .76, .9) : star < .4 ? vec4(.03, .36, .42, .9) : vec4(.55, .17, .09, .88);
      if (m > 20.4 && m < 22.2) return tile; if (r > 4.2 && r < 5.9) return tile; if (abs(r - 4.) < .14 || abs(r - 6.1) < .14 || abs(m - 20.2) < .14) return vec4(.93, .88, .76, .9);
      if (r > 2.2 && r < 4. && fract(atan(p.y, p.x) * 1.9099) < .5) return vec4(.55, .17, .09, .7);
      vec2 s = p / 2.; s.x += .5 * mod(floor(s.y), 2.); vec2 e = min(fract(s), 1. - fract(s)); float id = fract(sin(dot(floor(s), vec2(12.98, 78.23))) * 43758.); float cut = min(e.x, e.y);
      return cut < .022 ? vec4(.16, .09, .05, .85) : vec4(mix(vec3(.5, .33, .19), vec3(.8, .58, .36), id), .42); }`,
    low: 'sand', lowTint: [1.06, 0.88, 0.7], high: 'sand', highTint: [1.02, 0.74, 0.52], from: 1.5, to: 9, wall: '#c79a68', dust: '#d9a869', trees: null,
    coast: (x, z) => { const r = away(x, z); const dune = Math.max(0, 1 - Math.abs(fbm(x / 60, z / 90, 3, 21)) * 2.2) ** 2; return LEVEL - 0.6 - 2.6 * smooth(-2, 14, r) + 4.4 * smooth(12, 52, r + noise(x / 26, z / 26, 6) * 14) + dune * 13 * smooth(34, 90, r) + smooth(0.03, 0.13, fbm(x / 130, z / 130, 3, 23)) * smooth(150, 260, r) * 60; },
  },
  // A cold morning on the ice.
  glaciar: {
    weather: { height: 21, turn: 205, haze: 0.55, power: 0.21, clouds: 0.44, fog: 0.0016, thin: 0.01, ground: 0xb4c8dc },
    grade: { exposure: 1.22, saturation: 1.16, contrast: 1.03, dark: [0.91, 0.99, 1.11], light: [1.03, 1, 0.97], bloom: 0.12, glow: 2, rays: 0.45, heat: 0 },
    ambient: 1.4, mist: { color: [0.86, 0.95, 1.08], dense: 0.034, high: 5 }, tall: 0.45, floor: 'concrete', tint: [1.12, 1.5, 1.86], rough: 0.42, glow: [0.35, 0.5, 1],
    paint: /* glsl */`vec4 paint(vec2 p) { float r = length(p); float m = max(abs(p.x), abs(p.y)); float crack = smoothstep(.02, 0., abs(cloudy(p * .019) - .5)) + .6 * smoothstep(.015, 0., abs(cloudy2(p * .043 + .3) - .5));
      if (m > 21.4) return vec4(.93, .96, 1., .92); if (m > 20.8) return vec4(.08, .2, .55, .85); if (abs(r - 8.) < .22) return vec4(.85, .16, .25, .85); if (r > 3.4 && r < 4.6) return vec4(.93, .96, 1., .85);
      if (r > 8.2 && r < 8.7) return vec4(.93, .96, 1., .8); return vec4(.8, .95, 1., clamp(crack * .8 + .1 * tone(p, 3.2), 0., 1.)); }`,
    low: 'rock', lowTint: [0.8, 0.9, 1.05], high: 'snow', highTint: [1, 1, 1], from: 0.1, to: 0.9, wall: '#a9bfd4', dust: '#eef5ff', trees: 'pine',
    coast: (x, z) => { const r = away(x, z); const ridge = Math.max(0, 1 - Math.abs(fbm(x / 120, z / 120, 4, 33)) * 2) ** 2; return LEVEL - 0.9 - 4 * smooth(-2, 22, r) + smooth(0, 0.22, fbm(x / 48, z / 48, 3, 31) + 0.04) * smooth(8, 30, r) * 8 + ridge * 90 * smooth(130, 300, r); },
  },
};
/** The domes of light in the air, which the screen moves. */
export const domes = () => ({ at: Array.from({ length: DOMES }, () => new THREE.Vector4()), color: Array.from({ length: DOMES }, () => new THREE.Vector3()) });
export type Domes = ReturnType<typeof domes>;
export const settingOf = (id: string, d: Domes): Setting => {
  const l = LOOKS[id]!;
  const mist: Volume = { code: air(l.mist.color, l.mist.dense, l.mist.high), far: 110, uniforms: { uDomes: { value: d.at }, uDomeColors: { value: d.color } } };
  return { weather: l.weather, grade: l.grade, ambient: l.ambient, volume: () => mist, field: [35, 35], surfaces: [...new Set<Surface>([l.floor, l.low, l.high, 'rock', 'water'])], near: 0.5, far: 1600 };
};

/** Varyings with the place in the world and the way each point faces. */
function placed(s: { vertexShader: string }): void {
  s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vAt; varying vec3 vUp;').replace('#include <project_vertex>', '#include <project_vertex>\nvAt = (modelMatrix * vec4(transformed, 1.)).xyz; vUp = normal;');
}
/** The floor: plates with their joints, paint and wear, and lines of light that run through it. */
function floorMaterial(stage: Stage, look: Look): THREE.MeshStandardMaterial {
  const { bake, time } = stage;
  const c = bake.surface(look.floor);
  const m = new THREE.MeshStandardMaterial({ roughness: 1 });
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, { ...bake.noise, uTime: time, cMap: { value: c.map }, cNormal: { value: c.normal }, cOrm: { value: c.orm } });
    placed(s);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', /* glsl */`#include <common>
      precision highp int; varying vec3 vAt; varying vec3 vUp; uniform float uTime; uniform sampler2D cMap, cNormal, cOrm; ${READY} ${HEX}
      vec3 floorNormal, floorGlow; float floorRough; ${look.paint}`)
      .replace('#include <map_fragment>', /* glsl */`
        vec2 p = vAt.xz; float n = cloudy(p * .013 + .2); float fine = cloudy2(p * .11); float w = length(fwidth(p)) * .7; float r = length(p); float m = max(abs(p.x), abs(p.y));
        vec2 pa = p * .19; vec4 bump = texture2D(cNormal, pa); vec3 orm = texture2D(cOrm, pa).rgb; vec3 color = texture2D(cMap, pa).rgb * ${glsl(look.tint)};
        vec4 k = paint(p); float worn = smoothstep(.3, .52, fine * .6 + n * .5) * .35 + .65; color = mix(color, k.rgb * (.7 + .5 * fine), k.a * worn);
        ${look === LOOKS.ruinas ? '' : 'float joint = hexEdge(p, 2.2); color *= mix(.42, 1., smoothstep(.0, .035 + w, joint));'}
        // Burns and scratches of other battles, and the dark at the foot of the walls.
        float burn = smoothstep(.62, .76, cloudy2(p * .031 + .7)); color *= 1. - burn * .38; color *= .8 + .4 * n; color *= mix(.55, 1., smoothstep(0., .9, ${ARENA.toFixed(1)} - m));
        float beat = .55 + .45 * sin(uTime * 2.2 - r * .55); float ring = smoothstep(.09 + w, .03, abs(r - 7.2)) + smoothstep(.07 + w, .02, abs(m - 19.6)); float spoke = smoothstep(.06 + w, .02, min(abs(p.x), abs(p.y))) * step(7.2, r) * step(m, 19.6);
        float run = smoothstep(.86, 1., fract(r * .09 - uTime * .35)); floorGlow = ${glsl(look.glow)} * (ring * (.35 + beat * .8) + spoke * (.16 + run * 3.)); color *= 1. - .6 * min(1., ring + spoke);
        diffuseColor.rgb *= color; floorRough = clamp(mix(orm.g, .55, k.a * .5) * ${look.rough.toFixed(2)} + burn * .2, .1, 1.);
        vec2 bend = bump.xy * 2. - 1.; floorNormal = vAt.y > -.01 ? normalize(vec3(bend.x * .5, 1., bend.y * .5)) : normalize(vUp);`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = floorRough;')
      .replace('#include <normal_fragment_maps>', 'normal = normalize((viewMatrix * vec4(floorNormal, 0.)).xyz);')
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += floorGlow;');
  };
  return m;
}
/** Sand, grass or snow by height, and rock on the slopes. Under the water, the light dances and the red is lost. */
function landMaterial(stage: Stage, look: Look): THREE.MeshStandardMaterial {
  const { bake, time } = stage;
  const [a, b, r] = [bake.surface(look.low), bake.surface(look.high), bake.surface('rock')];
  const m = new THREE.MeshStandardMaterial({ roughness: 1 });
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, { ...bake.noise, uTime: time, aMap: { value: a.map }, bMap: { value: b.map }, rMap: { value: r.map } });
    placed(s);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', /* glsl */`#include <common>
      precision highp int; varying vec3 vAt; varying vec3 vUp; uniform float uTime; uniform sampler2D aMap, bMap, rMap; ${READY} ${CAUSTICS} float landRough;`)
      .replace('#include <map_fragment>', /* glsl */`
        vec3 up = normalize(vUp); vec2 p = vAt.xz; float broad = cloudy(p / 300.); float fine = cloudy2(p / 50.); float high = vAt.y - ${LEVEL.toFixed(2)};
        vec3 color = mix(texture2D(aMap, p * .12).rgb * ${glsl(look.lowTint)}, texture2D(bMap, p * .12).rgb * ${glsl(look.highTint)}, smoothstep(${look.from.toFixed(1)}, ${look.to.toFixed(1)}, high + (fine - .5) * 1.5));
        float slope = smoothstep(.84, .66, up.y + (fine - .5) * .16); color = mix(color, texture2D(rMap, vAt.xy * .05 + vAt.z * .03).rgb * ${glsl(look.lowTint)}, slope); color *= .76 + broad * .5;
        float wet = smoothstep(.6, .06, high); color *= 1. - wet * .4; landRough = mix(.92, .25, wet * step(0., high));
        if (high < 0.) { float c = caustics(mod(p * .7, 6.28318) - 250., uTime * .55 + 23.); color *= exp(high * vec3(.34, .07, .045)) * (1. + c * 3.4 * smoothstep(0., -.6, high) * exp(high * .24)); }
        diffuseColor.rgb *= color;`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = landRough;');
  };
  return m;
}
/** One grid, with small squares near the platform and larger ones toward the horizon. */
function landMesh(stage: Stage, look: Look): THREE.Mesh {
  const n = Math.round(stage.quality.land * 0.8);
  const reach = (i: number) => { const t = (i / n) * 2 - 1; return Math.sign(t) * (Math.abs(t) * 120 + Math.abs(t) ** 5 * 500); };
  const [p, index]: [Float32Array, number[]] = [new Float32Array((n + 1) ** 2 * 3), []];
  for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) {
    const [x, z] = [reach(i), reach(j)];
    const k = j * (n + 1) + i;
    p.set([x, look.coast(x, z), z], k * 3);
    if (i < n && j < n) index.push(k, k + n + 1, k + 1, k + 1, k + n + 1, k + n + 2);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(p, 3)); g.setIndex(index); g.computeVertexNormals();
  return new THREE.Mesh(g, landMaterial(stage, look));
}

const bare = (g: THREE.BufferGeometry) => { g.deleteAttribute('uv'); return g; };
/** Leaves that open from the ground, for the planters and the shore. */
function agave(count: number, long: number): THREE.BufferGeometry {
  return join(Array.from({ length: count }, (_, i) => {
    const [turn, lift] = [i * 2.4, 0.35 + (i / count) * 0.95];
    const p: number[] = [];
    for (const s of [-1, 1]) p.push(0, 0, 0, long * 0.5 * Math.cos(lift), long * 0.5 * Math.sin(lift) + 0.06, s * long * 0.13, long * Math.cos(lift * 0.8), long * Math.sin(lift * 0.8), 0);
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.computeVertexNormals();
    return dye(at(g, 0, 0, 0, 0, turn, 0), i % 3 ? '#4f8f3c' : '#7fb04a', (_, y) => y * 0.05);
  }));
}
function palm(): THREE.BufferGeometry {
  const parts = [dye(tube(Array.from({ length: 7 }, (_, i) => { const t = i / 6; return { at: [1.1 * t * t, -0.4 + t * 6.6, 0] as const, r: 0.3 - t * 0.13 }; }), 7), (_, y) => (Math.floor(y * 3) % 2 ? '#7d6243' : '#937450'), (_, y) => Math.max(0, y) * 0.006)];
  for (let f = 0; f < 11; f++) {
    const [long, lift] = [2.7 + (f % 4) * 0.25, 0.75 - (f % 3) * 0.5];
    const p: number[] = [];
    const on = (t: number, s: number): [number, number, number] => [t * long, lift * t * 1.7 - t * t * (1.5 + lift * 0.9) - Math.abs(s) * 0.22, s];
    for (let i = 0; i < 7; i++) for (const s of [-1, 1]) p.push(...on(i / 7, 0), ...on(i / 7 + 0.16, 0), ...on(Math.min(1.08, i / 7 + 0.24), s * 0.62 * Math.sin(Math.PI * Math.min(1, 0.22 + (i / 7) * 0.8))));
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.computeVertexNormals();
    parts.push(dye(at(g, 1.1, 6.2, 0, 0, f * 2.4, 0), f % 3 ? '#5c9636' : '#7fae3f', (x, _, z) => 0.03 + Math.hypot(x - 1.1, z) * 0.045));
  }
  return join(parts.map(bare));
}
const pine = (): THREE.BufferGeometry => join([dye(new THREE.CylinderGeometry(0.16, 0.3, 2, 6).translate(0, 0.7, 0), '#4c3524'), ...[0, 1, 2, 3].map((i) => dye(new THREE.ConeGeometry(2.1 - i * 0.45, 2.2, 9).translate(0, 2.2 + i * 1.25, 0), (x, y) => (y > 1.9 + i * 1.25 || x > 1.2 - i * 0.3 ? '#e4edf5' : '#1f5a3c'), (_, y) => y * 0.012))]);

/** Each obstacle, as wide as the server says: `solid` is matte, `light` shines. */
function posts(id: string): { solid: THREE.BufferGeometry; light: THREE.BufferGeometry } {
  const [solid, light]: [THREE.BufferGeometry[], THREE.BufferGeometry[]] = [[], []];
  const drum = (x: number, z: number, r0: number, r1: number, y0: number, y1: number, color: Parameters<typeof dye>[1], sides = 28) => dye(new THREE.CylinderGeometry(r1, r0, y1 - y0, sides, 3).translate(x, (y0 + y1) / 2, z), color);
  const hoop = (x: number, z: number, r: number, y: number, thick = 0.05) => light.push(dye(new THREE.TorusGeometry(r, thick, 6, 40).rotateX(Math.PI / 2).translate(x, y, z), '#ffffff'));
  for (const [i, [x, z, r, h]] of ARENAS[id]!.posts.entries()) {
    const main = i === 0;
    if (id === 'isla') { // Tanks of the station, and planters.
      solid.push(drum(x, z, r, r, 0, 0.35, '#2d3a44'), drum(x, z, r * 0.95, r * 0.95, 0.35, h - 0.3, (px, py, pz) => { const a = Math.atan2(pz - z, px - x); return main ? (py > h * 0.55 ? '#f0efe8' : '#1f8c9c') : Math.floor((a / Math.PI) * 6 + 12) % 2 ? '#f0efe8' : '#ea5c3a'; }), drum(x, z, r, r * 0.92, h - 0.3, h, '#2d3a44'));
      hoop(x, z, r * 0.96, h * 0.52);
      if (main) { solid.push(dye(new THREE.SphereGeometry(r * 0.8, 28, 10, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.45, 1).translate(x, h, z), '#c4ced6')); hoop(x, z, r * 0.55, h + r * 0.27, 0.07); } else solid.push(at(agave(17, r * 1.05), x, h, z));
    } else if (id === 'ruinas') { // Broken columns, each drum a little turned.
      const drums = Math.max(3, Math.round(h / 0.75));
      solid.push(drum(x, z, r, r, 0, 0.3, '#a87a4c', 8));
      for (let k = 0; k < drums; k++) {
        const [y0, y1] = [0.3 + ((h - 0.3) * k) / drums, 0.3 + ((h - 0.3) * (k + 1)) / drums];
        // Cut into faces, so that the top does not shine like a fan.
        const whole = new THREE.CylinderGeometry(r * 0.93, r * 0.97, y1 - y0 - 0.03, 48, 1);
        const g = whole.toNonIndexed(); whole.dispose();
        const p = g.getAttribute('position');
        // Flutes, and the last drum broken at a slant.
        for (let q = 0; q < p.count; q++) { const [px, py, pz] = [p.getX(q), p.getY(q), p.getZ(q)]; const f = Math.hypot(px, pz) > r * 0.5 ? 1 - 0.05 * (0.5 + 0.5 * Math.cos(Math.atan2(pz, px) * 16)) : 1; p.setXYZ(q, px * f, py + (k === drums - 1 && py > 0 ? (px * 0.32 + Math.sin(px * 2 + pz * 3) * 0.05 * (Math.hypot(px, pz) / r)) : 0), pz * f); }
        g.computeVertexNormals();
        solid.push(dye(at(g, x, (y0 + y1) / 2, z, 0, k * 0.7 + i, 0), k === 1 ? '#1d6f78' : k % 2 ? '#c99a66' : '#b98856'));
      }
      if (main) { hoop(x, z, r * 0.98, 1.2, 0.07); hoop(x, z, r * 0.98, 2.1, 0.05); } else hoop(x, z, r * 0.99, 0.34, 0.04);
    } else { // Ice that grew out of the floor, with light inside.
      const rand = randomOf(i + 4);
      solid.push(drum(x, z, r, r * 0.96, 0, 0.45, '#e9f3fb', 18));
      for (let k = 0; k < 9; k++) {
        const [a, d] = [(k / 8) * Math.PI * 2, k === 8 ? 0 : r * 0.56];
        const [tall, wide] = [k === 8 ? h * 1.15 : h * (0.55 + rand() * 0.5), r * (k === 8 ? 0.52 : 0.36)];
        solid.push(dye(at(new THREE.CylinderGeometry(wide * 0.25, wide, tall, 6, 1), x + Math.cos(a) * d, tall / 2, z + Math.sin(a) * d, Math.sin(a) * 0.1, k, -Math.cos(a) * 0.1), (_, py) => (py > tall * 0.7 ? '#eaf8ff' : '#6fc4e8')));
      }
      hoop(x, z, r * 0.99, 0.47, 0.05);
    }
  }
  return { solid: join(solid.map(bare)), light: join(light.map(bare)) };
}
/** The parapet, the towers of the corners and what holds up the platform. */
function platform(look: Look): { dry: THREE.BufferGeometry; wet: THREE.BufferGeometry; light: THREE.BufferGeometry } {
  const [dry, wet, light]: [THREE.BufferGeometry[], THREE.BufferGeometry[], THREE.BufferGeometry[]] = [[], [], []];
  const side = ARENA * 2;
  for (const s of [-1, 1]) for (const turn of [0, Math.PI / 2]) {
    const put = (g: THREE.BufferGeometry) => g.rotateY(turn);
    for (let i = 0; i < 6; i++) dry.push(dye(put(new RoundedBoxGeometry(side / 6 - 0.12, 0.8, 0.8, 2, 0.12).translate(-ARENA + (side / 6) * (i + 0.5), 0.36, s * (ARENA + 0.42))), i % 2 ? look.wall : '#f2f0ea'));
    light.push(dye(put(new THREE.BoxGeometry(side - 1.6, 0.07, 0.1).translate(0, 0.79, s * (ARENA + 0.42))), '#ffffff'));
    wet.push(dye(put(new THREE.BoxGeometry(EDGE * 2, 3.4, 0.3, 30, 5).translate(0, -1.72, s * (EDGE - 0.16))), look.wall));
    for (let i = 0; i <= 8; i++) wet.push(dye(put(new THREE.CylinderGeometry(0.32, 0.4, 5, 10, 4).translate(-EDGE + (i / 8) * EDGE * 2, -2.6, s * (EDGE + 0.12))), '#5c6670'));
  }
  for (const x of [-1, 1]) for (const z of [-1, 1]) {
    const [cx, cz] = [x * (ARENA + 0.5), z * (ARENA + 0.5)];
    dry.push(dye(new THREE.CylinderGeometry(0.95, 1.1, 1.5, 8).translate(cx, 0.72, cz), '#38434d'), dye(new THREE.CylinderGeometry(0.34, 0.6, 1.6, 8).translate(cx, 2.2, cz), look.wall));
    light.push(dye(new THREE.OctahedronGeometry(0.5, 0).scale(0.8, 1.3, 0.8).translate(cx, 3.6, cz), '#ffffff'));
  }
  return { dry: join(dry.map(bare)), wet: join(wet.map(bare)), light: join(light.map(bare)) };
}

/** Everything of the place that stands still. */
export function arenaWorld(stage: Stage, id: string): THREE.Group {
  const look = LOOKS[id]!;
  const { quality, time, sky } = stage;
  const g = new THREE.Group();
  const mesh = (shape: THREE.BufferGeometry, material: THREE.Material, shadow = true) => { const m = new THREE.Mesh(shape, material); m.castShadow = m.receiveShadow = shadow; g.add(m); return m; };
  const floor = mesh(new THREE.PlaneGeometry(EDGE * 2, EDGE * 2).rotateX(-Math.PI / 2), floorMaterial(stage, look));
  floor.castShadow = false;
  const [frame, own] = [platform(look), posts(id)];
  mesh(join([frame.dry, own.solid]), plain(id === 'glaciar' ? 0.32 : 0.7));
  mesh(frame.wet, lapped(plain(0.8), stage, LEVEL, 1.4, 0.7));
  const shine = new THREE.MeshBasicMaterial({ color: new THREE.Color(...look.glow).multiplyScalar(3.4), vertexColors: true });
  mesh(join([frame.light, own.light]), shine, false);
  g.add(landMesh(stage, look), openSea(stage, { reach: 1500, level: LEVEL, power: look.weather.power, tall: look.tall, bottom: (x, z) => (away(x, z) < -1.5 ? LEVEL + 3 : look.coast(x, z)) }));

  const leaf = plantMaterial(time);
  const rand = randomOf(11);
  const grow = (shape: THREE.BufferGeometry, count: number, low: number, size: readonly [number, number]) => {
    const all = new THREE.InstancedMesh(shape, leaf, Math.max(1, count));
    const [m, q, up] = [new THREE.Matrix4(), new THREE.Quaternion(), new THREE.Vector3(0, 1, 0)];
    let n = 0;
    for (let tries = 0; tries < count * 25 && n < count; tries++) {
      const [a, r] = [rand() * Math.PI * 2, EDGE + 6 + rand() ** 1.6 * 130];
      const [x, z] = [Math.cos(a) * r * 1.25, Math.sin(a) * r];
      const y = look.coast(x, z);
      if (away(x, z) < 6 || y < LEVEL + low || y > LEVEL + 28 || Math.abs(look.coast(x + 1.5, z) - y) > 1) continue;
      const k = size[0] + rand() * (size[1] - size[0]);
      all.setMatrixAt(n++, m.compose(new THREE.Vector3(x, y - 0.15, z), q.setFromAxisAngle(up, rand() * 6.28), new THREE.Vector3(k, k, k)));
    }
    all.count = n; all.computeBoundingSphere(); g.add(all);
  };
  if (look.trees) grow(look.trees === 'palm' ? palm() : pine(), Math.round(150 * quality.detail), 0.6, [0.75, 1.5]);
  grow(dye(stone([1.5, 1.1, 1.2], 1, 5, 0.7), id === 'ruinas' ? '#b06a40' : id === 'glaciar' ? '#c4d3e0' : '#8a857a'), Math.round(120 * quality.detail), -1.4, [0.5, 2.6]);

  const day = sky.light.clone().multiplyScalar(0.8);
  const many = (n: number) => Math.round(n * quality.detail);
  g.add(id === 'glaciar' ? drift({ count: many(1300), color: new THREE.Color(1.1, 1.2, 1.35), size: 0.08, wind: [1.2, -1.5, 0.5], box: [52, 26, 52], alpha: 0.8 }, time)
    : drift({ count: many(id === 'ruinas' ? 700 : 260), color: day, size: 0.05, wind: id === 'ruinas' ? [1.8, 0.15, 0.9] : [0.7, 0.1, 0.4], box: [52, 20, 52], alpha: 0.5 }, time));
  return g;
}
