import * as THREE from 'three';
import { SHOULDER, spot, type Track } from '../../shared/arcade/kart.ts';
import { paint, part } from './scene.ts';

export const COLORS = [0xe63b32, 0x2f7de1, 0xf2b81f, 0x20b26b, 0x9a4fd6, 0xff7f2a];
interface Look { sky: number; ground: number; road: string; line: string; wall: number; fog: [number, number]; plants: (rand: () => number) => { geometry: THREE.BufferGeometry; color: number; y: number; scale: [number, number] }[] }

const cone = (r: number, h: number, sides = 8) => new THREE.ConeGeometry(r, h, sides);
const pole = (r: number, h: number) => new THREE.CylinderGeometry(r * 0.75, r, h, 8);
export const LOOKS: Record<string, Look> = {
  costa: { sky: 0x8fd6f5, ground: 0x6cbf5b, road: '#5a6069', line: '#f7f7f2', wall: 0xf4f5f7, fog: [90, 260], plants: () => [
    { geometry: pole(0.45, 7), color: 0x9a6b3f, y: 3.5, scale: [0.8, 1.3] }, { geometry: cone(3.4, 1.7, 7), color: 0x2f9a45, y: 7.3, scale: [0.8, 1.3] }] },
  desierto: { sky: 0xffd9a3, ground: 0xe3b36a, road: '#6d5f55', line: '#fff1d2', wall: 0xc9543a, fog: [90, 280], plants: () => [
    { geometry: new THREE.CapsuleGeometry(0.7, 3.4, 4, 8), color: 0x3f8f4f, y: 2.2, scale: [0.7, 1.5] }] },
  nieve: { sky: 0xcfe6f5, ground: 0xf1f7fb, road: '#77828f', line: '#ffffff', wall: 0x3f7de0, fog: [70, 230], plants: () => [
    { geometry: pole(0.4, 2), color: 0x6f4a2f, y: 1, scale: [0.8, 1.7] }, { geometry: cone(2.4, 6.5), color: 0x2c6b52, y: 4.6, scale: [0.8, 1.7] }, { geometry: cone(1.5, 2.6), color: 0xffffff, y: 7, scale: [0.8, 1.7] }] },
};

