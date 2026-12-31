import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { fbm } from '../../../shared/arcade/land.ts';

/** Pieces to build models with code. They carry their color, so a whole model is one mesh. */
type Vec = readonly [number, number, number];

/** Gives a piece one color, or one for each point. `sway` is how much the wind moves it. */
export function dye(g: THREE.BufferGeometry, color: THREE.ColorRepresentation | ((x: number, y: number, z: number) => THREE.ColorRepresentation), sway: number | ((x: number, y: number, z: number) => number) = 0): THREE.BufferGeometry {
  const out = g.index ? g.toNonIndexed() : g;
  if (out !== g) g.dispose();
  const p = out.getAttribute('position');
  const c = new THREE.Color();
  const colors = new Float32Array(p.count * 3);
  const moves = new Float32Array(p.count);
  for (let i = 0; i < p.count; i++) {
    const at = [p.getX(i), p.getY(i), p.getZ(i)] as const;
    c.set(typeof color === 'function' ? color(...at) : color).toArray(colors, i * 3);
    moves[i] = typeof sway === 'function' ? sway(...at) : sway;
  }
  out.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  out.setAttribute('sway', new THREE.BufferAttribute(moves, 1));
  out.deleteAttribute('uv');
  return out;
}
export function join(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const all = mergeGeometries(parts)!;
  for (const p of parts) p.dispose();
  return all;
}
export const at = (g: THREE.BufferGeometry, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0): THREE.BufferGeometry => g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(1, 1, 1)));

export interface Ring { at: Vec; /** Radius to the sides, and to the front. */ r: number; f?: number }
/** A skin over a line of rings. */
export function tube(rings: readonly Ring[], sides: number, wobble = 0): THREE.BufferGeometry {
  const [p, index]: [number[], number[]] = [[], []];
  const [along, side, front] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  rings.forEach(({ at: c, r, f = r }, i) => {
    const [a, b] = [rings[Math.max(0, i - 1)]!.at, rings[Math.min(rings.length - 1, i + 1)]!.at];
    along.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]).normalize();
    side.set(1, 0, 0); if (Math.abs(along.x) > 0.8) side.set(0, 0, 1);
    front.crossVectors(side, along).normalize(); side.crossVectors(along, front).normalize();
    for (let s = 0; s < sides; s++) {
      const t = (s / sides) * Math.PI * 2;
      const k = 1 + (wobble && s % 2 ? -wobble : wobble);
      const [u, v] = [Math.cos(t) * r * k, Math.sin(t) * f * k];
      p.push(c[0] + side.x * u + front.x * v, c[1] + side.y * u + front.y * v, c[2] + side.z * u + front.z * v);
      if (i) { const [q, n] = [(i - 1) * sides, i * sides]; const s2 = (s + 1) % sides; index.push(q + s, n + s, q + s2, q + s2, n + s, n + s2); }
    }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  g.setIndex(index); g.computeVertexNormals();
  return g;
}
/** A stone: a ball pushed in and out by noise. */
export function stone(size: Vec, detail: number, seed: number, rough = 0.5): THREE.BufferGeometry {
  const g = new THREE.IcosahedronGeometry(1, detail);
  const p = g.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    const [x, y, z] = [p.getX(i), p.getY(i), p.getZ(i)];
    const k = 1 + fbm(x * 1.7 + y * 1.3 + seed * 7, z * 1.7 - y * 0.9, 3, seed) * rough;
    p.setXYZ(i, x * k * size[0], y * k * size[1], z * k * size[2]);
  }
  g.computeVertexNormals();
  g.deleteAttribute('uv');
  return g;
}

/**
 * Each different kind of material is a program that the graphics card has to compile, and the first time that takes about a second. So all the models
 * use one of these three: matte or metal, varnished, and with a picture. What changes between them is only numbers.
 */
export const plain = (roughness: number, metalness = 0) => new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness, metalness });
export const varnished = (roughness: number, clearcoat = 1, metalness = 0) => new THREE.MeshPhysicalMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness, metalness, clearcoat, clearcoatRoughness: 0.06 });
/** `shine` is how much light the picture gives. */
export const picture = (map: THREE.Texture, roughness: number, shine: number) => new THREE.MeshStandardMaterial({ map, emissive: 0xffffff, emissiveMap: map, emissiveIntensity: shine, roughness });

const wind = { value: 0 };
/** For the plants: everything in one draw, and the wind is worked out by the graphics card. */
export function plantMaterial(uTime: THREE.IUniform<number> = wind, strength = 1): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, side: THREE.DoubleSide });
  m.onBeforeCompile = (s) => {
    s.uniforms.uTime = uTime;
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float sway; uniform float uTime;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        #ifdef USE_INSTANCING
          vec3 root = instanceMatrix[3].xyz; float gust = sin(uTime * 1.3 + root.x * .07 + root.z * .05) * .6 + sin(uTime * 3.1 + root.x * .9 + position.y) * .25 + .35;
          transformed.xz += vec2(.8, .45) * gust * sway * ${strength.toFixed(2)};
        #endif`);
  };
  return m;
}
