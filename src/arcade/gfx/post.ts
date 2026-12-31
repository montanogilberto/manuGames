import * as THREE from 'three';
import { early, fill, READY, TRIANGLE, SCREEN_VERTEX, type Baker } from './bake.ts';
import type { Quality } from './quality.ts';

/** How the final image looks. */
export interface Grade {
  exposure: number; saturation: number; contrast: number; /** Color of the darks and of the lights. */ dark: [number, number, number]; light: [number, number, number];
  bloom: number; /** From what brightness things glow. */ glow: number; rays: number; /** Hot air near the ground. */ heat: number;
}
/** What fills the air: `vec4 medium(vec3 p, vec3 dir)` in GLSL gives the light it sends to the eye (rgb) and how dense it is (a), per meter. It has `uTime`, `uSun`, `noise3` and `fbm3`. */
export interface Volume { code: string; /** Meters. */ far: number; uniforms?: Record<string, THREE.IUniform> }

const LEVELS = 5;

export function pipeline(renderer: THREE.WebGLRenderer, quality: Quality, grade: Grade, sun: THREE.Vector3, sunColor: THREE.Color, bake: Baker, volume: Volume | null) {
  // Without floating-point targets the lights clip sooner, but everything still works.
  const type = renderer.extensions.has('EXT_color_buffer_float') || renderer.extensions.has('EXT_color_buffer_half_float') ? THREE.HalfFloatType : THREE.UnsignedByteType;
  const target = (depth = false, samples = 0) => new THREE.WebGLRenderTarget(1, 1, { type, depthBuffer: depth, samples, depthTexture: depth ? new THREE.DepthTexture(1, 1, THREE.UnsignedIntType) : null });
  const scene = target(true, quality.samples);
  const [ao, air, rays] = [target(), target(), target()];
  const chain = Array.from({ length: LEVELS }, () => [target(), target()] as const);
  const all = [scene, ao, air, rays, ...chain.flat()];

  const eye = { uDepth: { value: scene.depthTexture }, uUnproject: { value: new THREE.Matrix4() }, uProject: { value: new THREE.Matrix4() }, uWorld: { value: new THREE.Matrix4() }, uNear: { value: 0.1 }, uFar: { value: 100 }, uSize: { value: new THREE.Vector2() } };
  const time = { value: 0 };
  const pass = (fragmentShader: string, uniforms: Record<string, THREE.IUniform>, more: THREE.ShaderMaterialParameters = {}) => new THREE.ShaderMaterial({ vertexShader: SCREEN_VERTEX, depthTest: false, depthWrite: false, toneMapped: false, fragmentShader: `precision highp int; varying vec2 vUv;\n${fragmentShader}`, uniforms, ...more });
  const DEPTH = /* glsl */`
    uniform highp sampler2D uDepth; uniform mat4 uUnproject; uniform vec2 uSize; uniform float uNear; uniform float uFar;
    float farOf(vec2 uv) { float z = texture2D(uDepth, uv).x; return uNear * uFar / (uFar - z * (uFar - uNear)); }
    vec3 viewAt(vec2 uv) { vec4 p = uUnproject * vec4(vec3(uv, texture2D(uDepth, uv).x) * 2. - 1., 1.); return p.xyz / p.w; }
    float dither(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(.06711056, .00583715)))); }`;

  // Occlusion: how much of the space over each point is covered by what is near it.
  const aoPass = pass(/* glsl */`${DEPTH} uniform mat4 uProject;
    void main() {
      float z = texture2D(uDepth, vUv).x; if (z >= 1.) { gl_FragColor = vec4(1.); return; }
      vec3 p = viewAt(vUv); vec2 e = 1. / uSize;
      vec3 l = p - viewAt(vUv - vec2(e.x, 0.)), r = viewAt(vUv + vec2(e.x, 0.)) - p, d = p - viewAt(vUv - vec2(0., e.y)), u = viewAt(vUv + vec2(0., e.y)) - p;
      vec3 n = normalize(cross(abs(l.z) < abs(r.z) ? l : r, abs(d.z) < abs(u.z) ? d : u));
      float reach = .75; float size = min(.12, reach * uProject[1][1] * .5 / -p.z); float turn = dither(gl_FragCoord.xy) * 6.28318; float sum = 0.;
      for (int i = 0; i < SAMPLES; i++) {
        float k = (float(i) + .5) / float(SAMPLES); float a = turn + float(i) * 2.39996;
        vec3 v = viewAt(vUv + vec2(cos(a) * uSize.y / uSize.x, sin(a)) * k * size) - p; float far = dot(v, v);
        sum += max(0., dot(v, n) / sqrt(far + 1e-4) - .12) * max(0., 1. - far / (reach * reach));
      }
      gl_FragColor = vec4(mix(clamp(1. - sum * 2.6 / float(SAMPLES), 0., 1.), 1., smoothstep(40., 90., -p.z)));
    }`, eye, { defines: { SAMPLES: Math.max(1, quality.ao) } });

  // Light beams and banks of mist: each ray asks, step by step, what the air holds until something solid stops it.
  const airPass = volume && quality.volume > 0 ? pass(/* glsl */`${DEPTH} uniform mat4 uWorld; uniform float uTime; uniform vec3 uSun; ${READY}
    float fbm3(vec3 p) { return noise3(p) * .6 + noise3(p * 2.3 + 4.) * .28 + noise3(p * 5.1) * .12; }
    ${volume.code}
    void main() {
      vec3 v = viewAt(vUv); float far = min(length(v), ${volume.far.toFixed(1)}); vec3 dir = normalize(mat3(uWorld) * v); vec3 from = uWorld[3].xyz;
      float s = far / float(STEPS); float t = s * dither(gl_FragCoord.xy); vec3 lit = vec3(0.); float left = 1.;
      for (int i = 0; i < STEPS; i++, t += s) { vec4 m = medium(from + dir * t, dir); lit += m.rgb * left * s; left *= exp(-m.a * s); }
      gl_FragColor = vec4(lit, left);
    }`, { ...eye, uTime: time, uSun: { value: sun }, ...bake.noise, ...volume.uniforms }, { defines: { STEPS: quality.volume } }) : null;

  // Rays of the sun: the bright sky near it, smeared away from it wherever nothing stands in between.
  const raysPass = pass(/* glsl */`uniform sampler2D uScene; uniform highp sampler2D uDepth; uniform vec2 uAt; uniform float uAspect;
    float dither(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(.06711056, .00583715)))); }
    void main() {
      vec2 d = (uAt - vUv) / 20.; vec2 p = vUv + d * dither(gl_FragCoord.xy); float sum = 0., k = 1.;
      for (int i = 0; i < 20; i++) { vec2 o = (p - uAt) * vec2(uAspect, 1.); sum += step(1., texture2D(uDepth, clamp(p, 0., 1.)).x) * exp(-dot(o, o) * 14.) * k; k *= .955; p += d; }
      gl_FragColor = vec4(sum / 20.);
    }`, { uScene: { value: scene.texture }, uDepth: eye.uDepth, uAt: { value: new THREE.Vector2() }, uAspect: { value: 1 } });

  const down = pass(/* glsl */`uniform sampler2D uFrom; uniform vec2 uStep; uniform float uGlow;
    vec3 at(vec2 o) { vec3 c = min(texture2D(uFrom, vUv + o * uStep).rgb, vec3(24.)); if (uGlow <= 0.) return c; float b = max(c.r, max(c.g, c.b)); return c * smoothstep(uGlow, uGlow * 2., b) / (1. + b * .12); }
    void main() { gl_FragColor = vec4(at(vec2(0.)) * .5 + (at(vec2(1., 1.)) + at(vec2(-1., 1.)) + at(vec2(1., -1.)) + at(vec2(-1., -1.))) * .125, 1.); }`,
  { uFrom: { value: null }, uStep: { value: new THREE.Vector2() }, uGlow: { value: 0 } });
  const up = pass(/* glsl */`uniform sampler2D uFrom; uniform sampler2D uBase; uniform vec2 uStep;
    vec3 at(vec2 o) { return texture2D(uFrom, vUv + o * uStep).rgb; }
    void main() { gl_FragColor = vec4(texture2D(uBase, vUv).rgb + (at(vec2(-2., 0.)) + at(vec2(2., 0.)) + at(vec2(0., 2.)) + at(vec2(0., -2.)) + 2. * (at(vec2(1., 1.)) + at(vec2(-1., 1.)) + at(vec2(1., -1.)) + at(vec2(-1., -1.)))) / 12. * .85, 1.); }`,
  { uFrom: { value: null }, uBase: { value: null }, uStep: { value: new THREE.Vector2() } });

  // Depth of field. What is inside `keep` is never touched, and does not leak into what is out of focus around it.
  const FOCUS = /* glsl */`uniform vec3 uFocus;
    float blurAt(float far) { return uFocus.z * smoothstep(uFocus.y, uFocus.y * 2. + .001, abs(far - uFocus.x)); }
    vec3 focused(vec3 color, vec2 uv, float far) {
      float r = blurAt(far); if (r < .0004) return color;
      float turn = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715)))) * 6.28318, n = 1.; vec3 sum = min(color, vec3(24.));
      for (int i = 0; i < 16; i++) {
        float a = turn + float(i) * 2.39996; vec2 p = uv + vec2(cos(a) * uSize.y / uSize.x, sin(a)) * sqrt((float(i) + .5) / 16.) * r;
        float w = smoothstep(0., .6, blurAt(farOf(p)) / r); sum += min(texture2D(uScene, p).rgb, vec3(24.)) * w; n += w;
      }
      return sum / n;
    }`;
  const last = pass(/* glsl */`
    uniform sampler2D uScene, uAo, uAir, uRays, uBloom; uniform highp sampler2D uDepth; uniform vec3 uOn; uniform vec2 uSize; uniform float uTime, uBloomPower, uHeat, uSpeed, uSaturation, uContrast, uFar, uNear; uniform vec3 uRayColor, uDark, uLight;
    float farOf(vec2 uv) { float z = texture2D(uDepth, uv).x; return uNear * uFar / (uFar - z * (uFar - uNear)); }
    ${FOCUS}
    void main() {
      vec2 uv = vUv; float far = farOf(uv);
      if (uHeat > 0.) uv += vec2(sin(uv.y * 190. + uTime * 7.) + sin(uv.y * 83. - uTime * 4.6 + uv.x * 30.), .6 * sin(uv.x * 120. + uTime * 5.)) * uHeat * smoothstep(35., 190., far) * step(texture2D(uDepth, uv).x, .99999) * .0011;
      vec3 color = texture2D(uScene, uv).rgb;
      if (uFocus.z > 0.) color = focused(color, uv, far);
      vec2 out2 = uv - vec2(.5, .46);
      if (uSpeed > 0.) { // Going fast, the edges of the view stretch.
        float k = uSpeed * smoothstep(.12, .75, length(out2)) * .05; for (int i = 1; i < 6; i++) color += texture2D(uScene, uv - out2 * k * float(i)).rgb; color /= 6.;
      }
      if (uOn.x > 0.) { // Occlusion, smoothed only between points at the same distance.
        vec2 e = 1.5 / uSize; float sum = 0., n = 0.;
        for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) { vec2 p = uv + vec2(x, y) * e * 1.4; float w = 1. / (.02 * far + abs(farOf(p) - far) + .001); sum += texture2D(uAo, p).r * w; n += w; }
        color *= mix(1., sum / n, uOn.x);
      }
      if (uOn.y > 0.) { vec2 e = 2.4 / uSize; vec4 a = (texture2D(uAir, uv + e) + texture2D(uAir, uv - e) + texture2D(uAir, uv + vec2(e.x, -e.y)) + texture2D(uAir, uv + vec2(-e.x, e.y))) * .25; color = color * a.a + a.rgb; }
      if (uOn.z > 0.) color += texture2D(uRays, uv).r * uRayColor * uOn.z;
      color += texture2D(uBloom, uv).rgb * uBloomPower;
      float l = dot(color, vec3(.2126, .7152, .0722));
      color = max(vec3(0.), mix(vec3(l), color, uSaturation)); color *= mix(uDark, uLight, smoothstep(.02, .9, l));
      color = .18 * pow(color / .18, vec3(uContrast)); color *= 1. - dot(out2, out2) * .55;
      gl_FragColor = vec4(color, 1.);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
      gl_FragColor.rgb += (fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715)))) - .5) / 255.;
    }`, {
    uScene: { value: scene.texture }, uAo: { value: ao.texture }, uAir: { value: air.texture }, uRays: { value: rays.texture }, uBloom: { value: chain[0]![1].texture }, uDepth: eye.uDepth, uOn: { value: new THREE.Vector3() }, uSize: { value: new THREE.Vector2() },
    uTime: time, uBloomPower: { value: grade.bloom }, uHeat: { value: quality.tier === 'low' ? 0 : grade.heat }, uSpeed: { value: 0 }, uFocus: { value: new THREE.Vector3() }, uSaturation: { value: grade.saturation }, uContrast: { value: grade.contrast }, uFar: eye.uFar, uNear: eye.uNear,
    uRayColor: { value: new THREE.Vector3(sunColor.r, sunColor.g, sunColor.b).multiplyScalar(grade.rays) }, uDark: { value: new THREE.Vector3(...grade.dark) }, uLight: { value: new THREE.Vector3(...grade.light) },
  }, { toneMapped: true });

  const at = new THREE.Vector3();
  let [w, h] = [1, 1];
  let blurred = 0;
  // Only the ones that this device will use. The last one draws on the screen, which has other colors.
  early(renderer, bake.blank, ...[quality.ao && aoPass, airPass, quality.rays && raysPass, down, up].flatMap((m) => (m ? new THREE.Mesh(TRIANGLE, m) : [])));
  early(renderer, null, new THREE.Mesh(TRIANGLE, last));
  return {
    target: scene, time,
    /** From 0 to 1. */ set speed(v: number) { last.uniforms.uSpeed!.value = v; },
    /** Depth of field: sharp from `at - keep` to `at + keep` meters from the camera, and fully blurred at twice that. `blur` is a share of the height of the image; 0 turns it off. Never on Bajos. */
    focus(at: number, keep: number, blur: number) { blurred = quality.tier === 'low' ? 0 : blur; last.uniforms.uFocus!.value.set(at, keep, blurred); },
    size(width: number, height: number, scale: number) {
      [w, h] = [Math.max(2, Math.round(width * scale)), Math.max(2, Math.round(height * scale))];
      scene.setSize(w, h);
      const part = (n: number) => [Math.max(1, Math.round(w / n)), Math.max(1, Math.round(h / n))] as const;
      ao.setSize(...part(2)); air.setSize(...part(4)); rays.setSize(...part(4));
      chain.forEach(([a, b], i) => { a.setSize(...part(2 ** (i + 1))); b.setSize(...part(2 ** (i + 1))); });
      eye.uSize.value.set(ao.width, ao.height); last.uniforms.uSize!.value.set(w, h);
    },
    render(world: THREE.Scene, camera: THREE.PerspectiveCamera, shed: number) {
      renderer.setRenderTarget(scene);
      renderer.render(world, camera);
      const { calls, triangles } = renderer.info.render;
      eye.uUnproject.value.copy(camera.projectionMatrixInverse); eye.uProject.value.copy(camera.projectionMatrix); eye.uWorld.value.copy(camera.matrixWorld); eye.uNear.value = camera.near; eye.uFar.value = camera.far;
      const on = last.uniforms.uOn!.value as THREE.Vector3;
      on.set(quality.ao && shed < 2 ? 0.85 : 0, airPass && shed < 1 ? 1 : 0, 0);
      last.uniforms.uFocus!.value.z = shed < 2 ? blurred : 0;
      if (on.x) fill(renderer, aoPass, ao);
      if (on.y) fill(renderer, airPass!, air);
      // Only with the sun in front.
      at.copy(sun).transformDirection(camera.matrixWorldInverse);
      const front = quality.rays && shed < 2 && grade.rays > 0 ? THREE.MathUtils.smoothstep(-at.z, 0.35, 0.75) : 0;
      if (front > 0) {
        at.copy(sun).multiplyScalar(camera.far * 0.9).add(camera.position).project(camera);
        raysPass.uniforms.uAt!.value.set(at.x * 0.5 + 0.5, at.y * 0.5 + 0.5); raysPass.uniforms.uAspect!.value = w / h;
        on.z = front;
        fill(renderer, raysPass, rays);
      }
      const { uFrom, uStep, uGlow } = down.uniforms as Record<string, THREE.IUniform>;
      let from: THREE.WebGLRenderTarget = scene;
      for (const [i, [a]] of chain.entries()) { uFrom!.value = from.texture; uStep!.value.set(1 / a.width / 2, 1 / a.height / 2); uGlow!.value = i ? 0 : grade.glow; fill(renderer, down, a); from = a; }
      for (let i = LEVELS - 2; i >= 0; i--) { const [a, b] = chain[i]!; up.uniforms.uFrom!.value = from.texture; up.uniforms.uBase!.value = a.texture; up.uniforms.uStep!.value.set(0.5 / from.width, 0.5 / from.height); fill(renderer, up, b); from = b; }
      fill(renderer, last, null);
      return { calls, triangles };
    },
    dispose() { for (const t of all) { t.depthTexture?.dispose(); t.dispose(); } for (const m of [aoPass, airPass, raysPass, down, up, last]) m?.dispose(); },
  };
}
export type Pipeline = ReturnType<typeof pipeline>;
