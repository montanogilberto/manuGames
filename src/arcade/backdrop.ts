import * as THREE from 'three';
import { fbm, noise, randomOf, smooth } from '../../shared/arcade/land.ts';
import type { Surface } from './gfx/bake.ts';
import { drift } from './gfx/particles.ts';
import type { Volume } from './gfx/post.ts';
import { stone } from './gfx/shapes.ts';
import { CAUSTICS, crystal, lapped, openSea } from './gfx/water.ts';
import { CALM, createStage, type Setting, type Stage } from './scene.ts';

/** A calm lagoon before sunset, behind the panels of the games that are not 3D. Only decoration: it draws at half the speed, and gives way when the device is slow. */

/** Mist that sleeps on the water. */
const mist: Volume = { far: 130, code: /* glsl */`
  vec4 medium(vec3 p, vec3 dir) {
    float high = exp(-max(0., p.y) * .42) * smoothstep(8., 34., length(p.xz - vec2(0., 12.))); if (high < .01) return vec4(0.);
    float d = smoothstep(.42, .75, fbm3(p * vec3(.05, .16, .05) - vec3(.05, 0., .02) * uTime)) * high * .03;
    float mu = max(0., dot(dir, uSun)); return vec4(vec3(.95, .74, .62) * (.35 + 1.3 * mu * mu * mu * mu) * d, d);
  }` };
const SETTING: Setting = {
  weather: { height: 9, turn: 196, haze: 1.1, power: 0.2, clouds: 0.44, fog: 0.0019, thin: 0.02, ground: 0x2f5f66 },
  grade: { exposure: 0.92, saturation: 1.12, contrast: 1.02, dark: [0.92, 0.99, 1.1], light: [1.04, 1, 0.95], bloom: 0.1, glow: 2.4, rays: 0.4, heat: 0 },
  ambient: 1.4, volume: () => mist, surfaces: ['rock', 'sand', 'water'], near: 0.3, far: 1500,
};

