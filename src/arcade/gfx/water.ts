import * as THREE from 'three';
import type { Stage } from '../scene.ts';
import { READY } from './bake.ts';

/** Water of every 3D game: Gerstner waves, the light they gather (caustics), and things that float or gather light themselves. */

/** Light gathered by the waves on the bottom of the sea, from 0 up. Call it as `caustics(mod(p * .75, 6.28318) - 250., uTime * .55 + 23.)`. */
export const CAUSTICS = /* glsl */`
  float caustics(vec2 p, float t) {
    vec2 i = p; float c = 1.;
    for (int n = 0; n < 4; n++) { float k = t * (1. - 3.5 / float(n + 1)); i = p + vec2(cos(k - i.x) + sin(k + i.y), sin(k - i.y) + cos(k + i.x)); c += 1. / length(vec2(p.x / (sin(i.x + k) / .005), p.y / (cos(i.y + k) / .005))); }
    c = 1.17 - pow(c / 4., 1.4); return pow(abs(c), 8.);
  }`;

/** Direction, meters from one crest to the next, and height. */
const WAVES: readonly (readonly [x: number, z: number, long: number, high: number])[] = [[1, 0.25, 23, 0.34], [1, -0.4, 14, 0.2], [0.7, 0.8, 8.5, 0.1], [1, 0.05, 5.2, 0.06]];
/** Height of the open sea at one place, over its level: the same waves as the shader, for what floats. */
export function waveAt(x: number, z: number, time: number, tall = 1): number {
  let [px, pz, y] = [x, z, 0];
  // The waves also move the water to the sides: this finds which water is here now.
  for (let turn = 0; turn < 3; turn++) {
    let [mx, mz] = [0, 0]; y = 0;
    for (const [dx, dz, long, high] of WAVES) {
      const l = Math.hypot(dx, dz); const [ux, uz, q, a] = [dx / l, dz / l, 6.28318 / long, high * tall];
      const f = q * (ux * px + uz * pz - Math.sqrt(9.8 / q) * time * 0.8);
      y += a * Math.sin(f); mx += ux * a * Math.cos(f) * 1.1; mz += uz * a * Math.cos(f) * 1.1;
    }
    px = x - mx; pz = z - mz;
  }
  return y;
}

