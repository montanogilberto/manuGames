import * as THREE from 'three';
import { READY, type Baker } from './bake.ts';

/** `smoke` hides what is behind it, `spark` shines and stretches, `paper` flips as it falls. */
export type Kind = 'smoke' | 'spark' | 'paper';
const KINDS: Record<Kind, number> = { smoke: 0, spark: 1, paper: 2 };
export interface Puff {
  kind: Kind; at: [number, number, number]; /** Meters per second. */ go?: [number, number, number]; /** Adds this much in any direction. */ spread?: number;
  life: number; size: number; /** Size at the end, compared with the start. */ grow?: number; color: THREE.ColorRepresentation; /** More than 1 shines. */ power?: number; alpha?: number;
  /** Meters per second squared; positive falls. */ weight?: number; /** How fast the air stops it. */ drag?: number;
}

/**
 * The page only writes where each particle is born; the graphics card works out where it is now. They all live in one buffer that is
 * reused in circles, and are drawn in one go.
 */
export function particles(count: number, sunlight: THREE.Color, sky: THREE.Color, bake: Baker) {
  const quad = new THREE.PlaneGeometry(1, 1);
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.index = quad.index; geometry.setAttribute('position', quad.getAttribute('position'));
  geometry.instanceCount = count;
  const make = (name: string) => { const a = new THREE.InstancedBufferAttribute(new Float32Array(count * 4), 4); a.setUsage(THREE.DynamicDrawUsage); geometry.setAttribute(name, a); return a; };
  const [born, go, look, tint] = [make('aBorn'), make('aGo'), make('aLook'), make('aTint')];
  for (let i = 0; i < count; i++) born.setW(i, -1e6);
  const uTime = { value: 0 };
  const material = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    uniforms: { ...bake.noise, uTime, uLight: { value: new THREE.Vector3(sunlight.r, sunlight.g, sunlight.b) }, uSky: { value: new THREE.Vector3(sky.r, sky.g, sky.b) } },
    vertexShader: /* glsl */`
      attribute vec4 aBorn, aGo, aLook, aTint; uniform float uTime; varying vec2 vAt; varying vec4 vTint; varying float vKind, vAge, vSeed, vHigh;
      void main() {
        float t = uTime - aBorn.w; float age = t / aGo.w; float kind = floor(aLook.w); float seed = fract(aLook.w) * 1.0001;
        if (age < 0. || age >= 1.) { gl_Position = vec4(2., 2., 2., 1.); return; }
        float grow = fract(aLook.y) * 8.; float weight = aLook.z; float drag = floor(aLook.y) * .25;
        float run = drag > .01 ? (1. - exp(-drag * t)) / drag : t;
        vec3 p = aBorn.xyz + aGo.xyz * run; vec3 v = aGo.xyz * exp(-drag * t);
        float fall = kind > 1.5 ? min(t, 1.) * .5 * t : .5 * t * t; p.y -= weight * fall; v.y -= weight * t;
        // On touching the ground they bounce a little, or lie down.
        if (p.y < .04) { p.y = kind == 1. ? .04 + (.04 - p.y) * .25 : kind > 1.5 ? .04 : .04; v.y = abs(v.y) * .3; }
        float size = aLook.x * mix(1., grow, kind == 0. ? sqrt(age) : age);
        vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]); vec3 up = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
        vec2 q = position.xy; vAt = q * 2.;
        if (kind == 1.) { vec3 eye = normalize(cameraPosition - p); vec3 along = normalize(v + 1e-4); vec3 side = normalize(cross(along, eye)); p += along * q.y * (size + length(v) * .035) + side * q.x * size; }
        else {
          float a = seed * 6.283 + t * (kind == 0. ? (seed - .5) * 1.6 : 7. * (seed + .3)); q = mat2(cos(a), sin(a), -sin(a), cos(a)) * q;
          if (kind > 1.5) { q.y *= cos(t * (6. + seed * 7.)); p.xz += vec2(sin(t * 2.1 + seed * 40.), cos(t * 1.7 + seed * 30.)) * .5 * min(1., t); }
          p += (right * q.x + up * q.y) * size;
        }
        vTint = aTint; vKind = kind; vAge = age; vSeed = seed; vHigh = p.y; gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.);
      }`,
    fragmentShader: /* glsl */`
      precision highp int; uniform vec3 uLight, uSky; varying vec2 vAt; varying vec4 vTint; varying float vKind, vAge, vSeed, vHigh; ${READY}
      void main() {
        float r = length(vAt); vec3 color = vTint.rgb; float a = vTint.a; float solid = 1.;
        if (vKind < .5) {
          float n = cloudy(vAt * .21 + vSeed * 11.) * .65 + cloudy2(vAt * .5 + vSeed * 7. + vAge * .1) * .35;
          // It fades where it meets the ground, so no edge shows.
          a *= smoothstep(1., .25, r + (n - .5) * .9) * (1. - vAge) * smoothstep(0., .08, vAge) * smoothstep(0., .55, vHigh);
          color *= uSky + uLight * (.28 + .3 * n + .16 * vAt.y);
        } else if (vKind < 1.5) { float k = smoothstep(1., 0., abs(vAt.x)) * smoothstep(1., .3, abs(vAt.y)); a *= k * k * (1. - vAge * vAge); solid = 0.; }
        else { a *= smoothstep(1., .85, vAge); color *= uSky + uLight * .32; }
        if (a < .004) discard;
        gl_FragColor = vec4(color * a, a * solid);
      }`,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false; mesh.renderOrder = 5;
  const color = new THREE.Color();
  let next = 0;
  let [from, to] = [Infinity, -1];
  return {
    mesh, uTime,
    puff({ kind, at, go: v = [0, 0, 0], spread = 0, life, size, grow = 1, color: c, power = 1, alpha = 1, weight = 0, drag = 0 }: Puff, times = 1): void {
      color.set(c);
      for (let n = 0; n < times; n++) {
        const i = next;
        next = (next + 1) % count;
        const any = () => (Math.random() - 0.5) * 2 * spread;
        born.setXYZW(i, ...at, uTime.value);
        go.setXYZW(i, v[0] + any(), v[1] + any(), v[2] + any(), life * (0.7 + Math.random() * 0.6));
        // Two small numbers travel together: drag in quarters, and growth in eighths.
        look.setXYZW(i, size * (0.7 + Math.random() * 0.6), Math.floor(drag * 4) + Math.min(0.99, grow / 8), weight, KINDS[kind] + Math.random() * 0.99);
        tint.setXYZW(i, color.r * power, color.g * power, color.b * power, alpha);
        from = Math.min(from, i); to = Math.max(to, i);
      }
    },
    /** Sends only what changed to the graphics card. */
    flush(now: number): void {
      uTime.value = now;
      if (to < 0) return;
      for (const a of [born, go, look, tint]) { a.clearUpdateRanges(); a.addUpdateRange(from * 4, (to - from + 1) * 4); a.needsUpdate = true; }
      [from, to] = [Infinity, -1];
    },
  };
}
export type Particles = ReturnType<typeof particles>;

