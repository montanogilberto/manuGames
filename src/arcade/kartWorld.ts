import * as THREE from 'three';
import { flatOf, landOf, noise, randomOf, scatter, SEA, smooth, type Land, type Place } from '../../shared/arcade/land.ts';
import { SHOULDER, spot, trackOf, turnTo, type Biome, type Track } from '../../shared/arcade/kart.ts';
import { READY, type Surface } from './gfx/bake.ts';
import type { Rgb } from './gfx/atmosphere.ts';
import { drift } from './gfx/particles.ts';
import type { Volume } from './gfx/post.ts';
import { at, dye, join, picture, plain, plantMaterial, stone, tube, type Ring } from './gfx/shapes.ts';
import { CAUSTICS, lapped, seaMaterial } from './gfx/water.ts';
import type { Setting, Stage } from './scene.ts';

/** Banks of mist, sand or snow that drift beside the road. `low` is how high they reach. */
const bank = (color: Rgb, dense: number, low: number, wind: string): Volume['code'] => /* glsl */`
  vec4 medium(vec3 p, vec3 dir) {
    float high = 1. - smoothstep(0., ${low.toFixed(1)}, abs(p.y - ${(low * 0.25).toFixed(2)})); if (high <= 0.) return vec4(0.);
    float d = smoothstep(.5, .78, fbm3(p * vec3(.045, .11, .045) - ${wind} * uTime)) * high * ${dense.toFixed(4)};
    float mu = max(0., dot(dir, uSun)); return vec4(vec3(${color.map((c) => c.toFixed(3)).join(', ')}) * (.55 + 1.7 * mu * mu * mu * mu) * d, d);
  }`;

interface Look extends Omit<Setting, 'volume' | 'near' | 'far' | 'surfaces'> { mist: Volume; ground: Surface; tint: Rgb; second: Surface; secondTint: Rgb; rock: Rgb; /** From where on the ground is steep enough to be rock. */ steep: number; dust: string; road: Rgb }
export const LOOKS: Record<Biome, Look> = {
  // Afternoon by the sea.
  costa: {
    weather: { height: 27, turn: -62, haze: 0.9, power: 0.2, clouds: 0.42, fog: 0.0017, thin: 0.02, ground: 0x59704a },
    grade: { exposure: 1.5, saturation: 1.14, contrast: 1, dark: [0.96, 1, 1.05], light: [1.03, 1, 0.96], bloom: 0.1, glow: 2.2, rays: 0.5, heat: 0 },
    ambient: 1.7, mist: { code: bank([0.8, 0.88, 0.95], 0.007, 5, 'vec3(.05, 0., .02)'), far: 170 },
    ground: 'grass', tint: [1.05, 1.05, 0.9], second: 'sand', secondTint: [1.12, 1.1, 1.08], rock: [1, 0.95, 0.88], steep: 0.8, dust: '#a99a63', road: [1, 1, 1],
  },
  // Close to sunset, with sand in the air.
  desierto: {
    weather: { height: 17, turn: 128, haze: 2.1, power: 0.24, clouds: 0.3, fog: 0.0027, thin: 0.017, ground: 0xa87846, dust: [1.12, 0.96, 0.78] },
    grade: { exposure: 1.4, saturation: 1.1, contrast: 1.02, dark: [0.98, 0.98, 1.06], light: [1.05, 1, 0.92], bloom: 0.1, glow: 2.3, rays: 0.55, heat: 1 },
    ambient: 1.6, mist: { code: bank([1, 0.72, 0.42], 0.026, 6, 'vec3(.16, 0., .09)'), far: 160 },
    ground: 'sand', tint: [1, 0.92, 0.8], second: 'sand', secondTint: [0.86, 0.68, 0.5], rock: [1.35, 0.72, 0.45], steep: 0.8, dust: '#d9a869', road: [1.25, 1.1, 0.95],
  },
  // A cold morning.
  nieve: {
    weather: { height: 15, turn: 38, haze: 0.55, power: 0.21, clouds: 0.46, fog: 0.0026, thin: 0.012, ground: 0xc4d2e2 },
    grade: { exposure: 1.25, saturation: 1.12, contrast: 1.03, dark: [0.92, 0.99, 1.1], light: [1.03, 1, 0.97], bloom: 0.09, glow: 2.4, rays: 0.5, heat: 0 },
    ambient: 1.45, mist: { code: bank([0.85, 0.92, 1], 0.022, 7, 'vec3(.1, 0., .05)'), far: 160 },
    ground: 'snow', tint: [1, 1, 1], second: 'snow', secondTint: [0.86, 0.92, 1], rock: [0.42, 0.5, 0.64], steep: 0.83, dust: '#eef5ff', road: [0.95, 1.02, 1.12],
  },
};
export const settingOf = (id: string): Setting => { const l = LOOKS[trackOf(id).land]; return { weather: l.weather, grade: l.grade, ambient: l.ambient, volume: () => l.mist, surfaces: ['asphalt', 'rock', 'concrete', l.ground, l.second, 'water'], near: 0.4, far: 1400 }; };