/** Low sand islands far away, and a shallow bottom near. */
const bottom = (x: number, z: number) => {
  const far = Math.hypot(x, z);
  const isles = Math.max(0, fbm(x / 95 + 4, z / 95, 3, 71) - 0.02) * 70 * smooth(110, 210, far) * smooth(560, 380, far);
  return -2.6 + noise(x / 15, z / 15, 72) * 0.9 - smooth(25, 90, far) * 4 + isles;
};
/** A surface painted from three sides, so that no shape stretches it. Under the water the light dances and the red is lost. */
function painted(stage: Stage, name: Surface, tint: string, scale: number): THREE.MeshStandardMaterial {
  const { map, normal, orm } = stage.bake.surface(name);
  const m = new THREE.MeshStandardMaterial({ roughness: 1 });
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, { uTime: stage.time, aMap: { value: map }, aNormal: { value: normal }, aOrm: { value: orm } });
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vAt; varying vec3 vUp;').replace('#include <project_vertex>', '#include <project_vertex>\nvAt = (modelMatrix * vec4(transformed, 1.)).xyz; vUp = mat3(modelMatrix) * normal;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vAt; varying vec3 vUp; uniform float uTime; uniform sampler2D aMap, aNormal, aOrm; float glow(vec2 p); vec3 paintNormal; float paintRough;`)
      .replace('#include <map_fragment>', /* glsl */`
        vec3 up = normalize(vUp); vec3 w = pow(abs(up), vec3(4.)); w /= w.x + w.y + w.z; vec3 q = vAt * ${scale.toFixed(3)};
        vec3 paint = (texture2D(aMap, q.zy).rgb * w.x + texture2D(aMap, q.xz).rgb * w.y + texture2D(aMap, q.xy).rgb * w.z) * ${tint};
        vec2 nx = texture2D(aNormal, q.zy).xy * 2. - 1., ny = texture2D(aNormal, q.xz).xy * 2. - 1., nz = texture2D(aNormal, q.xy).xy * 2. - 1.;
        paintNormal = normalize(up + vec3(0., nx.y, nx.x) * w.x + vec3(ny.x, 0., ny.y) * w.y + vec3(nz.x, nz.y, 0.) * w.z);
        paintRough = dot(vec3(texture2D(aOrm, q.zy).g, texture2D(aOrm, q.xz).g, texture2D(aOrm, q.xy).g), w);
        float wet = smoothstep(.7, .05, vAt.y); paint *= 1. - wet * .45; paintRough = mix(paintRough, .2, wet);
        if (vAt.y < 0.) paint *= exp(vAt.y * vec3(.34, .07, .045)) * (1. + glow(vAt.xz) * 3.2 * smoothstep(0., -.5, vAt.y) * exp(vAt.y * .25));
        diffuseColor.rgb *= paint;`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = paintRough;')
      .replace('#include <normal_fragment_maps>', 'normal = normalize((viewMatrix * vec4(paintNormal, 0.)).xyz);')
      // After everything else, because `lapped` also brings the caustics.
      .replace('void main() {', `${name === 'rock' ? '' : CAUSTICS} float glow(vec2 p) { return caustics(mod(p * .75, 6.28318) - 250., uTime * .55 + 23.); }\nvoid main() {`);
  };
  return m;
}
function ground(stage: Stage): THREE.Mesh {
  const [rings, sides] = stage.quality.tier === 'low' ? [40, 60] : [70, 110];
  const [p, index]: [number[], number[]] = [[], []];
  for (let j = 0; j <= rings; j++) for (let i = 0; i <= sides; i++) {
    const r = 620 * (j / rings) ** 2; const a = (i / sides) * Math.PI * 2;
    const [x, z] = [Math.cos(a) * r, Math.sin(a) * r];
    p.push(x, bottom(x, z), z);
    if (i < sides && j < rings) { const k = j * (sides + 1) + i; index.push(k, k + 1, k + sides + 1, k + 1, k + sides + 2, k + sides + 1); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setIndex(index); g.computeVertexNormals();
  return new THREE.Mesh(g, painted(stage, 'sand', 'vec3(1.05, 1.02, .95)', 0.16));
}

const EVERY = 1000 / 30;
const TOUCH = matchMedia('(pointer: coarse)').matches;
/** Runs in a worker: see `backdropPage.ts`. `report` gets how it is running. */
export function lagoon(w: number, h: number, report: ((text: string) => void) | null) {
  const stage = createStage({ clientWidth: w, clientHeight: h, prepend() { /* it is already in the page */ } } as unknown as HTMLElement, SETTING);
  const { scene, camera, renderer, post, sparks, sky, time, quality } = stage;
  // On a phone the game comes first.
  let shed = TOUCH ? 2 : 0;
  let scale = TOUCH ? 0.8 : 1;
  if (TOUCH) { stage.sun.castShadow = false; renderer.shadowMap.enabled = false; }
  const fit = () => {
    if (!w || !h) return;
    // Behind panels and a little out of focus, more points would not be noticed.
    renderer.setPixelRatio(1); renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); post.size(w, h, scale);
    // Everything of interest stands at the sides, where the panels leave room.
    const side = Math.tan(((camera.fov / 2) * Math.PI) / 180) * camera.aspect;
    for (const [i, g] of groups.entries()) { const far = 17 + (i > 1 ? 13 : 0); g.position.set((i % 2 ? 1 : -1) * Math.max(2.4, side * far * (i > 1 ? 0.62 : 0.84)), 0, 13 - far); }
  };
  scene.add(ground(stage), openSea(stage, { reach: 1300, power: SETTING.weather.power, tall: 0.5, bottom }));

  const rock = lapped(painted(stage, 'rock', 'vec3(1.05, .96, .9)', 0.3), stage, 0, 2.2, 0.35);
  const rand = randomOf(17);
  const jewels: ReturnType<typeof crystal>[] = [];
  const groups = [0, 1, 2, 3].map((i) => {
    const g = new THREE.Group();
    for (let k = 0; k < 4; k++) {
      const size = (k ? 0.5 + rand() * 0.7 : 1.7) * (i > 1 ? 1.5 : 1);
      const m = new THREE.Mesh(stone([size, size * (k ? 0.8 : 1.25), size], TOUCH ? 3 : 5, 80 + i * 4 + k, 0.8), rock);
      m.position.set(k ? (rand() - 0.5) * 5 : 0, k ? -0.15 : 0.1, k ? (rand() - 0.3) * 3.4 : 0); m.rotation.y = rand() * 6; m.castShadow = m.receiveShadow = true;
      g.add(m);
    }
    if (i < 2 || !TOUCH) {
      const c = crystal(stage, { size: i > 1 ? 0.75 : 0.5, high: i > 1 ? 4.3 : 3.1, color: [0x7fe3ff, 0xffb3d9, 0xb9a4ff, 0x9dffd0][i]! });
      c.g.position.set(i % 2 ? -0.9 : 0.9, 0.15, 1.3); g.add(c.g); jewels.push(c);
    }
    scene.add(g);
    return g;
  });
  scene.add(drift({ count: TOUCH ? 90 : Math.round(420 * quality.detail), color: sky.light.clone().multiplyScalar(1.5), size: 0.055, wind: [0.35, 0.12, 0.2], box: [34, 14, 34], alpha: 0.7 }, time));

  camera.fov = 50; fit();
  let [last, frames, spent, bad, still] = [0, 0, 0, 0, false];
  time.value = 14;
  function draw() {
    const t = time.value;
    camera.position.set(Math.sin(t * 0.05) * 0.9, 3 + Math.sin(t * 0.21) * 0.12, 13); camera.lookAt(Math.sin(t * 0.05) * 2.2, 2.7, -20);
    for (const j of jewels) j.move(t * 1000);
    sparks.flush(t); post.time.value = t; renderer.info.reset();
    return post.render(scene, camera, shed);
  }
  const frame = (now: number) => {
    if (now - last < EVERY - 3) return;
    const gap = now - last;
    last = now; time.value += Math.min(0.1, gap / 1000);
    const { calls, triangles } = draw();
    // A long wait is a tab that was hidden.
    if (gap > 400) return;
    frames++; spent += gap;
    if (spent < 2000) return;
    const mean = spent / frames;
    report?.(`fondo · ${quality.tier} · ${Math.round(1000 / mean)} fps · ${Math.round(scale * 100)}% −${shed} · ${post.target.width}×${post.target.height} · ${calls} dibujos · ${Math.round(triangles / 1000)}k triángulos`);
    frames = spent = 0;
    // The first seconds are for compiling.
    if (mean < 42 || time.value < 18) { bad = 0; return; }
    // Slow: it takes less and less, and in the end it stays as a picture, so that the game never waits for it.
    if (scale > 0.6) { scale = 0.6; fit(); } else if (shed < 2) shed++; else if (++bad > 2) { still = true; renderer.setAnimationLoop(null); }
  };
  const run = () => { if (!closed && !still && !CALM && ready) { last = performance.now(); renderer.setAnimationLoop(document.hidden ? null : frame); } };
  document.addEventListener('visibilitychange', run);
  let [closed, ready] = [false, false];
  const shown = new Promise<void>((done) => {
    renderer.setRenderTarget(post.target);
    const compiled = renderer.compileAsync(scene, camera);
    renderer.setRenderTarget(null);
    void Promise.race([compiled, new Promise((late) => setTimeout(late, 6000))]).then(() => { if (closed) return; ready = true; draw(); run(); done(); });
  });
  return {
    shown, lost: stage.lost,
    resize(width: number, height: number) { [w, h] = [width, height]; fit(); if (ready && (CALM || still)) draw(); },
    /** Light and paper from both sides. `power` from 1. */
    cheer(power: number) {
      if (!ready || still || CALM || document.hidden) return;
      const many = Math.min(3, power) * (quality.tier === 'low' || TOUCH ? 0.4 : 1);
      for (const g of groups.slice(0, 2)) {
        const at: [number, number, number] = [g.position.x, 1.8, g.position.z + 1.5];
        sparks.puff({ kind: 'spark', at, go: [0, 8, 0], spread: 3, life: 1.3, size: 0.09, color: '#ffd27a', power: 8, weight: 8, drag: 0.3 }, Math.round(34 * many));
        for (const color of ['#7fe3ff', '#ffd23c', '#ff8fc4']) sparks.puff({ kind: 'paper', at, go: [0, 7, 0], spread: 3.4, life: 3, size: 0.2, color, power: 1.4, weight: 4, drag: 0.7 }, Math.round(9 * many));
      }
    },
    dispose() { closed = true; document.removeEventListener('visibilitychange', run); stage.dispose(); },
  };
}
