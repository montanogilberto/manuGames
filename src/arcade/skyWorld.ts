import * as THREE from 'three';
import { randomOf } from '../../shared/arcade/land.ts';
import { groundAt, WORLD_R, type MapId } from '../../shared/arcade/vuelo.ts';
import { READY, type Surface } from './gfx/bake.ts';
import type { Rgb } from './gfx/atmosphere.ts';
import { drift } from './gfx/particles.ts';
import type { Volume } from './gfx/post.ts';
import { at, dye, join, plantMaterial, stone, tube } from './gfx/shapes.ts';
import { CAUSTICS, openSea } from './gfx/water.ts';
import type { Setting, Stage } from './scene.ts';

/** The places of the flying games: avionesGMO and pajarosGMO share them. Another place needs its height in `groundAt` and its look here. */

/** Clouds that can be crossed: lumps of mist at a certain height. */
const clouds = (color: Rgb, high: number, thick: number, dense: number): Volume['code'] => /* glsl */`
  vec4 medium(vec3 p, vec3 dir) {
    float layer = 1. - smoothstep(0., ${thick.toFixed(1)}, abs(p.y - ${high.toFixed(1)})); float sea = (1. - smoothstep(0., 14., p.y)) * .25; if (layer + sea <= 0.) return vec4(0.);
    float n = fbm3(p * vec3(.016, .03, .016) - vec3(.02, 0., .012) * uTime); float d = (smoothstep(.54, .74, n) * layer + smoothstep(.5, .8, n) * sea) * ${dense.toFixed(4)};
    float mu = max(0., dot(dir, uSun)); return vec4(vec3(${color.map((c) => c.toFixed(3)).join(', ')}) * (.7 + 1.6 * mu * mu * mu * mu) * d, d);
  }`;

interface Look extends Omit<Setting, 'volume' | 'near' | 'far' | 'surfaces'> { mist: Volume; low: Surface; lowTint: Rgb; high: Surface; highTint: Rgb; rock: Rgb; /** Heights between which the low ground gives way to the high one. */ from: number; to: number; tall: number; trees: 'palm' | 'cactus' | 'pine' }
const LOOKS: Record<MapId, Look> = {
  islas: {
    weather: { height: 34, turn: -50, haze: 0.8, power: 0.2, clouds: 0.4, fog: 0.0009, thin: 0.006, ground: 0x2f6f78 },
    grade: { exposure: 1.45, saturation: 1.15, contrast: 1, dark: [0.96, 1, 1.05], light: [1.03, 1, 0.97], bloom: 0.1, glow: 2.3, rays: 0.5, heat: 0 },
    ambient: 1.6, mist: { code: clouds([0.95, 0.98, 1.05], 92, 16, 0.02), far: 420 }, low: 'sand', lowTint: [1.12, 1.1, 1.05], high: 'grass', highTint: [1.05, 1.1, 0.9], rock: [0.95, 0.92, 0.86], from: 1.6, to: 4, tall: 1.2, trees: 'palm',
  },
  canon: {
    weather: { height: 19, turn: 120, haze: 1.8, power: 0.23, clouds: 0.28, fog: 0.0013, thin: 0.008, ground: 0xa87846, dust: [1.1, 0.96, 0.8] },
    grade: { exposure: 1.4, saturation: 1.12, contrast: 1.02, dark: [0.98, 0.98, 1.06], light: [1.05, 1, 0.93], bloom: 0.1, glow: 2.3, rays: 0.55, heat: 0.4 },
    ambient: 1.6, mist: { code: clouds([1.05, 0.82, 0.58], 100, 14, 0.014), far: 420 }, low: 'sand', lowTint: [1, 0.86, 0.7], high: 'sand', highTint: [1.02, 0.74, 0.52], rock: [1.4, 0.72, 0.45], from: 8, to: 40, tall: 0.45, trees: 'cactus',
  },
  glaciar: {
    weather: { height: 14, turn: 35, haze: 0.55, power: 0.21, clouds: 0.46, fog: 0.0012, thin: 0.006, ground: 0xb4c8dc },
    grade: { exposure: 1.25, saturation: 1.12, contrast: 1.03, dark: [0.92, 0.99, 1.1], light: [1.03, 1, 0.97], bloom: 0.09, glow: 2.4, rays: 0.5, heat: 0 },
    ambient: 1.45, mist: { code: clouds([0.9, 0.97, 1.08], 84, 18, 0.022), far: 420 }, low: 'rock', lowTint: [0.8, 0.9, 1.05], high: 'snow', highTint: [1, 1, 1], rock: [0.72, 0.84, 1.02], from: 1, to: 6, tall: 0.9, trees: 'pine',
  },
};
export const islandSetting = (map: MapId): Setting => { const l = LOOKS[map]; return { weather: l.weather, grade: l.grade, ambient: l.ambient, volume: () => l.mist, surfaces: [...new Set<Surface>([l.low, l.high, 'rock', 'water'])], near: 0.5, far: 3200 }; };