/** Water away from the sea: the oasis of Desierto and the lake of Nieve, which is thawing. Round pools that may touch, outside the walls and seen from the road. */
interface Ponds { level: number; deep: number; pools: readonly (readonly [x: number, z: number, r: number])[] }
const PONDS: Record<string, Ponds | undefined> = {
  desierto: { level: -0.6, deep: 1.9, pools: [[-114, -4, 13], [-28, 46, 8.5], [-180, 89, 9]] },
  nieve: { level: -0.6, deep: 2.6, pools: [[107, 61, 13], [90, 66, 13], [-27, 34, 8.5]] },
};
/** 0 in the middle of a pool, 1 at its shore. */
const shoreOf = ({ pools }: Ponds, x: number, z: number) => Math.min(...pools.map(([px, pz, r]) => Math.hypot(x - px, z - pz) / r)) + noise(x / 7, z / 7, 41) * 0.2;
/** The same land with room for the water. Next to the walls nothing changes. */
function dug(track: Track, land: Land, ponds: Ponds): Land {
  const flat = flatOf(track);
  return { ...land, height(x, z) {
    const y = land.height(x, z);
    const d = shoreOf(ponds, x, z);
    if (d > 1.8) return y;
    const bed = ponds.level + (d < 1 ? -ponds.deep * (1 - d * d) : (d - 1) * 3.2);
    return y + (bed - y) * (1 - smooth(1.05, 1.8, d)) * smooth(0, 3, land.road(x, z) - flat);
  } };
}
/** The sea breaks where it is shallow. A pool does not: its water says that it is this much deeper, and the land hides what is under it. */
const CALM_SHORE = 1.25;
/** All the pools of a track in one draw. */
function pondWater(stage: Stage, land: Land, ponds: Ponds, power: number): THREE.Mesh {
  const step = stage.quality.tier === 'low' ? 2 : 1;
  const [p, deep, index]: [number[], number[], number[]] = [[], [], []];
  // Pools that touch share the same squares, so that no water is drawn twice.
  const known = new Map<string, number>();
  const point = (x: number, z: number) => { const key = `${x},${z}`; let k = known.get(key); if (k === undefined) { k = deep.length; known.set(key, k); p.push(x, ponds.level, z); deep.push(ponds.level - land.height(x, z) + CALM_SHORE); } return k; };
  const done = new Set<string>();
  for (const [px, pz, r] of ponds.pools) for (let x = Math.floor((px - r * 1.4) / step) * step; x < px + r * 1.4; x += step) for (let z = Math.floor((pz - r * 1.4) / step) * step; z < pz + r * 1.4; z += step) {
    const key = `${x},${z}`;
    if (done.has(key) || shoreOf(ponds, x + step / 2, z + step / 2) > 1.25) continue;
    done.add(key);
    const [a, b, c, d] = [point(x, z), point(x + step, z), point(x, z + step), point(x + step, z + step)];
    index.push(a, c, b, b, c, d);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('deep', new THREE.Float32BufferAttribute(deep, 1)); g.setIndex(index);
  const mesh = new THREE.Mesh(g, seaMaterial(stage, power, 0.3));
  mesh.renderOrder = 1;
  return mesh;
}
/** Places by the water; `from` and `to` as in `shoreOf`. `gap` keeps them apart. */
function beside(track: Track, land: Land, ponds: Ponds, count: number, seed: number, from: number, to: number, gap = 0): Place[] {
  const rand = randomOf(seed);
  const places: Place[] = [];
  const wall = track.half + SHOULDER + 1.5;
  for (let tries = 0; tries < count * 30 && places.length < count; tries++) {
    const [px, pz, r] = ponds.pools[tries % ponds.pools.length]!;
    const [a, far, size, turn] = [rand() * 6.283, Math.sqrt(rand()) * r * (to + 0.2), rand(), rand() * 6.283];
    const [x, z] = [px + Math.cos(a) * far, pz + Math.sin(a) * far];
    const d = shoreOf(ponds, x, z);
    if (d < from || d > to || land.road(x, z) < wall || places.some((p) => Math.hypot(p.x - x, p.z - z) < gap * (0.6 + (p.size + size) * 0.4))) continue;
    places.push({ x, y: land.height(x, z), z, size, turn });
  }
  return places;
}

const glsl = (c: Rgb) => `vec3(${c.map((v) => v.toFixed(3)).join(', ')})`;
/** The ground: two surfaces and rock, mixed by height, slope and noise. Rock is painted from three sides, so that cliffs do not stretch it. */
function landMaterial(stage: Stage, look: Look, { id: name, land: id }: Track): THREE.MeshStandardMaterial {
  const { bake, time } = stage;
  const [a, b, r] = [bake.surface(look.ground), bake.surface(look.second), bake.surface('rock')];
  const m = new THREE.MeshStandardMaterial({ roughness: 1 });
  const ponds = PONDS[name];
  const level = ponds?.level ?? SEA;
  // How far over the water the ground is still wet.
  const [wet, swing] = ponds ? [0.42, 0.04] : [0.75, 0.18];
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, { ...bake.noise, uTime: time, aMap: { value: a.map }, aNormal: { value: a.normal }, aOrm: { value: a.orm }, bMap: { value: b.map }, bNormal: { value: b.normal }, rMap: { value: r.map }, rNormal: { value: r.normal } });
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vAt; varying vec3 vUp;').replace('#include <project_vertex>', '#include <project_vertex>\nvAt = (modelMatrix * vec4(transformed, 1.)).xyz; vUp = normal;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', /* glsl */`#include <common>
      precision highp int; varying vec3 vAt; varying vec3 vUp; uniform float uTime; uniform sampler2D aMap, aNormal, aOrm, bMap, bNormal, rMap, rNormal; ${READY} ${CAUSTICS}
      vec3 landNormal; float landRough, landAo;`)
      .replace('#include <map_fragment>', /* glsl */`
        vec3 up = normalize(vUp); vec2 p = vAt.xz; float broad = cloudy(p / 512. + .5); float far = smoothstep(25., 130., length(vViewPosition));
        // The same image at two sizes hides that it repeats.
        vec2 pa = p * .22; vec2 pb = mat2(.8, .6, -.6, .8) * p * .037;
        vec3 ca = mix(texture2D(aMap, pa).rgb, texture2D(aMap, pb).rgb, .3 + .5 * far) * ${glsl(look.tint)}; vec4 na = texture2D(aNormal, pa); vec3 orm = texture2D(aOrm, pa).rgb;
        vec3 cb = mix(texture2D(bMap, pa * .8).rgb, texture2D(bMap, pb).rgb, .3 + .5 * far) * ${glsl(look.secondTint)}; vec4 nb = texture2D(bNormal, pa * .8);
        float kb = ${id === 'costa' ? `max(smoothstep(1.5, .3, vAt.y + (na.a - .5) * .8) * smoothstep(-9., -17., vAt.x + (broad - .5) * 16.), .55 * smoothstep(.6, .72, broad + na.a * .1))` : 'smoothstep(.44, .66, broad + (nb.a - .5) * .25)'};
        vec3 color = mix(ca, cb, kb); vec2 bend = mix(na.xy, nb.xy, kb) * 2. - 1.; landRough = orm.g; landAo = orm.r;
        float slope = smoothstep(${look.steep.toFixed(2)}, ${(look.steep - 0.16).toFixed(2)}, up.y + (na.a - .5) * .16);
        vec3 bent = normalize(vec3(up.x + bend.x * (1. - far * .7), up.y, up.z + bend.y * (1. - far * .7)));
        if (slope > .01) {
          vec3 w = pow(abs(up), vec3(4.)); w /= w.x + w.y + w.z; vec3 q = vAt * .06;
          vec3 cr = (texture2D(rMap, q.zy).rgb * w.x + texture2D(rMap, q.xz).rgb * w.y + texture2D(rMap, q.xy).rgb * w.z) * ${glsl(look.rock)};
          vec2 nx = texture2D(rNormal, q.zy).xy * 2. - 1., ny = texture2D(rNormal, q.xz).xy * 2. - 1., nz = texture2D(rNormal, q.xy).xy * 2. - 1.;
          vec3 nr = normalize(up + vec3(0., nx.y, nx.x) * w.x + vec3(ny.x, 0., ny.y) * w.y + vec3(nz.x, nz.y, 0.) * w.z);
          color = mix(color, cr, slope); bent = normalize(mix(bent, nr, slope)); landRough = mix(landRough, .85, slope);
        }
        color *= .78 + broad * .46;
        ${ponds ? /* glsl */`
        // Around the water: green in the desert, bare wet stones where the snow melts.
        float shore = ${ponds.pools.map(([x, z, r2]) => `length(p - vec2(${x.toFixed(1)}, ${z.toFixed(1)})) / ${r2.toFixed(1)}`).reduce((a2, b2) => `min(${a2}, ${b2})`)} + (na.a - .5) * .25 + (cloudy2(p / 40.) - .5) * .6;
        ${id === 'desierto' ? 'color = mix(color, vec3(.13, .20, .045) * (.55 + na.a), smoothstep(1.75, 1.15, shore) * .85);' : 'color = mix(color, texture2D(rMap, p * .31).rgb * vec3(.62, .7, .8), smoothstep(1.32, 1.02, shore) * .8);'}` : ''}
        // Wet sand is darker and shines; under the water, the light dances and the red is lost.
        float wet = smoothstep(${(level + wet).toFixed(2)}, ${(level + 0.08).toFixed(2)}, vAt.y + ${swing.toFixed(2)} * sin(uTime * .7 + vAt.z * .05)); color *= 1. - wet * .42; landRough = mix(landRough, .22, wet * step(${level.toFixed(2)}, vAt.y));
        float under = ${level.toFixed(2)} - vAt.y;
        if (under > 0.) { float c = caustics(mod(vAt.xz * .75, 6.28318) - 250., uTime * .55 + 23.); color *= exp(-under * vec3(.34, .07, .045)) * (1. + c * 3.2 * smoothstep(0., .5, under) * exp(-under * .28)); }
        diffuseColor.rgb *= color; landNormal = bent;`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = landRough;')
      .replace('#include <normal_fragment_maps>', 'normal = normalize((viewMatrix * vec4(landNormal, 0.)).xyz);')
      .replace('#include <aomap_fragment>', 'reflectedLight.indirectDiffuse *= landAo; reflectedLight.indirectSpecular *= landAo * .6;');
  };
  return m;
}
/** One grid, with small squares near the track and larger ones toward the horizon. */
function landMesh(stage: Stage, land: Land, look: Look, track: Track): THREE.Mesh {
  const n = stage.quality.land;
  const [cx, cz] = land.center;
  const reach = (i: number) => { const t = (i / n) * 2 - 1; return Math.sign(t) * (Math.abs(t) * 210 + Math.abs(t) ** 5 * 640); };
  const [at2, index]: [Float32Array, number[]] = [new Float32Array((n + 1) ** 2 * 3), []];
  for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) {
    const [x, z] = [cx + reach(i), cz + reach(j)];
    const k = j * (n + 1) + i;
    // A little under the road, which covers it.
    at2.set([x, land.height(x, z) - 0.05, z], k * 3);
    if (i < n && j < n) index.push(k, k + n + 1, k + 1, k + 1, k + n + 1, k + n + 2);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(at2, 3));
  g.setIndex(index); g.computeVertexNormals();
  const mesh = new THREE.Mesh(g, landMaterial(stage, look, track));
  mesh.receiveShadow = true;
  return mesh;
}

/** The sea: Gerstner waves, which gather at the crests as real ones do, over a bottom that is seen through less and less. */
function sea(stage: Stage, land: Land, look: Look): THREE.Mesh {
  const [w, h] = [stage.quality.tier === 'low' ? 60 : 110, stage.quality.tier === 'low' ? 90 : 170];
  const [p, deep, index]: [number[], number[], number[]] = [[], [], []];
  for (let j = 0; j <= h; j++) for (let i = 0; i <= w; i++) {
    const t = i / w; const s = (j / h) * 2 - 1;
    const x = -14 - t * 95 - t ** 4 * 900; const z = land.center[1] + Math.sign(s) * (Math.abs(s) * 210 + Math.abs(s) ** 4 * 800);
    p.push(x, SEA, z); deep.push(SEA - land.height(x, z));
    if (i < w && j < h) { const k = j * (w + 1) + i; index.push(k, k + 1, k + w + 1, k + 1, k + w + 2, k + w + 1); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('deep', new THREE.Float32BufferAttribute(deep, 1)); g.setIndex(index);
  const m = seaMaterial(stage, look.weather.power);
  const mesh = new THREE.Mesh(g, m);
  mesh.renderOrder = 1; mesh.frustumCulled = false;
  return mesh;
}

/** A shape carried along the whole road: `profile` goes from the inside out, as meters from the center and height. */
function sweep(track: Track, profile: [number, number][], side: 1 | -1, step = 1): THREE.BufferGeometry {
  const [p, uv, index]: [number[], number[], number[]] = [[], [], []];
  const m = profile.length;
  const along = [0];
  for (let i = 1; i < m; i++) along.push(along[i - 1]! + Math.hypot(profile[i]![0] - profile[i - 1]![0], profile[i]![1] - profile[i - 1]![1]));
  const rows = Math.ceil(track.n / step);
  for (let i = 0; i <= rows; i++) {
    const k = i === rows ? track.n : i * step;
    for (const [j, [lat, y]] of profile.entries()) { const s = spot(track, k, lat * side); p.push(s.x, y, s.z); uv.push(along[j]!, k * 2); }
    if (i < rows) for (let j = 0; j < m - 1; j++) { const a = i * m + j; const b = a + m; if (side > 0) index.push(a, a + 1, b, a + 1, b + 1, b); else index.push(a, b, a + 1, a + 1, b, b + 1); }
  }
  const flat = new THREE.BufferGeometry();
  flat.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); flat.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); flat.setIndex(index);
  // Each face on its own, so that the edges stay sharp.
  const g = flat.toNonIndexed(); g.computeVertexNormals(); flat.dispose();
  return g;
}

/** The road, with its lines, the rubber left by the karts and whatever the wind brings over its edges. */
function road(stage: Stage, track: Track, look: Look): THREE.Mesh {
  const { half, n } = track;
  const [p, uv, index]: [number[], number[], number[]] = [[], [], []];
  for (let i = 0; i <= n; i++) {
    for (const s of [-1, 1]) { const q = spot(track, i, s * half); p.push(q.x, 0, q.z); uv.push(s * half, i * 2); }
    if (i < n) { const k = i * 2; index.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(p.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3)); g.setIndex(index);
  const [a, b] = [stage.bake.surface('asphalt'), stage.bake.surface(look.ground)];
  const m = new THREE.MeshStandardMaterial({ side: THREE.DoubleSide });
  const lap = n * 2;
  // The dashes have to match where the lap closes.
  const dash = lap / Math.round(lap / 8);
  const snow = track.land === 'nieve';
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, { ...stage.bake.noise, aMap: { value: a.map }, aNormal: { value: a.normal }, aOrm: { value: a.orm }, bMap: { value: b.map } });
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vAt; varying vec2 vRoad;').replace('#include <project_vertex>', '#include <project_vertex>\nvAt = transformed; vRoad = uv;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nprecision highp int; varying vec3 vAt; varying vec2 vRoad; uniform sampler2D aMap, aNormal, aOrm, bMap; ${READY} vec3 landNormal; float landRough;`)
      .replace('#include <map_fragment>', /* glsl */`
        vec2 p = vAt.xz; float lat = vRoad.x, run = vRoad.y; float px = fwidth(lat) + .01; float worn = cloudy(p / 32.); float broad = cloudy2(p / 128. + .3);
        vec4 na = texture2D(aNormal, p * .24); vec3 color = mix(texture2D(aMap, p * .24).rgb, texture2D(aMap, p.yx * .071).rgb, .4) * ${glsl(look.road)} * (.8 + broad * .55); landRough = texture2D(aOrm, p * .24).g;
        // Rubber where most karts pass.
        float groove = exp(-pow((abs(lat - sin(run * .021) * ${(half * 0.28).toFixed(1)}) - 1.1) / .8, 2.)); color *= 1. - groove * .3 * smoothstep(.25, .6, worn); landRough -= groove * .12;
        float paint = smoothstep(px, -px, abs(abs(lat) - ${(half - 0.42).toFixed(2)}) - .11); float cycle = fract(run / ${dash.toFixed(5)});
        paint = max(paint, smoothstep(px, -px, abs(lat) - .11) * step(cycle, .45)); paint *= smoothstep(.28, .5, worn + na.a * .3);
        color = mix(color, ${snow ? 'vec3(.92, .62, .08)' : 'vec3(.78, .77, .72)'}, paint * .92); landRough = mix(landRough, .55, paint);
        float cover = smoothstep(${(half * 0.5).toFixed(1)}, ${(half + 0.8).toFixed(1)}, abs(lat) + (cloudy2(p / 32.) - .5) * ${snow ? '9.' : track.land === 'desierto' ? '8.' : '3.'}) * ${track.land === 'costa' ? '.3' : '.85'};
        color = mix(color, texture2D(bMap, p * .22).rgb * ${glsl(look.tint)}, cover); landRough = mix(landRough, .9, cover);
        ${snow ? '// Ice.\n float ice = smoothstep(.56, .66, broad + (worn - .5) * .3) * (1. - cover); color = mix(color, vec3(.20, .27, .34), ice * .6); landRough = mix(landRough, .1, ice);' : ''}
        diffuseColor.rgb *= color; vec2 bend = (na.xy * 2. - 1.) * (1. - cover * .6) * smoothstep(60., 8., length(vViewPosition)); landNormal = normalize(vec3(bend.x, 1., bend.y));`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = clamp(landRough, .06, 1.);')
      .replace('#include <normal_fragment_maps>', 'normal = normalize((viewMatrix * vec4(landNormal, 0.)).xyz);');
  };
  const mesh = new THREE.Mesh(g, m);
  mesh.receiveShadow = true;
  return mesh;
}

