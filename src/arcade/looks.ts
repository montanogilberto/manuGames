import * as THREE from 'three';
import { effectFor, EFFECTS, type Slot } from '../../shared/arcade/effects.ts';
import { lookOf } from '../../shared/arcade/progress.ts';
import { net } from './net.ts';

/** The colors that a player won for their kart, plane, bird, ball… Only for the eyes. */
export interface Paint { main: number; second: number; trail: number }
/** What the person in this seat of the match wears, or null for the usual colors. In team games the shirts keep the color of the team, and this only paints the shoes and the trail. */
export function paintOf(seat: number): Paint | null {
  const id = net.get().room?.looks[seat];
  return id && id !== 'clasico' ? lookOf(id) : null;
}
/** How a power looks for the person in this seat, or null for the usual look. */
export const effectOf = (seat: number, slot: Slot | undefined) => effectFor(net.get().room?.effects[seat], slot);
/** The color of the glow of this seat, or null without skins. */
export function glowColor(seat: number): number | null { const id = net.get().room?.effects[seat]?.[0]; return id ? EFFECTS[id].color : null; }
/** The light around whoever wears a skin, that everyone sees. It moves with `g` and beats by itself. `size` in meters. */
export function putGlow(g: THREE.Object3D, seat: number, size: number, high: number): void {
  const color = glowColor(seat);
  if (color === null) return;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const c = canvas.getContext('2d')!;
  const light = c.createRadialGradient(64, 64, 6, 64, 64, 64);
  for (const [at, much] of [[0, 0.55], [0.25, 0.36], [0.5, 0.15], [0.75, 0.04], [1, 0]] as const) light.addColorStop(at, `rgb(255 255 255 / ${much})`);
  c.fillStyle = light; c.fillRect(0, 0, 128, 128);
  const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(canvas), color, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false }));
  halo.position.y = high; halo.scale.setScalar(size); halo.renderOrder = 2;
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (!still) halo.onBeforeRender = () => { halo.material.opacity = 0.8 + Math.sin(performance.now() / 260 + seat) * 0.2; };
  g.add(halo);
  // Whoever goes on the ground also has a ring around the feet, which is seen on a light floor.
  if (high <= 0) return;
  const ring = new THREE.Mesh(new THREE.RingGeometry(size * 0.27, size * 0.33, 40).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.75, depthWrite: false }));
  ring.position.y = 0.06; ring.renderOrder = 2;
  g.add(ring);
}