const glsl = (c: Rgb) => `vec3(${c.map((v) => v.toFixed(3)).join(', ')})`;
/** Two surfaces by height and rock on the slopes. Under the water, the light dances and the red is lost. */
function landMaterial(stage: Stage, look: Look): THREE.MeshStandardMaterial {
  const { bake, time } = stage;
  const [a, b, r] = [bake.surface(look.low), bake.surface(look.high), bake.surface('rock')];
  const m = new THREE.MeshStandardMaterial({ roughness: 1 });
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, { ...bake.noise, uTime: time, aMap: { value: a.map }, aNormal: { value: a.normal }, aOrm: { value: a.orm }, bMap: { value: b.map }, bNormal: { value: b.normal }, bOrm: { value: b.orm }, rMap: { value: r.map }, rNormal: { value: r.normal } });
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vAt; varying vec3 vUp;').replace('#include <project_vertex>', '#include <project_vertex>\nvAt = (modelMatrix * vec4(transformed, 1.)).xyz; vUp = normal;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', /* glsl */`#include <common>
      precision highp int; varying vec3 vAt; varying vec3 vUp; uniform float uTime; uniform sampler2D aMap, aNormal, aOrm, bMap, bNormal, bOrm, rMap, rNormal; ${READY} ${CAUSTICS}
      vec3 landNormal; float landRough;`)
      .replace('#include <map_fragment>', /* glsl */`
        vec3 up = normalize(vUp); vec2 p = vAt.xz; float broad = cloudy(p / 420.); float fine = cloudy2(p / 60.); float far = smoothstep(60., 320., length(vViewPosition));
        vec2 pa = p * .09, pb = mat2(.8, .6, -.6, .8) * p * .017; vec4 na = texture2D(aNormal, pa), nb = texture2D(bNormal, pa);
        vec3 ca = mix(texture2D(aMap, pa).rgb, texture2D(aMap, pb).rgb, .3 + .5 * far) * ${glsl(look.lowTint)}, cb = mix(texture2D(bMap, pa).rgb, texture2D(bMap, pb).rgb, .3 + .5 * far) * ${glsl(look.highTint)};
        float k = smoothstep(${look.from.toFixed(1)}, ${look.to.toFixed(1)}, vAt.y + (fine - .5) * ${((look.to - look.from) * 1.5).toFixed(1)}); vec3 color = mix(ca, cb, k); landRough = mix(texture2D(aOrm, pa).g, texture2D(bOrm, pa).g, k);
        vec2 bend = (mix(na.xy, nb.xy, k) * 2. - 1.) * (1. - far * .8); vec3 bent = normalize(vec3(up.x + bend.x, up.y, up.z + bend.y));
        float slope = smoothstep(.82, .64, up.y + (fine - .5) * .16);
        if (slope > .01) {
          vec3 w = pow(abs(up), vec3(4.)); w /= w.x + w.y + w.z; vec3 q = vAt * .05;
          vec3 cr = (texture2D(rMap, q.zy).rgb * w.x + texture2D(rMap, q.xz).rgb * w.y + texture2D(rMap, q.xy).rgb * w.z) * ${glsl(look.rock)} * (.82 + .3 * sin(vAt.y * .55 + fine * 5.) * w.x + .3 * sin(vAt.y * .55 + fine * 5.) * w.z);
          vec2 nx = texture2D(rNormal, q.zy).xy * 2. - 1., nz = texture2D(rNormal, q.xy).xy * 2. - 1.;
          cr *= .7 + .6 * cloudy2(vAt.xy / 90. + vAt.z / 130.); color = mix(color, cr, slope); bent = normalize(mix(bent, normalize(up + vec3(0., nx.y, nx.x) * w.x + vec3(nz.x, nz.y, 0.) * w.z), slope)); landRough = mix(landRough, .86, slope);
        }
        color *= .76 + broad * .5; float wet = smoothstep(1., .1, vAt.y); color *= 1. - wet * .4; landRough = mix(landRough, .25, wet * step(0., vAt.y));
        if (vAt.y < 0.) { float c = caustics(mod(p * .42, 6.28318) - 250., uTime * .55 + 23.); color *= exp(vAt.y * vec3(.34, .07, .045)) * (1. + c * 3.4 * smoothstep(0., -.6, vAt.y) * exp(vAt.y * .2)); }
        diffuseColor.rgb *= color; landNormal = bent;`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = landRough;')
      .replace('#include <normal_fragment_maps>', 'normal = normalize((viewMatrix * vec4(landNormal, 0.)).xyz);');
  };
  return m;
}
function landMesh(stage: Stage, map: MapId, look: Look): THREE.Mesh {
  const n = Math.round(stage.quality.land * 1.3);
  const side = WORLD_R * 1.25;
  const place = new Float32Array((n + 1) ** 2 * 3);
  const index: number[] = [];
  for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) {
    const [x, z] = [(i / n * 2 - 1) * side, (j / n * 2 - 1) * side];
    const k = j * (n + 1) + i;
    place.set([x, groundAt(map, x, z), z], k * 3);
    if (i < n && j < n) index.push(k, k + n + 1, k + 1, k + 1, k + n + 1, k + n + 2);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(place, 3)); g.setIndex(index); g.computeVertexNormals();
  const mesh = new THREE.Mesh(g, landMaterial(stage, look));
  mesh.receiveShadow = true;
  return mesh;
}

/** Seen from the air they are small: a few faces are enough. */
function tree(kind: Look['trees']): THREE.BufferGeometry {
  if (kind === 'cactus') return join([dye(tube([{ at: [0, -0.4, 0], r: 0.45 }, { at: [0, 4, 0], r: 0.45 }, { at: [0, 4.5, 0], r: 0.05 }], 7), '#4f7d4a'), ...[1, -1].map((s) => dye(tube([{ at: [s * 0.3, 1.8, 0], r: 0.25 }, { at: [s * 1.2, 2, 0], r: 0.28 }, { at: [s * 1.25, 3.3, 0], r: 0.24 }], 6), '#5a8a50'))]);
  if (kind === 'pine') return join([dye(new THREE.CylinderGeometry(0.2, 0.35, 2, 5).translate(0, 0.8, 0), '#4c3524'), ...[0, 1, 2].map((i) => dye(new THREE.ConeGeometry(2.3 - i * 0.6, 3, 7).translate(0, 2.6 + i * 1.7, 0), (_, y) => (y > 2.6 + i * 1.7 ? '#dfe9f2' : '#1f5a3c'), (_, y) => y * 0.02))]);
  const parts = [dye(tube([{ at: [0, -0.5, 0], r: 0.4 }, { at: [0.4, 3, 0], r: 0.26 }, { at: [1.2, 6.4, 0], r: 0.2 }], 6), '#8a6d4a', (_, y) => y * 0.01)];
  for (let f = 0; f < 8; f++) {
    const p: number[] = [];
    for (const s of [-1, 1]) p.push(0, 0, 0, 1.7, 0.5, s * 0.55, 3.4, -1.1, 0);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.computeVertexNormals();
    parts.push(dye(at(g, 1.2, 6.4, 0, 0, f * 0.785, 0), f % 2 ? '#4f8f2c' : '#6fa93a', 0.12));
  }
  return join(parts);
}
function scatter(map: MapId, count: number, seed: number, shape: THREE.BufferGeometry, material: THREE.Material, size: [number, number], fits: (y: number, slope: number) => boolean): THREE.InstancedMesh {
  const rand = randomOf(seed);
  const [m, q, up] = [new THREE.Matrix4(), new THREE.Quaternion(), new THREE.Vector3(0, 1, 0)];
  const all = new THREE.InstancedMesh(shape, material, count);
  let n = 0;
  for (let tries = 0; tries < count * 14 && n < count; tries++) {
    const [r, a] = [Math.sqrt(rand()) * WORLD_R, rand() * Math.PI * 2];
    const [x, z] = [Math.cos(a) * r, Math.sin(a) * r];
    const y = groundAt(map, x, z);
    const slope = Math.hypot(groundAt(map, x + 2, z) - y, groundAt(map, x, z + 2) - y) / 2;
    const k = size[0] + rand() * (size[1] - size[0]);
    if (!fits(y, slope)) continue;
    all.setMatrixAt(n++, m.compose(new THREE.Vector3(x, y - 0.2, z), q.setFromAxisAngle(up, rand() * 6.28), new THREE.Vector3(k, k, k)));
  }
  all.count = n; all.castShadow = true; all.computeBoundingSphere();
  return all;
}

/** Everything that stands still: land, sea, trees, rocks and what the air carries. */
export function skyWorld(stage: Stage, map: MapId): THREE.Group {
  const look = LOOKS[map];
  const { quality, time, sky } = stage;
  const g = new THREE.Group();
  const bottom = (x: number, z: number) => (Math.hypot(x, z) > WORLD_R * 1.2 ? -20 : groundAt(map, x, z));
  g.add(landMesh(stage, map, look), openSea(stage, { reach: 3000, power: look.weather.power, tall: look.tall, bottom }));
  const leaf = plantMaterial(time);
  g.add(scatter(map, Math.round((map === 'canon' ? 260 : 900) * quality.detail), 3, tree(look.trees), leaf, [0.8, 1.7], (y, slope) => y > 2 && y < 60 && slope < 0.55),
    scatter(map, Math.round(260 * quality.detail), 7, dye(stone([1.4, 1.1, 1.2], 1, 5, 0.7), map === 'canon' ? '#b06a40' : map === 'glaciar' ? '#cfdce8' : '#8a857a'), leaf, [0.8, 4], (y, slope) => y > -2.5 && slope > 0.12 && slope < 0.6));
  const day = sky.light.clone().multiplyScalar(0.8);
  g.add(map === 'glaciar' ? drift({ count: Math.round(1600 * quality.detail), color: new THREE.Color(1.1, 1.2, 1.35), size: 0.1, wind: [1.4, -1.7, 0.6], box: [60, 40, 60], alpha: 0.85 }, time) : drift({ count: Math.round(420 * quality.detail), color: day, size: 0.06, wind: [2, 0.1, 1], box: [60, 40, 60], alpha: 0.5 }, time));
  return g;
}