const mapped = (stage: Stage, name: Surface, color: THREE.ColorRepresentation, scale: number, more: THREE.MeshStandardMaterialParameters = {}): THREE.MeshStandardMaterial => {
  const { map, normal, orm } = stage.bake.surface(name);
  // A texture made on the card cannot be copied, so each surface has one scale per game.
  for (const t of [map, normal, orm]) t.repeat.set(scale, scale);
  return new THREE.MeshStandardMaterial({ color, map, normalMap: normal, roughnessMap: orm, aoMap: orm, ...more });
};

/** Red and white, rounded, at both sides of the road; and the barrier exactly where the karts stop. */
function edges(stage: Stage, track: Track): THREE.Object3D[] {
  const { half, land: id } = track;
  const out: THREE.Object3D[] = [];
  const wall = half + SHOULDER + 0.05;
  const curb = new THREE.MeshStandardMaterial({ roughness: 0.6, side: THREE.DoubleSide });
  curb.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vRoad;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvRoad = uv;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vRoad;').replace('#include <map_fragment>', `float w = fwidth(vRoad.y) * .5 + .001; float k = abs(fract(vRoad.y / 4.) - .5) * 4.; diffuseColor.rgb = mix(${id === 'nieve' ? 'vec3(.03, .16, .52)' : 'vec3(.62, .045, .03)'}, vec3(.8), smoothstep(1. - w, 1. + w, k)) ;`);
  };
  // Blocks with a joint every few meters, and a colored band.
  const block = mapped(stage, 'concrete', id === 'desierto' ? 0xd9b48c : 0xffffff, 0.4, { side: THREE.DoubleSide });
  const band = { costa: 'vec3(.02, .24, .42)', desierto: 'vec3(.55, .13, .05)', nieve: 'vec3(.03, .17, .55)' }[id];
  block.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vRoad; varying float vHigh;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvRoad = uv; vHigh = position.y;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vRoad; varying float vHigh;').replace('#include <color_fragment>', `
      float joint = abs(fract(vRoad.y / 4.) - .5) * 4.; diffuseColor.rgb *= 2.1; diffuseColor.rgb = mix(diffuseColor.rgb, ${band} * (.5 + diffuseColor.rgb), smoothstep(.5, .53, vHigh) * smoothstep(.83, .8, vHigh));
      diffuseColor.rgb *= smoothstep(1.985, 1.955, joint) * .75 + .25; diffuseColor.rgb *= mix(.55, 1., smoothstep(0., .35, vHigh));${id === 'nieve' ? ' diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.85, .9, .96), smoothstep(.92, .97, vHigh));' : ''}`);
  };
  for (const s of [-1, 1] as const) {
    const c = new THREE.Mesh(sweep(track, [[half - 0.02, 0.005], [half + 0.12, 0.06], [half + 0.68, 0.06], [half + 0.85, 0.005]], s), curb);
    c.receiveShadow = true;
    const w = new THREE.Mesh(sweep(track, [[wall, -0.05], [wall + 0.12, 0.3], [wall + 0.2, 0.98], [wall + 0.45, 1.02], [wall + 0.55, 0.3], [wall + 0.67, -0.3]], s), block);
    w.castShadow = w.receiveShadow = true;
    out.push(c, w);
  }
  return out;
}

const mixed = (a: string, b: string) => { const [x, y, c] = [new THREE.Color(a), new THREE.Color(b), new THREE.Color()]; return (k: number) => c.copy(x).lerp(y, Math.max(0, Math.min(1, k))); };

function palm(near: boolean): THREE.BufferGeometry {
  const rings: Ring[] = [];
  const steps = near ? 14 : 4;
  for (let i = 0; i <= steps; i++) { const t = i / steps; rings.push({ at: [Math.sin(t * 1.3) * 1.5, t * 7.4, 0], r: 0.33 - t * 0.17 + (near && i % 2 ? 0.035 : 0) + (i ? 0 : 0.14) }); }
  const bark = mixed('#6d5338', '#a58863');
  const parts = [dye(tube(rings, near ? 8 : 5), (_, y) => bark((Math.sin(y * 6) + 1) / 2), (_, y) => (y / 7.4) ** 2 * 0.25)];
  const top = rings.at(-1)!.at;
  const green = mixed('#33601f', '#93ad3e');
  const fronds = near ? 13 : 8;
  for (let f = 0; f < fronds; f++) {
    // Each leaf arches up and falls; its leaflets hang at both sides.
    const [turn, lift, long] = [(f / fronds) * Math.PI * 2 * 1.62, 0.55 - (f % 4) * 0.3, 3.4 + (f % 3) * 0.35];
    const p: number[] = [];
    const bend = (t: number): [number, number] => [t * long * (1 - 0.12 * t), lift * t * 2.6 - t * t * (2 + lift)];
    const cuts = near ? 11 : 4;
    for (let i = 0; i < cuts; i++) {
      const [t0, t1] = [i / cuts, (i + 0.86) / cuts];
      const [[x0, y0], [x1, y1]] = [bend(t0), bend(t1)];
      const wide = 0.95 * Math.sin(Math.PI * Math.min(1, 0.12 + t1 * 0.86)) + 0.06;
      for (const s of [-1, 1]) { const tip = [x1 + wide * 0.55, y1 - wide * 0.45, s * wide]; const [a, b] = [[x0, y0, 0], [x1, y1, 0]]; p.push(...(s > 0 ? [a, tip, b] : [a, b, tip]).flat()); }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.computeVertexNormals();
    parts.push(dye(at(g, top[0], top[1], top[2], 0, turn, 0), (x, _, z) => green(Math.hypot(x - top[0], z) / 4 + (f % 3) * 0.12), (x, _, z) => 0.25 + Math.hypot(x - top[0], z) * 0.12));
  }
  if (near) for (let i = 0; i < 4; i++) parts.push(dye(at(new THREE.IcosahedronGeometry(0.17, 1), top[0] + Math.cos(i * 1.7) * 0.26, top[1] - 0.22, Math.sin(i * 1.7) * 0.26), '#6b4a22', 0.25));
  return join(parts);
}
function pine(near: boolean): THREE.BufferGeometry {
  const parts = [dye(tube([{ at: [0, -0.3, 0], r: 0.36 }, { at: [0, 2, 0], r: 0.24 }, { at: [0, 8, 0], r: 0.05 }], near ? 7 : 4), '#4c3524')];
  const layers = near ? 8 : 4;
  const needle = mixed('#14402c', '#357a4e');
  const snow = new THREE.Color('#eef4fb');
  for (let l = 0; l < layers; l++) {
    const t = l / layers;
    const [y, r, tall] = [1.3 + t * 6.4, (1 - t) ** 0.85 * 2.6 + 0.28, (near ? 1.75 : 2.7) * (1 - t * 0.45)];
    const points = near ? 18 : 8;
    const p: number[] = [];
    // A star of branches, bent down by the snow on them.
    const rim = (i: number): number[] => { const a = (i / points) * Math.PI * 2 + l; const k = i % 2 ? 0.62 : 1 - ((i * 7 + l * 3) % 5) * 0.05; return [Math.cos(a) * r * k, y - (i % 2 ? 0.05 : 0.42), Math.sin(a) * r * k]; };
    for (let i = 0; i < points; i++) p.push(0, y + tall, 0, ...rim((i + 1) % points), ...rim(i), ...rim(i), ...rim((i + 1) % points), 0, y + 0.1, 0);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.computeVertexNormals();
    parts.push(dye(g, (x, h, z) => { const k = Math.hypot(x, z) / r; return h > y + 0.11 || k > 0.7 ? needle(0.25 + k * 0.5).clone().lerp(snow, h > y + 0.11 ? 0.5 + 0.4 * Math.sin(x * 5 + z * 7 + l) : k > 0.9 ? 0.6 : 0) : needle(0); }, (_, h) => (h / 8) ** 2 * 0.22));
  }
  return join(parts);
}
function cactus(near: boolean): THREE.BufferGeometry {
  const sides = near ? 16 : 6;
  const skin = mixed('#2c5434', '#7d9a55');
  const color = (x: number, y: number, z: number) => skin((Math.sin(Math.atan2(z, x) * 8) + 1) * 0.3 + y * 0.05);
  const cap = (at3: Ring['at'], r: number): Ring[] => [{ at: at3, r }, { at: [at3[0], at3[1] + r * 0.7, at3[2]], r: r * 0.75 }, { at: [at3[0], at3[1] + r, at3[2]], r: 0.02 }];
  const parts = [dye(tube([{ at: [0, -0.3, 0], r: 0.42 }, { at: [0, 1.5, 0], r: 0.52 }, { at: [0, 3.6, 0], r: 0.46 }, ...cap([0, 4.6, 0], 0.42)], sides, near ? 0.07 : 0), color)];
  for (const [s, y, up] of [[1, 1.7, 1.5], [-1, 2.4, 1.1]] as const) parts.push(dye(tube([{ at: [s * 0.35, y, 0], r: 0.26 }, { at: [s * 0.95, y + 0.05, 0], r: 0.29 }, { at: [s * 1.22, y + 0.35, 0], r: 0.3 }, { at: [s * 1.26, y + up, 0], r: 0.29 }, ...cap([s * 1.26, y + up + 0.3, 0], 0.26)], near ? 12 : 5, near ? 0.06 : 0), color));
  return join(parts);
}
/** Grass, bushes and agaves: leaves that open from one point. */
function leaves(count: number, tall: number, wide: number, open: number, low: string, high: string, sway: number): THREE.BufferGeometry {
  const shade = mixed(low, high);
  const p: number[] = [];
  const rand = randomOf(count * 31 + tall * 100);
  for (let i = 0; i < count; i++) {
    const [a, h, o] = [(i / count) * Math.PI * 2 + rand(), tall * (0.6 + rand() * 0.5), open * (0.4 + rand() * 0.8)];
    const [c, s] = [Math.cos(a), Math.sin(a)];
    const b = [c * 0.06, 0, s * 0.06];
    const mid = [c * o * 0.4, h * 0.6, s * o * 0.4];
    const [l, r] = [[mid[0]! - s * wide, mid[1]!, mid[2]! + c * wide], [mid[0]! + s * wide, mid[1]!, mid[2]! - c * wide]];
    const tip = [c * o, h, s * o];
    p.push(...b, ...r, ...l, ...l, ...r, ...tip);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.computeVertexNormals();
  // Lit like the ground they grow from, not one leaf at a time.
  const n = g.getAttribute('normal');
  for (let i = 0; i < n.count; i++) { const v = new THREE.Vector3(n.getX(i), n.getY(i), n.getZ(i)).lerp(new THREE.Vector3(0, 1, 0), 0.75).normalize(); n.setXYZ(i, v.x, v.y, v.z); }
  return dye(g, (_, y) => shade(y / tall), (_, y) => (y / tall) * sway);
}
const rocks = (low: string, high: string, detail: number, snow = false) => { const c = mixed(low, high); const g = stone([1.1, 0.8, 0.95], detail, 5, 0.75); const n = g.getAttribute('normal'); const p = g.getAttribute('position'); const up = new Map<string, number>(); for (let i = 0; i < p.count; i++) up.set(`${p.getX(i)},${p.getY(i)},${p.getZ(i)}`, n.getY(i)); return dye(g, (x, y, z) => (snow && (up.get(`${x},${y},${z}`) ?? 0) > 0.35 ? '#edf3fa' : c(0.4 + y * 0.35 + Math.sin(x * 9 + z * 7) * 0.12))); };

/** The same model in many places. They are kept in groups by zone: the ones out of view are not drawn, and the far ones use the simpler model. */
function plant(stage: Stage, places: Place[], near: THREE.BufferGeometry, far: THREE.BufferGeometry | null, material: THREE.Material, size: [number, number], { swap = 70, gone = 0, shadows = true, sink = 0.1, zone = 64 } = {}): THREE.Object3D[] {
  const zones = new Map<string, Place[]>();
  for (const p of places) { const key = `${Math.floor(p.x / zone)},${Math.floor(p.z / zone)}`; const list = zones.get(key); if (list) list.push(p); else zones.set(key, [p]); }
  const [m, q, up] = [new THREE.Matrix4(), new THREE.Quaternion(), new THREE.Vector3(0, 1, 0)];
  return [...zones.values()].map((list) => {
    const lod = new THREE.LOD();
    const mid = list.reduce((s, p) => s.add(new THREE.Vector3(p.x, p.y, p.z)), new THREE.Vector3()).divideScalar(list.length);
    lod.position.copy(mid);
    const make = (g: THREE.BufferGeometry, cast: boolean) => {
      const all = new THREE.InstancedMesh(g, material, list.length);
      list.forEach((p, i) => { const k = size[0] + (size[1] - size[0]) * p.size; all.setMatrixAt(i, m.compose(new THREE.Vector3(p.x - mid.x, p.y - sink * k - mid.y, p.z - mid.z), q.setFromAxisAngle(up, p.turn), new THREE.Vector3(k, k, k))); });
      all.computeBoundingSphere();
      all.castShadow = cast; all.receiveShadow = true;
      return all;
    };
    const reach = stage.quality.tier === 'high' ? 1.4 : stage.quality.tier === 'low' ? 0.7 : 1;
    lod.addLevel(make(near, shadows), 0);
    if (far) lod.addLevel(make(far, shadows), swap * reach, 0.08);
    if (gone) lod.addLevel(new THREE.Object3D(), gone * reach, 0.08);
    return lod;
  });
}

const box = (w: number, h: number, d: number, x: number, y: number, z: number, color: THREE.ColorRepresentation, ry = 0) => dye(at(new THREE.BoxGeometry(w, h, d), x, y, z, 0, ry), color);
const round = (r0: number, r1: number, h: number, sides: number, x: number, y: number, z: number, color: THREE.ColorRepresentation) => dye(at(new THREE.CylinderGeometry(r0, r1, h, sides), x, y, z), color);
/** A plate of ice: snow above, blue at the cut. */
function floe(): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(1, 0.9, 0.34, 11, 1);
  const p = g.getAttribute('position');
  for (let i = 0; i < p.count; i++) { const [x, z] = [p.getX(i), p.getZ(i)]; const k = 1 + noise(x * 1.9 + 3, z * 1.9, 52) * 0.5; p.setX(i, x * k); p.setZ(i, z * k); }
  const flat = g.toNonIndexed(); g.dispose(); flat.computeVertexNormals();
  return dye(flat, (x, y, z) => (y > 0 ? (Math.hypot(x, z) > 0.8 ? '#cfe6f2' : '#eef5fb') : '#4f9fc4'));
}
/** A jetty over the sea, toward -X from its own place. */
function jetty(): THREE.BufferGeometry {
  const wood = mixed('#6b4d33', '#a88560');
  const parts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 44; i++) parts.push(box(0.44, 0.09, 2.5, -i * 0.5, 0.92, 0, wood((i * 7 % 5) / 5).clone()));
  for (let i = 0; i < 8; i++) for (const z of [-1.1, 1.1]) parts.push(round(0.13, 0.16, 7, 8, -i * 3.05 - 0.3, -2 + (i % 2) * 0.35, z, wood(0.2).clone()));
  for (const z of [-0.95, 0.95]) parts.push(box(21.8, 0.18, 0.16, -10.8, 0.78, z, wood(0.1).clone()));
  return join(parts);
}

/** The buildings of each place. `lights` are the pieces that shine. */
const BUILDINGS: Record<Biome, () => { solid: THREE.BufferGeometry; lights?: THREE.BufferGeometry; count: number; from: number; seed: number }[]> = {
  costa: () => {
    // A lighthouse, and huts with palm roofs.
    const tower = [round(3.4, 3.8, 0.8, 24, 0, 0.2, 0, '#8d8a83'), ...[0, 1, 2, 3, 4].map((i) => round(2.05 - i * 0.2, 2.25 - i * 0.2, 3, 24, 0, 2.1 + i * 3, 0, i % 2 ? '#c23327' : '#f1efe8')), round(1.9, 1.5, 0.4, 24, 0, 15.8, 0, '#3a3f46'), round(1.85, 1.85, 0.08, 24, 0, 16.8, 0, '#3a3f46'), round(0.15, 1.5, 1.4, 24, 0, 18.7, 0, '#b52a20'), box(1, 2, 0.4, 0, 1.4, 2.15, '#3c5a68')];
    for (let i = 0; i < 8; i++) tower.push(round(0.05, 0.05, 1, 6, Math.cos(i * 0.785) * 1.8, 16.4, Math.sin(i * 0.785) * 1.8, '#3a3f46'), round(0.06, 0.06, 2, 6, Math.cos(i * 0.785) * 1.1, 17, Math.sin(i * 0.785) * 1.1, '#3a3f46'));
    const hut = [box(5, 0.35, 5, 0, 0.1, 0, '#a5835a'), box(4, 1.1, 0.2, 0, 0.8, 1.9, '#3aa0a6'), box(4, 0.12, 0.7, 0, 1.4, 1.95, '#e8d6ae'), ...[[-2, -2], [2, -2], [-2, 2], [2, 2]].map(([x, z]) => round(0.1, 0.12, 3, 7, x!, 1.6, z!, '#7c5b3a'))];
    const straw = mixed('#8f7440', '#cdb06c');
    hut.push(dye(at(new THREE.ConeGeometry(4.3, 2.2, 14, 4), 0, 4, 0), (x, y, z) => straw(Math.sin(Math.atan2(z, x) * 31 + y * 5) * 0.5 + 0.5)));
    return [{ solid: join(tower), lights: dye(at(new THREE.SphereGeometry(0.55, 16, 12), 0, 17, 0), '#fff2c4'), count: 1, from: 14, seed: 77 }, { solid: join(hut), count: 7, from: 5, seed: 78 }];
  },
  desierto: () => {
    // Ruins of a stepped temple, and an arch of stone.
    const clay = mixed('#a8683c', '#d8a56c');
    const steps = [0, 1, 2, 3, 4].map((i) => box(15 - i * 2.7, 1.7, 15 - i * 2.7, 0, 0.6 + i * 1.7, 0, clay(0.3 + (i % 2) * 0.3).clone()));
    for (let i = 0; i < 12; i++) steps.push(box(3, 0.7, 0.75, 0, 0.1 + i * 0.7, 8.6 - i * 0.66, clay(0.75).clone()));
    steps.push(box(3.4, 2.4, 3.2, 0, 9.4, -0.2, clay(0.55).clone()), box(4, 0.5, 3.8, 0, 10.8, -0.2, clay(0.9).clone()), box(1.3, 1.7, 0.1, 0, 9.1, 1.42, '#24140c'));
    const line: Ring[] = [];
    for (let i = 0; i <= 18; i++) { const a = (i / 18) * Math.PI; line.push({ at: [-Math.cos(a) * 7, Math.sin(a) * 8 - 0.6, Math.sin(a * 3) * 0.5], r: 1.9 - Math.sin(a) * 0.8 + Math.sin(i * 2.3) * 0.16, f: 2.3 - Math.sin(a) * 1.1 }); }
    return [{ solid: join(steps), count: 2, from: 17, seed: 44 }, { solid: dye(tube(line, 11, 0.06), (x, y) => clay(0.45 + Math.sin(y * 3.2 + x * 0.3) * 0.3)), count: 3, from: 12, seed: 45 }];
  },
  nieve: () => {
    // Cabins with the light on.
    const logs = [0, 1, 2, 3, 4, 5].flatMap((i) => [-2.2, 2.2].map((z) => dye(at(new THREE.CylinderGeometry(0.24, 0.24, 6.4, 8), 0, 0.3 + i * 0.44, z, 0, 0, Math.PI / 2), i % 2 ? '#6d4a2d' : '#5b3c24')).concat([-2.95, 2.95].map((x) => dye(at(new THREE.CylinderGeometry(0.24, 0.24, 4.7, 8), x, 0.3 + i * 0.44, 0, Math.PI / 2), i % 2 ? '#5b3c24' : '#6d4a2d'))));
    const roof = [-1, 1].map((s) => dye(at(new THREE.BoxGeometry(7.4, 0.34, 3.7), 0, 3.85, s * 1.45, s * 0.72), (_, y) => (y > 3 ? '#eef4fb' : '#c9d6e4')));
    const gable = [-1, 1].map((s) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([s * 2.9, 2.7, -2.3, s * 2.9, 2.7, 2.3, s * 2.9, 4.7, 0], 3)); g.computeVertexNormals(); return dye(g, '#5b3c24'); });
    const windows = [[-1.6, 2.46], [1.6, 2.46], [-1.6, -2.46], [1.6, -2.46]].map(([x, z]) => box(1, 0.9, 0.06, x!, 1.6, z!, '#ffb25a'));
    return [{ solid: join([...logs, ...roof, ...gable, box(0.9, 2.6, 0.9, 1.8, 4.7, -1, '#6a6f78'), box(1.1, 0.2, 1.1, 1.8, 6.05, -1, '#eef4fb'), box(1.1, 1.9, 0.1, 0, 1.1, 2.47, '#3a2415')]), lights: join(windows), count: 6, from: 7, seed: 90 }];
  },
};
/** Pieces that give light. */
const shining = (power: number) => { const m = new THREE.MeshBasicMaterial({ vertexColors: true }); m.color.setScalar(power); return m; };

function texture(w: number, h: number, draw: (c: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = [w, h];
  draw(canvas.getContext('2d')!);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 8;
  return map;
}
function gantry(track: Track, title: string): THREE.Group {
  const { half } = track;
  const start = new THREE.Group();
  start.position.set(track.x[0]!, 0, track.z[0]!); start.rotation.y = track.a[0]!;
  const flag = new THREE.Mesh(new THREE.PlaneGeometry(half * 2, 3), picture(texture(256, 48, (c) => { for (let x = 0; x < 16; x++) for (let y = 0; y < 3; y++) { c.fillStyle = (x + y) % 2 ? '#16181b' : '#e9e9e4'; c.fillRect(x * 16, y * 16, 16, 16); } }), 0.7, 0));
  flag.rotation.x = -Math.PI / 2; flag.position.y = 0.015; flag.receiveShadow = true;
  const pieces: THREE.BufferGeometry[] = [];
  const reach = half + SHOULDER + 1.3;
  for (const s of [-1, 1]) {
    pieces.push(box(1.5, 0.6, 1.5, s * reach, 0.3, 0, '#4a4f57'));
    // A lattice of tubes.
    for (const [x, z] of [[-0.35, -0.35], [0.35, -0.35], [-0.35, 0.35], [0.35, 0.35]]) pieces.push(round(0.07, 0.07, 7.2, 8, s * reach + x!, 3.9, z!, '#c4c9d0'));
    for (let i = 0; i < 9; i++) for (const z of [-0.35, 0.35]) pieces.push(dye(at(new THREE.CylinderGeometry(0.04, 0.04, 1.05, 6), s * reach, 0.95 + i * 0.75, z, 0, 0, i % 2 ? 0.76 : -0.76), '#9aa1aa'));
  }
  pieces.push(box(reach * 2 + 1, 1.9, 0.5, 0, 7.6, 0, '#0b5c39'), box(reach * 2 + 1.2, 0.14, 0.7, 0, 8.6, 0, '#e9ecef'), box(reach * 2 + 1.2, 0.14, 0.7, 0, 6.6, 0, '#e9ecef'));
  const frame = new THREE.Mesh(join(pieces), plain(0.4, 0.35));
  frame.castShadow = true;
  const name = texture(1024, 80, (c) => { c.fillStyle = '#0d7347'; c.fillRect(0, 0, 1024, 80); c.fillStyle = '#fff'; c.font = '800 66px "Avenir Next", "Segoe UI", sans-serif'; c.textAlign = 'center'; c.fillText(title, 512, 63); for (let i = 0; i < 6; i++) for (let j = 0; j < 4; j++) { if ((i + j) % 2) continue; c.fillRect(i * 20, j * 20, 20, 20); c.fillRect(904 + i * 20, j * 20, 20, 20); } });
  start.add(flag, frame);
  for (const s of [-1, 1]) { const sign = new THREE.Mesh(new THREE.PlaneGeometry(reach * 2, 1.6), picture(name, 0.5, 0.35)); sign.position.set(0, 7.6, s * 0.26); sign.rotation.y = s > 0 ? 0 : Math.PI; start.add(sign); }
  return start;
}
/** Boards with arrows outside the tight turns, so that the road can be read from afar. */
function arrows(track: Track): THREE.Object3D[] {
  const { n, a } = track;
  const list: { i: number; s: 1 | -1 }[] = [];
  for (let i = 0; i < n; i += 5) { const bend = turnTo(a[i]!, a[(i + 6) % n]!); if (Math.abs(bend) > 0.3) list.push({ i, s: bend > 0 ? 1 : -1 }); }
  const map = texture(128, 128, (c) => { c.fillStyle = '#e8b71a'; c.fillRect(0, 0, 128, 128); c.fillStyle = '#17191c'; c.beginPath(); for (const [x, y] of [[30, 16], [66, 16], [104, 64], [66, 112], [30, 112], [68, 64]]) c.lineTo(x!, y!); c.fill(); });
  return ([1, -1] as const).map((s) => {
    const some = list.filter((l) => l.s === s);
    const m = new THREE.InstancedMesh(new THREE.BoxGeometry(1.7, 1.7, 0.12), picture(map, 0.45, 0.12), some.length);
    some.forEach(({ i }, k) => {
      // The angle grows to the left, so the outside of that turn is the right.
      const p = spot(track, i, s * (track.half + SHOULDER + 1.1));
      m.setMatrixAt(k, new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(0, a[i]! + Math.PI, s > 0 ? Math.PI : 0)).setPosition(p.x, 1.95, p.z));
    });
    m.computeBoundingSphere(); m.castShadow = true;
    return m;
  });
}
function pads(track: Track, time: THREE.IUniform<number>): THREE.Object3D[] {
  const material = new THREE.ShaderMaterial({
    uniforms: { uTime: time }, transparent: true, depthWrite: false,
    vertexShader: 'varying vec2 vAt; void main() { vAt = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
    fragmentShader: /* glsl */`uniform float uTime; varying vec2 vAt; void main() {
      vec2 p = vAt; float v = fract(p.y * 3. - abs(p.x - .5) * 1.3 - uTime * 1.9); float line = smoothstep(.0, .12, v) * smoothstep(.62, .45, v);
      vec2 e = smoothstep(vec2(0.), vec2(.05, .04), p) * smoothstep(vec2(0.), vec2(.05, .04), 1. - p); float in_ = e.x * e.y;
      gl_FragColor = vec4(mix(vec3(1.2, .2, .01), vec3(5., 2.3, .35), line), mix(.95, .8, in_)); }`,
  });
  return track.pads.map((pad) => {
    const p = new THREE.Mesh(new THREE.PlaneGeometry(4.4, 5), material);
    const { x, z } = spot(track, pad.i, pad.lat);
    p.rotation.set(-Math.PI / 2, 0, track.a[pad.i]! + Math.PI); p.position.set(x, 0.03, z); p.renderOrder = 1;
    return p;
  });
}

/** Where the jetty of Costa leaves the shore. */
const PIER = [-23, 34] as const;
/** Rocks that come out of the sea near the shore, away from the jetty. */
function inSea(land: Land): Place[] {
  const rand = randomOf(65);
  const places: Place[] = [];
  for (let tries = 0; tries < 400 && places.length < 20; tries++) {
    const [x, z, size, turn] = [-20 - rand() * 45, land.center[1] - 110 + rand() * 220, rand(), rand() * 6.283];
    const y = land.height(x, z);
    if (y < SEA - 0.1 && y > SEA - 2.2 && Math.abs(z - PIER[1]) > 6 && places.every((p) => Math.hypot(p.x - x, p.z - z) > 5)) places.push({ x, y, z, size, turn });
  }
  return places;
}
/** Ice that rises and tilts with the waves. */
function floating(stage: Stage, level: number): THREE.MeshStandardMaterial {
  const m = plain(0.32);
  m.onBeforeCompile = (s) => {
    s.uniforms.uTime = stage.time;
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform float uTime;').replace('#include <begin_vertex>', `#include <begin_vertex>
      #ifdef USE_INSTANCING
        vec3 root = instanceMatrix[3].xyz; transformed.y += sin(uTime * .9 + root.x * .5 + root.z * .3) * .035 + position.x * sin(uTime * .7 + root.z) * .03 + position.z * cos(uTime * .6 + root.x) * .03;
      #endif`);
  };
  return lapped(m, stage, level, 0.8, 0.35);
}