/** A strip along the whole road, from `a` to `b` meters of its center. */
function strip(track: Track, a: number, b: number, y: number, y2 = y): THREE.BufferGeometry {
  const at: number[] = [];
  const uv: number[] = [];
  const index: number[] = [];
  for (let i = 0; i <= track.n; i++) {
    const [p, q] = [spot(track, i, a), spot(track, i, b)];
    at.push(p.x, y, p.z, q.x, y2, q.z);
    uv.push(0, i / 4, 1, i / 4);
    if (i < track.n) { const k = i * 2; index.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}
function texture(w: number, h: number, draw: (c: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = [w, h];
  draw(canvas.getContext('2d')!);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace; map.wrapT = THREE.RepeatWrapping; map.anisotropy = 8;
  return map;
}

export function world(track: Track): THREE.Group {
  const look = LOOKS[track.id]!;
  const g = new THREE.Group();
  const [cx, cz] = [track.x, track.z].map((l) => (Math.min(...l) + Math.max(...l)) / 2) as [number, number];
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(900, 900), paint(look.ground, 1));
  ground.rotation.x = -Math.PI / 2; ground.position.set(cx, -0.06, cz);
  g.add(ground);
  const { half } = track;
  const both = (map: THREE.Texture) => new THREE.MeshStandardMaterial({ map, roughness: 0.95, side: THREE.DoubleSide });
  g.add(new THREE.Mesh(strip(track, -half, half, 0), both(texture(128, 128, (c) => { c.fillStyle = look.road; c.fillRect(0, 0, 128, 128); c.fillStyle = look.line; c.fillRect(62, 0, 4, 60); }))));
  const curb = both(texture(8, 64, (c) => { c.fillStyle = '#f4f5f7'; c.fillRect(0, 0, 8, 64); c.fillStyle = '#d5352c'; c.fillRect(0, 0, 8, 32); }));
  const wall = new THREE.MeshStandardMaterial({ color: look.wall, roughness: 0.8, side: THREE.DoubleSide });
  for (const s of [-1, 1]) {
    g.add(new THREE.Mesh(strip(track, s * half, s * (half + 0.8), 0.02), curb));
    const edge = s * (half + SHOULDER + 0.3);
    g.add(new THREE.Mesh(strip(track, edge, edge, 0, 1.1), wall));
  }
  // The line, and the arch over it.
  const flag = new THREE.Mesh(new THREE.PlaneGeometry(half * 2, 3), both(texture(256, 48, (c) => { for (let x = 0; x < 16; x++) for (let y = 0; y < 3; y++) { c.fillStyle = (x + y) % 2 ? '#111' : '#fff'; c.fillRect(x * 16, y * 16, 16, 16); } })));
  flag.rotation.x = -Math.PI / 2; flag.position.y = 0.03;
  const start = new THREE.Group();
  start.position.set(track.x[0]!, 0, track.z[0]!); start.rotation.y = track.a[0]!;
  start.add(flag);
  for (const s of [-1, 1]) start.add(part(new THREE.CylinderGeometry(0.35, 0.35, 7), paint(0xf4f5f7), s * (half + 1.5), 3.5, 0));
  const sign = new THREE.Mesh(new THREE.BoxGeometry(half * 2 + 4, 1.8, 0.4), [0, 1, 2, 3].map(() => paint(0x0f7b4c)).concat([0, 1].map(() => new THREE.MeshStandardMaterial({ map: texture(1024, 100, (c) => { c.fillStyle = '#0f7b4c'; c.fillRect(0, 0, 1024, 100); c.fillStyle = '#fff'; c.font = '800 80px "Avenir Next", sans-serif'; c.textAlign = 'center'; c.fillText('kartGMO', 512, 78); }) }))));
  sign.position.y = 6.6;
  start.add(sign);
  g.add(start);
  for (const pad of track.pads) {
    const p = new THREE.Mesh(new THREE.PlaneGeometry(4.4, 5), new THREE.MeshBasicMaterial({ map: texture(64, 64, (c) => { c.fillStyle = '#ff8a1f'; c.fillRect(0, 0, 64, 64); c.strokeStyle = '#fff6c8'; c.lineWidth = 9; for (const y of [22, 44, 66]) { c.beginPath(); c.moveTo(10, y); c.lineTo(32, y - 18); c.lineTo(54, y); c.stroke(); } }), side: THREE.DoubleSide }));
    const { x, z } = spot(track, pad.i, pad.lat);
    p.rotation.set(-Math.PI / 2, 0, track.a[pad.i]! + Math.PI); p.position.set(x, 0.04, z);
    g.add(p);
  }
  // Always the same places on every page.
  let seed = 7;
  const rand = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const free: [number, number][] = [];
  for (let n = 0; n < 4000 && free.length < 260; n++) {
    const i = Math.floor(rand() * track.n);
    const { x, z } = spot(track, i, (rand() < 0.5 ? -1 : 1) * (half + SHOULDER + 4 + rand() * 50));
    const clear = (half + SHOULDER + 3.5) ** 2;
    if (track.x.every((tx, k) => (tx - x) ** 2 + (track.z[k]! - z) ** 2 > clear)) free.push([x, z]);
  }
  const shapes = look.plants(rand);
  const sizes = free.map(() => rand());
  for (const s of shapes) {
    const many = new THREE.InstancedMesh(s.geometry, paint(s.color, 1), free.length);
    free.forEach(([x, z], i) => { const k = s.scale[0] + (s.scale[1] - s.scale[0]) * sizes[i]!; many.setMatrixAt(i, new THREE.Matrix4().compose(new THREE.Vector3(x, s.y * k, z), new THREE.Quaternion(), new THREE.Vector3(k, k, k))); });
    many.computeBoundingSphere();
    g.add(many);
  }
  // Mountains far away.
  for (let i = 0; i < 26; i++) { const a = (i / 26) * Math.PI * 2; const r = 230 + rand() * 60; const m = part(cone(40 + rand() * 30, 30 + rand() * 45, 5), paint(new THREE.Color(look.ground).lerp(new THREE.Color(look.sky), 0.45).getHex(), 1), cx + Math.sin(a) * r, 8, cz + Math.cos(a) * r); (m.material as THREE.MeshStandardMaterial).fog = false; g.add(m); }
  return g;
}

const SHADOW = new THREE.CircleGeometry(1, 20);
export function shadow(size: number): THREE.Mesh { const m = new THREE.Mesh(SHADOW.clone(), new THREE.MeshBasicMaterial({ color: 0, transparent: true, opacity: 0.28, depthWrite: false })); m.rotation.x = -Math.PI / 2; m.scale.set(size * 0.8, size, 1); m.position.y = 0.05; return m; }

export function kartModel(color: number) {
  const g = new THREE.Group();
  /** Leans and spins apart from its shadow. */
  const body = new THREE.Group();
  const [main, dark, metal] = [paint(color, 0.35), paint(0x1d2127, 0.9), paint(0xc9ced6, 0.4)];
  body.add(
    part(new THREE.BoxGeometry(1.5, 0.35, 2.7), main, 0, 0.5, 0), part(new THREE.BoxGeometry(1.1, 0.35, 0.9), main, 0, 0.75, 1),
    part(new THREE.BoxGeometry(1.9, 0.14, 0.45), metal, 0, 0.42, 1.55), part(new THREE.BoxGeometry(1.0, 0.8, 0.25), dark, 0, 1.05, -0.65),
    part(new THREE.BoxGeometry(1.8, 0.1, 0.5), main, 0, 1.35, -1.25), part(new THREE.BoxGeometry(0.1, 0.6, 0.3), dark, 0.6, 1.05, -1.25), part(new THREE.BoxGeometry(0.1, 0.6, 0.3), dark, -0.6, 1.05, -1.25),
    part(new THREE.CapsuleGeometry(0.36, 0.4, 4, 12), paint(0x343b46), 0, 1.15, -0.2), part(new THREE.SphereGeometry(0.42, 18, 14), main, 0, 1.85, -0.15), part(new THREE.BoxGeometry(0.62, 0.2, 0.3), dark, 0, 1.88, 0.17),
  );
  const tire = new THREE.CylinderGeometry(0.42, 0.42, 0.42, 16).rotateZ(Math.PI / 2);
  const wheels = [[-0.95, 1.0], [0.95, 1.0], [-0.95, -0.95], [0.95, -0.95]].map(([x, z]) => { const w = part(tire, dark, x, 0.42, z); body.add(w); return w; });
  const flames = [-0.4, 0.4].map((x) => { const f = new THREE.Mesh(cone(0.24, 1.5).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xffa51f })); f.position.set(x, 0.6, -2); f.visible = false; body.add(f); return f; });
  g.add(shadow(1.7), body);
  return { g, body, wheels, flames };
}
export type KartModel = ReturnType<typeof kartModel>;

