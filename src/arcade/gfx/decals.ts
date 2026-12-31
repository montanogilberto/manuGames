import * as THREE from 'three';

/**
 * Marks on the ground: of tires, of shoes, of something that was spilled. Each kind is one draw, in one buffer that is reused in circles, and they fade by
 * themselves on the graphics card: the page only writes a mark when it is born.
 *
 * ```ts
 * const steps = decals({ shape: 'foot', count: 200, life: 12 }, stage.time);
 * scene.add(steps.mesh);
 * steps.put(x, y, z, angle, width, long, 0.6, 0x2a1c10);   // one mark
 * const tires = decals({ shape: 'tread', count: 400, life: 9 }, stage.time);
 * tires.trail(0, x, y, z, 0.34, 0.5);                      // goes on from where trail 0 was
 * tires.lift(0);                                           // that tire is in the air
 * steps.flush();                                           // each frame, once, before drawing
 * ```
 */
export type Mark = /** A line, dark at the center. */ 'skid' | /** A tire with its blocks, for soft ground. */ 'tread' | /** The sole of a shoe. */ 'foot' | /** Something spilled: round and uneven. */ 'stain';
const SHAPES: Record<Mark, string> = {
  skid: 'float n = .75 + .25 * sin(vAt.x * 17.); a = smoothstep(1., .62, abs(vAt.x)) * n;',
  tread: `float bars = smoothstep(.15, .5, abs(fract(vRun * 2.6 + abs(vAt.x) * .55) - .5) * 2.); float edge = smoothstep(1., .78, abs(vAt.x));
    a = edge * (.45 + .55 * bars * smoothstep(.08, .2, abs(vAt.x)));`,
  foot: `vec2 p = vAt; p.x *= 1. + .18 * p.y; float sole = smoothstep(1., .86, length(vec2(p.x * 1.15, (p.y - .32) / .66))); float heel = smoothstep(1., .82, length(vec2(p.x * 1.4, (p.y + .68) / .3)));
    a = max(sole, heel) * (.6 + .4 * step(.35, fract(p.y * 4.5)));`,
  stain: `float t = atan(vAt.y, vAt.x); float r = length(vAt) * (1.12 + .13 * sin(t * 3. + vSeed * 30.) + .08 * sin(t * 7. - vSeed * 50.) + .05 * sin(t * 13. + vSeed * 90.)); a = smoothstep(1., .8, r) * (.72 + .28 * smoothstep(.35, .95, r));`,
};
export interface DecalOptions { shape: Mark; /** Most marks at once; the oldest goes first. */ count: number; /** Seconds until each is gone. */ life: number; /** Meters over the ground, so that they do not blink. */ lift?: number }

/** `time` in seconds, the same uniform that the rest of the scene uses (`stage.time`). */
export function decals({ shape, count, life, lift = 0.018 }: DecalOptions, time: THREE.IUniform<number>) {
  const g = new THREE.InstancedBufferGeometry();
  const plane = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  g.index = plane.index; g.setAttribute('position', plane.getAttribute('position'));
  // Without marks there is nothing to draw.
  g.instanceCount = 0;
  const make = (name: string) => { const a = new THREE.InstancedBufferAttribute(new Float32Array(count * 4), 4).setUsage(THREE.DynamicDrawUsage); g.setAttribute(name, a); return a; };
  /** Where; its angle, width, length and dark; its color and when it was born. */
  const [where, size, tint] = [make('aWhere'), make('aSize'), make('aTint')];
  const mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, uniforms: { uTime: time },
    vertexShader: /* glsl */`attribute vec4 aWhere, aSize, aTint; uniform float uTime; varying float vA, vSeed, vRun; varying vec2 vAt; varying vec3 vColor;
      void main() {
        float age = (uTime - aTint.w) / ${life.toFixed(2)}; vA = aSize.w * smoothstep(1., .45, age); if (vA <= .002) { gl_Position = vec4(2., 2., 2., 1.); return; }
        vAt = vec2(position.x, position.z) * 2.; vSeed = fract(aWhere.w * .137); vRun = aWhere.w + position.z * aSize.z; vColor = aTint.rgb;
        vec3 p = position * vec3(aSize.y, 1., aSize.z); float s = sin(aSize.x), c = cos(aSize.x);
        gl_Position = projectionMatrix * viewMatrix * vec4(p.x * c + p.z * s + aWhere.x, aWhere.y + ${lift.toFixed(3)}, p.z * c - p.x * s + aWhere.z, 1.);
      }`,
    fragmentShader: `varying float vA, vSeed, vRun; varying vec2 vAt; varying vec3 vColor; void main() { float a = 0.; ${SHAPES[shape]} a *= vA; if (a < .004) discard; gl_FragColor = vec4(vColor, a); }`,
  }));
  mesh.frustumCulled = false; mesh.renderOrder = 1;
  const color = new THREE.Color(0x050505);
  let next = 0;
  let [from, to] = [Infinity, -1];
  /** Where each trail was, and how far it has gone. */
  const trails: { x: number; z: number; run: number; on: boolean }[] = [];
  const put = (x: number, y: number, z: number, angle: number, width: number, long: number, dark: number, tone: THREE.ColorRepresentation = 0x050505, run = next * 7.31) => {
    color.set(tone);
    where.setXYZW(next, x, y, z, run); size.setXYZW(next, angle, width, long, dark); tint.setXYZW(next, color.r, color.g, color.b, time.value);
    from = Math.min(from, next); to = Math.max(to, next);
    next = (next + 1) % count;
    g.instanceCount = Math.max(g.instanceCount, to + 1);
  };
  return {
    mesh, put,
    /** Goes on from where this trail was. `dark` from 0 to 1. Short steps are saved until they are worth a mark. */
    trail(id: number, x: number, y: number, z: number, width: number, dark: number, tone?: THREE.ColorRepresentation, step = 0.35): void {
      const t = (trails[id] ??= { x, z, run: 0, on: false });
      if (!t.on) { t.x = x; t.z = z; t.on = true; return; }
      const far = Math.hypot(x - t.x, z - t.z);
      if (far < step) return;
      t.run += far;
      // A jump is somebody who was put in another place.
      if (far < 4) put((x + t.x) / 2, y, (z + t.z) / 2, Math.atan2(x - t.x, z - t.z), width, far * 1.015, dark, tone, t.run - far / 2);
      t.x = x; t.z = z;
    },
    lift(id: number): void { const t = trails[id]; if (t) t.on = false; },
    /** Sends to the graphics card only what is new. */
    flush(): void {
      if (to < 0) return;
      for (const a of [where, size, tint]) { a.clearUpdateRanges(); a.addUpdateRange(from * 4, (to - from + 1) * 4); a.needsUpdate = true; }
      from = Infinity; to = -1;
    },
    dispose(): void { g.dispose(); mesh.material.dispose(); },
  };
}
export type Decals = ReturnType<typeof decals>;
