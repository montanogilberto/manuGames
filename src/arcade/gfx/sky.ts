import * as THREE from 'three';
import { SKY, skyColor, sunlight, sunOf, type Air, type Rgb } from './atmosphere.ts';
import { early, READY, type Baker } from './bake.ts';
import type { Quality } from './quality.ts';

export interface Weather extends Air {
  /** Share of the sky with clouds, from 0 to 1. */ clouds: number;
  /** Haze over the ground: its density at height 0, and how fast it thins out going up. */ fog: number; thin: number;
  /** What the lower half of the sky reflects. */ ground: number;
  /** Tints the haze: sand in the air, for example. */ dust?: Rgb;
}

/**
 * The haze of the distance, in every material. The light that arrives through it is lost, more of the blue than of the red, and what the sun lights in
 * between is added: whiter toward the sun. Thinner with height. Written as constants because it never changes during a match, and before
 * any material is compiled; each match has its own renderer.
 */
export function installFog(air: Weather): void {
  const sun = sunOf(air);
  const side: Rgb = [sun[2], 0.03, -sun[0]];
  const toward: Rgb = [sun[0], 0.03, sun[2]];
  const flat = (d: Rgb): Rgb => { const l = Math.hypot(...d); return d.map((v) => v / l) as Rgb; };
  const tint = air.dust ?? [1, 1, 1];
  const [haze, glow] = [side, toward].map((d) => skyColor(air, flat(d)).map((v, i) => Math.min(3, v) * tint[i]!));
  const v = (c: readonly number[]) => `vec3(${c.map((n) => n.toFixed(6)).join(', ')})`;
  THREE.ShaderChunk.fog_pars_vertex = `#ifdef USE_FOG\n varying vec3 vFogRay;\n#endif`;
  THREE.ShaderChunk.fog_vertex = `#ifdef USE_FOG\n vFogRay = transpose(mat3(viewMatrix)) * mvPosition.xyz;\n#endif`;
  THREE.ShaderChunk.fog_pars_fragment = /* glsl */`
#ifdef USE_FOG
varying vec3 vFogRay;
vec3 hazeOver(vec3 color, vec3 ray) {
  float far = length(ray); vec3 dir = ray / max(far, 1e-4);
  float t = clamp(ray.y * ${air.thin.toFixed(6)}, -20., 20.);
  float air = ${air.fog.toFixed(6)} * exp(-max(0., cameraPosition.y) * ${air.thin.toFixed(6)}) * far * (abs(t) > 1e-3 ? (1. - exp(-t)) / t : 1.);
  vec3 left = exp(-air * vec3(.82, 1., 1.24));
  float mu = max(0., dot(normalize(vec3(dir.x, 0., dir.z)), ${v(flat([sun[0], 0, sun[2]]))}));
  return color * left + mix(${v(haze!)}, ${v(glow!)}, mu * mu * mu) * (1. - left);
}
#endif`;
  THREE.ShaderChunk.fog_fragment = `#ifdef USE_FOG\n gl_FragColor.rgb = hazeOver(gl_FragColor.rgb, vFogRay);\n#endif`;
}