/** Snow, sand or dust that is always around the camera. It needs nothing from the page but the time. */
export function drift({ count, color, size, wind, box, alpha, streak = 0 }: { count: number; color: THREE.Color; size: number; wind: [number, number, number]; box: [number, number, number]; alpha: number; /** Stretches it with the wind. */ streak?: number }, uTime: THREE.IUniform<number>): THREE.Mesh {
  const quad = new THREE.PlaneGeometry(1, 1);
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.index = quad.index; geometry.setAttribute('position', quad.getAttribute('position'));
  geometry.setAttribute('aSeed', new THREE.InstancedBufferAttribute(Float32Array.from({ length: count * 4 }, () => Math.random()), 4));
  geometry.instanceCount = count;
  const mesh = new THREE.Mesh(geometry, new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, uniforms: { uTime, uColor: { value: new THREE.Vector3(color.r, color.g, color.b) }, uWind: { value: new THREE.Vector3(...wind) }, uBox: { value: new THREE.Vector3(...box) }, uLook: { value: new THREE.Vector3(size, alpha, streak) } },
    vertexShader: /* glsl */`attribute vec4 aSeed; uniform float uTime; uniform vec3 uWind, uBox, uLook; varying vec2 vAt; varying float vA;
      void main() {
        vec3 p = aSeed.xyz * uBox + uWind * uTime * (.7 + aSeed.w * .6) + vec3(sin(uTime * .9 + aSeed.w * 40.), 0., cos(uTime * .7 + aSeed.w * 60.)) * .7;
        p = mod(p - cameraPosition, uBox) - uBox * .5; float far = length(p); p += cameraPosition;
        vec3 along = normalize(uWind), eye = normalize(cameraPosition - p), side = normalize(cross(along, eye)), up = uLook.z > 0. ? along : normalize(cross(eye, side)); float s = uLook.x * (.5 + aSeed.w);
        vAt = position.xy * 2.; vA = uLook.y * smoothstep(1., 3., far) * smoothstep(uBox.x * .5, uBox.x * .3, far) * step(0., p.y);
        gl_Position = projectionMatrix * viewMatrix * vec4(p + side * position.x * s + up * position.y * s * (1. + uLook.z), 1.);
      }`,
    fragmentShader: 'uniform vec3 uColor; varying vec2 vAt; varying float vA; void main() { float a = smoothstep(1., .2, length(vAt)) * vA; if (a < .004) discard; gl_FragColor = vec4(uColor, a); }',
  }));
  mesh.frustumCulled = false; mesh.renderOrder = 4;
  return mesh;
}