/** The sea: Gerstner waves, which gather at the crests as real ones do, over a bottom that is seen through less and less. The shape needs `deep`: meters of water under each point. `power` is that of the weather, and `tall` the size of the waves. */
export function seaMaterial(stage: Stage, power: number, tall = 1): THREE.ShaderMaterial {
  const { sky, bake, time } = stage;
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, fog: true, side: THREE.DoubleSide,
    uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), ...bake.noise, uTime: time, uSky: { value: sky.cube }, uRipple: { value: bake.surface('water').normal }, uSun: { value: sky.sun }, uLight: { value: new THREE.Vector3(sky.light.r, sky.light.g, sky.light.b).multiplyScalar(20 * power) }, uTall: { value: tall } },
    vertexShader: /* glsl */`
      attribute float deep; uniform float uTime, uTall; varying float vDeep; varying vec3 vAt; varying vec3 vN; varying float vCrest;
      #include <fog_pars_vertex>
      void wave(vec2 dir, float len, float tall, vec2 p, float k, inout vec3 move, inout vec3 n) {
        float q = 6.28318 / len, a = tall * k, f = q * (dot(dir, p) - sqrt(9.8 / q) * uTime * .8); float s = sin(f), c = cos(f);
        move += vec3(dir.x * a * c * 1.1, a * s, dir.y * a * c * 1.1); n -= vec3(dir.x * q * a * c, q * a * s * 1.1, dir.y * q * a * c);
      }
      void main() {
        vec3 p = position, move = vec3(0.), n = vec3(0., 1., 0.); float k = smoothstep(-.2, 5., deep) * uTall;
        ${WAVES.map(([x, z, long, high]) => `wave(normalize(vec2(${x.toFixed(2)}, ${z.toFixed(2)})), ${long.toFixed(2)}, ${high.toFixed(3)}, p.xz, k, move, n);`).join(' ')}
        p += move; vDeep = deep + move.y; vCrest = move.y / max(uTall, .01); vAt = p; vN = n; vec4 mvPosition = viewMatrix * vec4(p, 1.); gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: /* glsl */`
      precision highp int; uniform float uTime; uniform samplerCube uSky; uniform sampler2D uRipple; uniform vec3 uSun, uLight; varying float vDeep; varying vec3 vAt; varying vec3 vN; varying float vCrest; ${READY}
      #include <common>
      #include <fog_pars_fragment>
      void main() {
        if (vDeep < 0.) discard;
        vec3 eye = normalize(cameraPosition - vAt); float far = length(cameraPosition - vAt); vec2 p = vAt.xz;
        vec2 r = (texture2D(uRipple, p * .043 + uTime * vec2(.012, .007)).xy + texture2D(uRipple, p.yx * .11 - uTime * vec2(.016, .021)).xy + texture2D(uRipple, p * .31 + uTime * vec2(-.03, .04)).xy * .7) - 1.35;
        vec3 n = normalize(vN + vec3(r.x, 0., r.y) * mix(.75, .22, smoothstep(20., 260., far)));
        float view = max(.02, dot(n, eye)); float fresnel = .02 + .98 * pow(1. - view, 5.);
        vec3 back = reflect(-eye, n); back.y = abs(back.y); vec3 sky = textureLod(uSky, back, 1.5).rgb; sky = min(sky, vec3(4.));
        // What is left of the light after crossing the water, and the color of the water itself.
        float path = vDeep / max(.25, eye.y * .75 + .25); vec3 left = exp(-path * vec3(.42, .13, .10));
        vec3 body = mix(vec3(.012, .16, .19), vec3(.004, .05, .105), smoothstep(0., 9., vDeep)) * (uLight * max(.15, uSun.y) * .5 + .25);
        body += vec3(.02, .22, .17) * uLight * .16 * smoothstep(.05, .55, vCrest) * pow(max(0., dot(-eye, uSun)), 2.);
        vec3 half_ = normalize(eye + uSun); float glint = pow(max(0., dot(n, half_)), 900.) * 60. + pow(max(0., dot(n, half_)), 120.) * 1.6;
        float gone = 1. - (left.g + left.b) * .5; float a = max(gone, fresnel); vec3 color = mix(body, sky, fresnel / max(a, .001)) + uLight * glint * fresnel * 1.4;
        // Foam: lines that come in to the shore, and the crests of the open sea.
        float lace = cloudy(p * .035 + r * .02); float line = sin(vDeep * 5.2 + uTime * .9 + lace * 7.) * .5 + .5;
        float foam = smoothstep(.62, .3, vDeep + (lace - .5) * .9) + smoothstep(1.9, .3, vDeep) * smoothstep(.72, .95, line) * smoothstep(.42, .6, lace) + smoothstep(.34, .6, vCrest) * smoothstep(.5, .68, lace);
        foam = clamp(foam, 0., 1.) * smoothstep(.35, .55, cloudy2(p * .19 + r * .05) + foam * .22);
        color = mix(color, uLight * .24 + .22, foam); a = max(a, foam * .92);
        gl_FragColor = vec4(color, a);
        #include <fog_fragment>
      }`,
  });
}

/** A round sea around 0,0, fine near the center. `bottom` is the height of the ground; `level`, that of the water. */
export function openSea(stage: Stage, { reach, level = 0, power, tall = 1, bottom }: { reach: number; level?: number; power: number; tall?: number; bottom: (x: number, z: number) => number }): THREE.Mesh {
  const low = stage.quality.tier === 'low';
  const [rings, sides] = low ? [70, 96] : [150, 200];
  const [p, deep, index]: [number[], number[], number[]] = [[], [], []];
  for (let j = 0; j <= rings; j++) for (let i = 0; i <= sides; i++) {
    const r = reach * (0.35 * (j / rings) + 0.65 * (j / rings) ** 4); const a = (i / sides) * Math.PI * 2;
    const [x, z] = [Math.cos(a) * r, Math.sin(a) * r];
    p.push(x, level, z); deep.push(level - bottom(x, z));
    if (i < sides && j < rings) { const k = j * (sides + 1) + i; index.push(k, k + 1, k + sides + 1, k + 1, k + sides + 2, k + sides + 1); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('deep', new THREE.Float32BufferAttribute(deep, 1)); g.setIndex(index);
  const mesh = new THREE.Mesh(g, seaMaterial(stage, power, tall));
  mesh.renderOrder = 1; mesh.frustumCulled = false;
  return mesh;
}

/** The light that the water throws back on what is over it (posts, hulls, rocks), stronger near `level`. Changes `m` and returns it. */
export function lapped<T extends THREE.MeshStandardMaterial>(m: T, stage: Stage, level = 0, reach = 4, strength = 0.5): T {
  const before = m.onBeforeCompile;
  m.onBeforeCompile = (s, renderer) => {
    before.call(m, s, renderer);
    s.uniforms.uLapTime = stage.time;
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vLap;')
      .replace('#include <project_vertex>', '#include <project_vertex>\n{ vec4 lap = vec4(transformed, 1.);\n#ifdef USE_INSTANCING\n lap = instanceMatrix * lap;\n#endif\n vLap = (modelMatrix * lap).xyz; }');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vLap; uniform float uLapTime; ${CAUSTICS}`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        { float high = vLap.y - ${level.toFixed(3)}; float near = smoothstep(${reach.toFixed(2)}, 0., abs(high)); if (near > 0.) { vec2 q = vLap.xz + vLap.y * vec2(.9, .7); totalEmissiveRadiance += diffuseColor.rgb * vec3(.75, 1., .95) * caustics(mod(q * .9, 6.28318) - 250., uLapTime * .55 + 23.) * near * ${strength.toFixed(3)}; } }`);
  };
  m.customProgramCacheKey = () => `lapped ${level} ${reach} ${strength} ${before.toString()}`;
  return m;
}

/** A cut crystal that turns, and the light that it gathers on the ground under it. `high` is from the ground to its center. */
export function crystal(stage: Stage, { size = 0.8, high = 1.6, color = 0x7fe3ff }: { size?: number; high?: number; color?: number } = {}): { g: THREE.Group; move(now: number): void } {
  const g = new THREE.Group();
  const glass = new THREE.Mesh(new THREE.OctahedronGeometry(size, 1).scale(0.72, 1.25, 0.72).toNonIndexed(), new THREE.MeshPhysicalMaterial({ color, roughness: 0.04, metalness: 0.1, clearcoat: 1, clearcoatRoughness: 0.03, transparent: true, opacity: 0.72, emissive: color, emissiveIntensity: 0.22, flatShading: true }));
  glass.position.y = high; glass.castShadow = true;
  const tint = new THREE.Color(color);
  const pool = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { uTime: stage.time, uTint: { value: new THREE.Vector3(tint.r, tint.g, tint.b) } },
    vertexShader: 'varying vec2 vAt; void main() { vAt = uv * 2. - 1.; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
    fragmentShader: `uniform float uTime; uniform vec3 uTint; varying vec2 vAt; ${CAUSTICS} void main() { float r = length(vAt); float c = caustics(mod(vAt * 2.6 + 3.1, 6.28318) - 250., uTime * .5 + 23.); gl_FragColor = vec4((uTint * .8 + .35) * c * smoothstep(1., .1, r) * 1.6, 1.); }`,
  }));
  pool.scale.setScalar(size * 6); pool.position.y = 0.05; pool.renderOrder = 2;
  g.add(glass, pool);
  return { g, move(now) { glass.rotation.y = now / 1700; glass.position.y = high + Math.sin(now / 900) * size * 0.12; } };
}