/** The sky with its clouds, drawn once on the inside of a cube, and the light it gives to everything. */
export function makeSky(renderer: THREE.WebGLRenderer, bake: Baker, air: Weather, quality: Quality) {
  const sun = sunOf(air);
  const light = sunlight(air);
  // The light around the clouds and over the ground is the same for every point: worked out once, here.
  const around = skyColor(air, [-sun[2] * 0.64, 0.77, sun[0] * 0.64]);
  const zenith = skyColor(air, [0, 1, 0]);
  const uniforms = {
    ...bake.noise, uAround: { value: new THREE.Vector3(...around) }, uZenith: { value: new THREE.Vector3(...zenith) },
    uSun: { value: new THREE.Vector3(...sun) }, uHaze: { value: air.haze }, uPower: { value: air.power }, uDisk: { value: 0 },
    uCover: { value: air.clouds }, uLight: { value: new THREE.Vector3(...light).multiplyScalar(20 * air.power) }, uGround: { value: new THREE.Color(air.ground) },
    uDust: { value: new THREE.Vector3(...(air.dust ?? [1, 1, 1])) },
  };
  const material = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, uniforms, defines: { STEPS: quality.clouds },
    vertexShader: 'varying vec3 vDir; void main() { vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
    fragmentShader: /* glsl */`
      precision highp int; varying vec3 vDir; uniform float uDisk; uniform float uCover; uniform vec3 uLight; uniform vec3 uGround; uniform vec3 uDust, uAround, uZenith;
      ${READY} ${SKY}
      const float LOW = 1.4; const float HIGH = 2.7;
      float cloud(vec3 p, int octaves) {
        float t = (p.y - LOW) / (HIGH - LOW); if (t < 0. || t > 1.) return 0.;
        vec3 q = p * .62 + vec3(11., 3., 7.); float s = 0., a = .5, n = 0.;
        for (int i = 0; i < octaves; i++) { s += noise3(q) * a; n += a; a *= .5; q = q * 2.07 + 3.1; }
        // Flat below and round above.
        float shape = smoothstep(0., .12, t) * smoothstep(1., .35, t);
        return smoothstep(1. - uCover, 1.14 - uCover, s / n * (.62 + shape * .5)) * shape;
      }
      void main() {
        vec3 dir = normalize(vDir); vec3 up = normalize(vec3(dir.x, max(dir.y, .004), dir.z));
        vec3 color = skyColor(up) * mix(uDust, vec3(1.), smoothstep(.0, .5, dir.y));
        float mu = dot(dir, uSun);
        color += uLight * uDisk * smoothstep(.99985, .99992, mu) * step(0., dir.y);
        if (up.y > .03 && uCover > 0.) {
          // Straight through the layer of clouds, asking at each step how much light arrives.
          float from = LOW / up.y; float span = (HIGH - LOW) / up.y; float s = min(span, 12.) / float(STEPS);
          float left = 1.; vec3 lit = vec3(0.); float t = from + s * fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715))));
          float phase = mix(hg(mu, .65), hg(mu, -.2), .4) + .035; vec3 around = uAround * 1.9 + color * .6;
          for (int i = 0; i < STEPS && left > .02; i++, t += s) {
            vec3 p = up * t; float d = cloud(p, 4); if (d <= .001) continue;
            float shade = 0.; for (int j = 1; j <= 3; j++) shade += cloud(p + uSun * float(j) * .22, 2) * .22;
            float gone = exp(-d * s * 9.); float edge = 1. - exp(-(shade + d * .12) * 14.);
            vec3 here = uLight * phase * (exp(-shade * 9.) + .22 * exp(-shade * 2.)) * mix(1., edge * 1.5, .5) + around * (.55 + .45 * (p.y - LOW) / (HIGH - LOW));
            lit += here * left * (1. - gone); left *= gone;
          }
          float far = exp(-from * .055); color = mix(color, color * left + lit, far);
        }
        // Under the horizon, the ground seen through the haze.
        color = mix(color, uGround * (uLight * max(.05, uSun.y) * .22 + uZenith) * .7, smoothstep(0., -.22, dir.y));
        gl_FragColor = vec4(min(color, vec3(60.)), 1.);
      }`,
  });
  const box = new THREE.Mesh(new THREE.BoxGeometry(10, 10, 10), material);
  const scene = new THREE.Scene();
  scene.add(box);
  early(renderer, bake.blank, scene);
  bake.open();
  const draw = (size: number, disk: number) => {
    uniforms.uDisk.value = disk;
    const target = new THREE.WebGLCubeRenderTarget(size, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
    const camera = new THREE.CubeCamera(0.1, 20, target);
    camera.update(renderer, scene);
    return target;
  };
  const pmrem = new THREE.PMREMGenerator(renderer);
  // The light of the sun itself is apart: here it would only leave bright dots.
  const soft = draw(256, 0);
  const env = pmrem.fromCubemap(soft.texture);
  pmrem.dispose();
  const cube = draw(quality.sky, 1);
  soft.dispose(); material.dispose(); box.geometry.dispose();
  return { cube: cube.texture, env: env.texture, sun: new THREE.Vector3(...sun), light: new THREE.Color(...light), dispose() { cube.dispose(); env.dispose(); } };
}
export type Sky = ReturnType<typeof makeSky>;