export function boxModel(): THREE.Group {
  const g = new THREE.Group();
  const m = part(new THREE.BoxGeometry(1.5, 1.5, 1.5), new THREE.MeshStandardMaterial({ roughness: 0.4, map: texture(64, 64, (c) => { c.fillStyle = '#f2b81f'; c.fillRect(0, 0, 64, 64); c.strokeStyle = '#fff'; c.lineWidth = 6; c.strokeRect(3, 3, 58, 58); c.fillStyle = '#7a3d00'; c.font = '800 48px sans-serif'; c.textAlign = 'center'; c.fillText('?', 32, 49); }) }), 0, 1.3, 0);
  g.add(m, shadow(0.9));
  return g;
}
export function trapModel(): THREE.Group {
  const g = new THREE.Group();
  const skin = part(new THREE.SphereGeometry(0.7, 16, 12), paint(0x37592b, 0.7), 0, 0.5, 0); skin.scale.set(1, 0.75, 1.3);
  const pulp = part(new THREE.SphereGeometry(0.6, 16, 12), paint(0xcfe07a, 0.6), 0, 0.68, 0); pulp.scale.set(0.95, 0.75, 1.25);
  g.add(skin, pulp, part(new THREE.SphereGeometry(0.28, 12, 10), paint(0x7a4a24, 0.4), 0, 1.0, 0.2), shadow(1));
  return g;
}
export function topModel(): THREE.Group {
  const g = new THREE.Group();
  g.add(part(cone(0.75, 1.2, 16).rotateX(Math.PI), paint(0xd9372f, 0.4), 0, 0.65, 0), part(new THREE.CylinderGeometry(0.75, 0.75, 0.3, 16), paint(0xf2b81f, 0.4), 0, 1.35, 0), part(new THREE.CylinderGeometry(0.1, 0.1, 0.5), paint(0x5a3a1c), 0.05, 1.7, 0), part(new THREE.BoxGeometry(1.55, 0.12, 0.2), paint(0xffffff), 0, 1.45, 0), shadow(0.8));
  return g;
}
