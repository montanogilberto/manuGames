import * as THREE from 'three';
import { SLOT_OF_POWER } from '../../shared/arcade/effects.ts';
import { FAST, ICE, LEAP, PASS, POWERS, SHOT, type Power, type PowersView } from '../../shared/arcade/powers.ts';
import { effectOf } from './looks.ts';
import type { Stage } from './scene.ts';
import { sound } from './sound.ts';

const shine = (color: number, opacity: number) => new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false });
/** A picture that always looks at the camera. */
export function emoji(icon: string): THREE.SpriteMaterial {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const c = canvas.getContext('2d')!;
  c.font = '96px "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
  c.fillText(icon, 64, 70);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  return new THREE.SpriteMaterial({ map, depthWrite: false });
}
/** The capsules on the ground, the light around who has a power on, and the ice. `size`: 1 for players of 2 meters. */
export function powerView(stage: Stage, seats: number, size = 1) {
  const g = new THREE.Group();
  const { sparks } = stage;
  const [ball, disc, cube] = [new THREE.SphereGeometry(0.85 * size, 24, 16), new THREE.RingGeometry(0.75 * size, 1.05 * size, 32).rotateX(-Math.PI / 2), new THREE.BoxGeometry(1.35 * size, 2.3 * size, 1.35 * size)];
  const kinds = new Map(Object.entries(POWERS).map(([kind, { icon, color }]) => [kind as Power, { glass: shine(color, 0.38), ring: shine(color, 0.8), face: emoji(icon), color }]));
  const on = new Map<number, { g: THREE.Group; kind: Power; x: number; y: number; z: number }>();
  const auras = Array.from({ length: seats }, () => {
    const [ring, ice] = [new THREE.Mesh(disc, shine(0xffffff, 0.85)), new THREE.Mesh(cube, shine(0x9fe6ff, 0.55))];
    ring.visible = ice.visible = false; ring.renderOrder = 3; ice.renderOrder = 4;
    g.add(ring, ice);
    return { ring, ice, puffs: 0 };
  });
  // What may not be in the scene at the end.
  stage.owned.push(ball, disc, cube, ...[...kinds.values()].flatMap((k) => [k.glass, k.ring, k.face, k.face.map!]));
  stage.scene.add(g);
  const pop = (x: number, y: number, z: number, color: number, many: number) => sparks.puff({ kind: 'spark', at: [x, y + size, z], go: [0, 3, 0], spread: 4 * size, life: 0.7, size: 0.1 * size, color, power: 8, weight: 5 }, many);
  return {
    pop,
    /** `at`: where each seat is drawn now. `high`: height of the ground. */
    frame(v: PowersView | null, at: (seat: number) => THREE.Vector3 | undefined, now: number, dt: number, high: (x: number, z: number) => number = () => 0) {
      if (!v) return;
      for (const [id, o] of on) if (!v.gifts.some((n) => n[0] === id)) { g.remove(o.g); on.delete(id); pop(o.x, o.y, o.z, kinds.get(o.kind)!.color, 22); }
      for (const [id, x, z, kind] of v.gifts) {
        let o = on.get(id);
        if (!o) {
          const { glass, ring, face } = kinds.get(kind)!;
          const [bubble, foot, picture] = [new THREE.Mesh(ball, glass), new THREE.Mesh(disc, ring), new THREE.Sprite(face)];
          foot.position.y = 0.05; picture.scale.setScalar(1.25 * size); bubble.renderOrder = 4; picture.renderOrder = 5; foot.renderOrder = 3;
          o = { g: new THREE.Group(), kind, x, y: high(x, z), z };
          o.g.add(bubble, foot, picture); o.g.position.set(x, o.y, z);
          g.add(o.g); on.set(id, o);
        }
        const up = (1.25 + Math.sin(now / 280 + id) * 0.14) * size;
        o.g.children[0]!.position.y = o.g.children[2]!.position.y = up;
        o.g.children[1]!.scale.setScalar(1 + Math.sin(now / 200 + id) * 0.14);
      }
      for (const [i, a] of auras.entries()) {
        const [bits, p] = [v.on[i] ?? 0, at(i)];
        const frozen = !!p && (bits & ICE) !== 0;
        // The ice is of whoever threw it.
        if (frozen && !a.ice.visible) a.ice.material.color.set((v.last?.[2] === 'hielo' && effectOf(v.last[1], 'hielo')?.color) || 0x9fe6ff);
        a.ice.visible = frozen;
        const color = bits & SHOT ? effectOf(i, 'tiro')?.color ?? 0xff5a2c : bits & FAST ? effectOf(i, 'velocidad')?.color ?? POWERS.rayo.color : bits & LEAP ? effectOf(i, 'salto')?.color ?? POWERS.salto.color : bits & PASS ? POWERS.pase.color : 0;
        a.ring.visible = !!p && color !== 0;
        if (!p) continue;
        a.ice.position.set(p.x, p.y + 1.15 * size, p.z);
        if (!color) continue;
        a.ring.material.color.set(color); a.ring.position.set(p.x, p.y + 0.07, p.z); a.ring.scale.setScalar(1.05 + Math.sin(now / 110) * 0.12);
        a.puffs += dt * 26;
        const many = Math.floor(a.puffs); a.puffs -= many;
        if (many) sparks.puff({ kind: 'spark', at: [p.x, p.y + 0.4 * size, p.z], go: [0, 2.2, 0], spread: 1.1 * size, life: 0.5, size: 0.09 * size, color, power: 6, drag: 1 }, many);
      }
    },
  };
}
/** Sounds of what changed, and what to shout, or null. */
export function powerNews(old: PowersView | null, v: PowersView | null, me: number): string | null {
  if (!old || !v) return null;
  let text: string | null = null;
  if (v.mine && !old.mine) sound.tune([660, 880, 1100, 1320], 0.06);
  if (v.last && v.last[0] !== old.last?.[0]) {
    const [, who, what] = v.last;
    if (what === 'hielo') sound.tune([1568, 1319, 1047], 0.07); else sound.tone(260, 1040, 0.35, 'triangle', who === me ? 0.2 : 0.08);
    if (who === me) text = effectOf(me, SLOT_OF_POWER[what])?.shout ?? POWERS[what].shout;
  }
  if (me >= 0 && (v.on[me]! & ICE) && !(old.on[me]! & ICE)) { text = '¡Te congelaron!'; sound.tone(900, 300, 0.4, 'sine', 0.2); }
  return text;
}
