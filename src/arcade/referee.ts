import * as THREE from 'three';
import { FIELD, type GolView } from '../../shared/arcade/gol.ts';
import { footballer } from './footballer.ts';

const card = (color: number, size: number) => new THREE.Mesh(new THREE.PlaneGeometry(size * 0.7, size), new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide }));
/** A yellow card that floats over whoever has one. */
export const CARDS = { yellow: () => card(0xffd21f, 0.42) };

/** The referee on the field. It is only for the eyes: the server decides, and nobody runs into it. */
export function referee() {
  const man = footballer(0x15181d, 0xc68a5e, false, 1, 0x15181d);
  const shown = card(0xffd21f, 0.62);
  shown.position.set(0, -0.72, 0.02); shown.visible = false;
  man.bones.foreR.add(shown);
  man.g.position.set(-2, 0, -6);
  const go = { x: 0, z: 0 };
  let [vx, vz, raise, side] = [0, 0, 0, -1];
  return {
    g: man.g,
    frame(v: GolView, ball: THREE.Vector3, now: number, dt: number): void {
      const call = v.phase === 'foul' ? v.law?.call ?? null : null;
      const at = man.g.position;
      // Near the play, on the side with more room; to the spot when it stops it.
      if (side * ball.z > 4) side = -side;
      go.x = THREE.MathUtils.clamp(call ? call.x - 1.8 : ball.x * 0.85, -FIELD.x + 3, FIELD.x - 3);
      go.z = THREE.MathUtils.clamp((call ? call.z : ball.z) + side * (call ? 2.2 : 6.5), -FIELD.z + 1, FIELD.z - 1);
      let [x, z] = [go.x - at.x, go.z - at.z];
      const far = Math.hypot(x, z);
      const fast = far < 0.6 ? 0 : Math.min(call ? 9 : 6.5, far * 1.8);
      x = (x / (far || 1)) * fast; z = (z / (far || 1)) * fast;
      // It gets out of the way of whoever comes near.
      if (!call) for (const [px, pz] of [...v.p, v.ball]) { const [dx, dz] = [at.x - px, at.z - pz]; const d = Math.hypot(dx, dz); if (d < 2.6 && d > 0.01) { x += (dx / d) * (2.6 - d) * 4; z += (dz / d) * (2.6 - d) * 4; } }
      const top = Math.hypot(x, z);
      if (top > 9) { x *= 9 / top; z *= 9 / top; }
      const k = 1 - Math.exp(-5 * dt);
      vx += (x - vx) * k; vz += (z - vz) * k;
      at.x = THREE.MathUtils.clamp(at.x + vx * dt, -FIELD.x + 0.6, FIELD.x - 0.6); at.z = THREE.MathUtils.clamp(at.z + vz * dt, -FIELD.z + 0.6, FIELD.z - 0.6);
      const speed = Math.hypot(vx, vz);
      // With the card up it looks at the camera's side, so that everybody sees it.
      const want = call ? Math.atan2(call.x - at.x, 6) : speed > 1.5 ? Math.atan2(vx, vz) : Math.atan2(ball.x - at.x, ball.z - at.z);
      const d = (((want - man.g.rotation.y) % (Math.PI * 2)) + Math.PI * 3) % (Math.PI * 2) - Math.PI;
      man.g.rotation.y += d * Math.min(1, dt * 7);
      raise += ((call ? 1 : 0) - raise) * Math.min(1, dt * 9);
      shown.visible = !!call && call.card > 0 && raise > 0.35;
      if (call) shown.material.color.set(call.card > 1 ? 0xe5322b : 0xffd21f);
      man.move({ speed, cheer: false, sad: false, guard: 0, raise, now, dt, vx, vz, lookX: ball.x, lookZ: ball.z });
    },
  };
}