/** Everything that stands still around the racers. `title` goes over the start. */
export function world(stage: Stage, track: Track, title = 'kartGMO'): THREE.Group {
  const { land: id } = track;
  const look = LOOKS[id];
  const ponds = PONDS[track.id];
  const land = ponds ? dug(track, landOf(track), ponds) : landOf(track);
  const { quality, time, sky } = stage;
  const g = new THREE.Group();
  g.add(landMesh(stage, land, look, track), road(stage, track, look), ...edges(stage, track), gantry(track, title), ...arrows(track), ...pads(track, time));
  if (track.water) g.add(sea(stage, land, look));
  if (ponds) g.add(pondWater(stage, land, ponds, look.weather.power));

  // Buildings first: the plants leave them room.
  const solid = plain(0.82);
  const light = shining(4);
  const taken: { x: number; z: number; r: number }[] = ponds ? ponds.pools.map(([x, z, r]) => ({ x, z, r: r * 1.6 })) : track.id === 'costa' ? [{ x: PIER[0], z: PIER[1], r: 4 }] : [];
  for (const { solid: model, lights, count, from, seed } of BUILDINGS[id]()) {
    model.computeBoundingSphere();
    const r = model.boundingSphere!.radius;
    let placed = 0;
    for (const p of scatter(track, land, count * 10, seed, from, 60, (y) => y < 6)) {
      if (placed === count || taken.some((t) => Math.hypot(t.x - p.x, t.z - p.z) < t.r + r)) continue;
      placed++; taken.push({ x: p.x, z: p.z, r });
      const near = [0, 1, 2, 3].map((i) => land.height(p.x + Math.cos(i * 1.57) * r * 0.5, p.z + Math.sin(i * 1.57) * r * 0.5));
      // Looking at the road.
      const k = track.x.reduce((best, x, i) => (Math.hypot(x - p.x, track.z[i]! - p.z) < Math.hypot(track.x[best]! - p.x, track.z[best]! - p.z) ? i : best), 0);
      for (const [shape, m] of [[model, solid], [lights, light]] as const) { if (!shape) continue; const o = new THREE.Mesh(shape, m); o.position.set(p.x, Math.min(p.y, ...near) - 0.1, p.z); o.rotation.y = Math.atan2(track.x[k]! - p.x, track.z[k]! - p.z); o.castShadow = o.receiveShadow = m === solid; g.add(o); }
    }
  }
  const free = (_: number, x: number, z: number) => taken.every((t) => Math.hypot(t.x - x, t.z - z) > t.r + 1);
  const many = (n: number) => Math.round(n * quality.detail);
  const leaf = plantMaterial(time);
  /** For what stands in the water or by it. */
  const near = lapped(plantMaterial(time), stage, ponds?.level ?? SEA, ponds ? 3 : 2.2, 0.5);
  if (id === 'costa') {
    g.add(...plant(stage, scatter(track, land, 230, 3, 3.5, 62, free), palm(true), palm(false), leaf, [0.75, 1.3], { swap: 55 }),
      ...plant(stage, scatter(track, land, many(2600), 5, 0.9, 26, (y, x, z) => free(y, x, z) && x > -17), leaves(9, 0.75, 0.05, 0.4, '#24501a', '#93b43e', 0.22), null, leaf, [0.7, 1.5], { gone: 85, shadows: false }),
      ...plant(stage, scatter(track, land, many(260), 6, 1.8, 45, free), leaves(26, 1.25, 0.15, 1.1, '#1f4a1c', '#5f9a35', 0.12), leaves(12, 1.25, 0.2, 1.1, '#1f4a1c', '#5f9a35', 0.12), leaf, [0.6, 1.4]),
      ...plant(stage, scatter(track, land, 90, 7, 1.5, 40, free), rocks('#5a554d', '#a39c8e', 3), rocks('#5a554d', '#a39c8e', 1), leaf, [0.35, 1.7], { sink: 0.3 }),
      ...plant(stage, inSea(land), rocks('#4d4a45', '#8f897d', 3), rocks('#4d4a45', '#8f897d', 1), near, [1.1, 3], { sink: 0.15 }));
    if (track.id === 'costa') g.add(...plant(stage, [{ x: PIER[0], y: 0, z: PIER[1], size: 0, turn: 0 }], jetty(), null, near, [1, 1], { sink: 0 }));
  } else if (id === 'desierto') {
    g.add(...plant(stage, scatter(track, land, 130, 3, 3, 65, free), cactus(true), cactus(false), leaf, [0.65, 1.45], { swap: 60 }),
      ...plant(stage, scatter(track, land, many(170), 5, 1.4, 50, free), leaves(22, 1, 0.1, 0.95, '#4d6b4a', '#a9b97a', 0.02), leaves(9, 1, 0.16, 0.95, '#4d6b4a', '#a9b97a', 0.02), leaf, [0.6, 1.3]),
      ...plant(stage, scatter(track, land, many(1100), 6, 0.8, 28, free), leaves(8, 0.6, 0.025, 0.4, '#94773a', '#dcc27c', 0.18), null, leaf, [0.6, 1.3], { gone: 75, shadows: false }),
      ...plant(stage, scatter(track, land, 160, 7, 1.5, 60, free), rocks('#8a4a2a', '#d08a55', 3), rocks('#8a4a2a', '#d08a55', 1), leaf, [0.35, 2.4], { sink: 0.3 }));
    if (ponds) g.add(...plant(stage, beside(track, land, ponds, 34, 61, 1.08, 1.55, 2.4), palm(true), palm(false), near, [0.6, 1.15], { swap: 60 }),
      ...plant(stage, beside(track, land, ponds, many(420), 62, 0.93, 1.3), leaves(9, 1.5, 0.045, 0.5, '#2f5a22', '#8fae48', 0.2), null, near, [0.6, 1.3], { gone: 110, shadows: false }),
      ...plant(stage, beside(track, land, ponds, 22, 63, 0.78, 1.15, 2), rocks('#7a4a30', '#c08a5c', 3), rocks('#7a4a30', '#c08a5c', 1), near, [0.4, 1.3], { sink: 0.25 }));
  } else {
    g.add(...plant(stage, scatter(track, land, 330, 3, 3.5, 75, free), pine(true), pine(false), leaf, [0.7, 1.6], { swap: 55 }),
      ...plant(stage, scatter(track, land, 130, 7, 1.5, 50, free), rocks('#474c55', '#8d949e', 3, true), rocks('#474c55', '#8d949e', 1, true), leaf, [0.4, 2], { sink: 0.3 }));
    if (ponds) g.add(...plant(stage, beside(track, land, ponds, 26, 63, 0.85, 1.25, 2), rocks('#474c55', '#8d949e', 3, true), rocks('#474c55', '#8d949e', 1, true), near, [0.4, 1.3], { sink: 0.25 }),
      // The plates float: all at the height of the water, whatever the bottom.
      ...plant(stage, beside(track, land, ponds, 60, 64, 0, 1, 2.5).map((p) => ({ ...p, y: ponds.level })), floe(), null, floating(stage, ponds.level), [0.7, 2.3], { sink: -0.02 }));
  }
  // What the air carries.
  const day = sky.light.clone().multiplyScalar(0.8);
  if (id === 'nieve') g.add(drift({ count: many(2600), color: new THREE.Color(1.1, 1.2, 1.35), size: 0.085, wind: [1.1, -1.7, 0.6], box: [46, 22, 46], alpha: 0.9 }, time));
  if (id === 'desierto') g.add(drift({ count: many(900), color: day.clone().multiply(new THREE.Color('#ffcf96')), size: 0.05, wind: [9, -0.15, 5], box: [46, 9, 46], alpha: 0.5, streak: 9 }, time));
  if (id === 'costa') g.add(drift({ count: many(260), color: day, size: 0.035, wind: [0.7, 0.05, 0.3], box: [36, 9, 36], alpha: 0.6 }, time));
  return g;
}
