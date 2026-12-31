import * as THREE from 'three';
import { BALL_R, FIELD, TALL } from '../../shared/arcade/gol.ts';
import { cloth, weave } from './gfx/cloth.ts';
import type { Tier } from './gfx/quality.ts';

/** The net of one goal, in the space of the goal: +X goes in, and the line of the goal is at 0. It is real cloth: the ball stretches it and it swings back. */
export function goalNet(tier: Tier, time: THREE.IUniform<number>) {
  const { goal: half, deep } = FIELD;
  const [across, up, over] = tier === 'low' ? [16, 6, 3] : [28, 11, 5];
  const w = weave();
  const slope = Math.hypot(TALL, deep * 0.4);
  const roof = deep * 0.6;
  // The back and the roof are one piece. The sides are tied to the bars all around, so they do not need to be sewn to it.
  w.sheet(across, up, (u, v) => [deep - deep * 0.4 * v, TALL * v, (u * 2 - 1) * half], (u, v) => [u * half * 2, v * slope]);
  w.sheet(across, over, (u, v) => [roof * (1 - v), TALL, (u * 2 - 1) * half], (u, v) => [u * half * 2, slope + v * roof]);
  const sides = w.points.length / 3;
  for (const s of [-1, 1]) w.sheet(tier === 'low' ? 5 : 8, up, (u, v) => [(deep - deep * 0.4 * v) * u, TALL * v, s * (half + 0.004)], (u, v) => [(deep - deep * 0.4 * v) * u, v * TALL]);
  const body = cloth(w.points, w.links, {
    slack: 1.045, drag: 1.3, rounds: 3, floor: 0.01,
    pinned: (x, y, z, i) => x < 0.01 || y < 0.01 || (i < sides ? Math.abs(z) > half - 0.01 : y > TALL - 0.01 || x > deep - (deep * 0.4 * y) / TALL - 0.01),
  });
  // It arrives already hanging.
  for (let i = 0; i < 40; i++) body.step(1 / 60);
  const g = new THREE.BufferGeometry();
  const at = new THREE.BufferAttribute(body.at, 3).setUsage(THREE.DynamicDrawUsage);
  g.setAttribute('position', at); g.setAttribute('uv', new THREE.Float32BufferAttribute(w.uv, 2)); g.setIndex(w.index);
  const mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
    side: THREE.DoubleSide, transparent: true, depthWrite: false, uniforms: { uTime: time },
    // While the cloth sleeps, the air still moves it a little; that is only for the eyes.
    vertexShader: 'uniform float uTime; varying vec2 vAt; varying vec3 vEye; void main() { vec3 q = position; q.x += .018 * sin(uTime * 1.4 + q.z * 1.7 + q.y) * smoothstep(0., .5, q.x) * smoothstep(0., .5, q.y); vAt = uv; vec4 e = modelViewMatrix * vec4(q, 1.); vEye = e.xyz; gl_Position = projectionMatrix * e; }',
    fragmentShader: /* glsl */`varying vec2 vAt; varying vec3 vEye;
      void main() {
        vec2 p = vAt / .17; p = vec2(p.x + p.y, p.x - p.y) * .7071; vec2 w = fwidth(p); vec2 g = abs(fract(p) - .5); vec2 l = smoothstep(.5 - .07 - w, vec2(.5 - .07) + w * .2, g);
        float a = max(l.x, l.y); a = mix(a, .22, smoothstep(.35, 1.1, max(w.x, w.y)));
        // The folds show because each one faces the lamps in its own way.
        vec3 n = normalize(cross(dFdx(vEye), dFdy(vEye))); float lit = .62 + .62 * abs(dot(n, normalize(mat3(viewMatrix) * vec3(.35, .8, .5))));
        gl_FragColor = vec4(vec3(1.15 * lit), a * .82);
      }`,
  }));
  mesh.renderOrder = 3; mesh.frustumCulled = false;
  return {
    mesh, cloth: body,
    /** `x`, `y`, `z` of the ball in the space of the goal. */
    move(dt: number, x: number, y: number, z: number): void {
      const near = x > -0.2 && x < deep + 1.5 && Math.abs(z) < half + 1 && y < TALL + 0.6;
      body.ball(x, y, z, near ? BALL_R + 0.03 : 0);
      if (body.step(dt)) at.needsUpdate = true;
    },
  };
}
