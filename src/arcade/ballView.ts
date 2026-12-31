import * as THREE from 'three';
import { BALL_R } from '../../shared/arcade/gol.ts';
import { Spring } from './gfx/limbs.ts';

/** Faster than this, at 60 images per second the pentagons would seem to turn backward. */
const SEEN = 30;
/** Turns the ball with the spin that the server says, or with the ground if it just rolls, and flattens it for a moment when it hits something. */
export function ballView(ball: THREE.Mesh) {
  const axis = new THREE.Vector3();
  const flat = new Spring(9, 0.45);
  const tilt = new THREE.Quaternion();
  return {
    /** How hard it hit, in meters per second. */ hit(speed: number): void { flat.hit(Math.min(7, speed * 0.32)); },
    /** `dx`, `dz`: how far it went in this image. */
    move(dx: number, dz: number, spin: readonly [number, number, number] | undefined, dt: number): void {
      if (spin) axis.set(spin[0], spin[1], spin[2]).multiplyScalar(dt); else axis.set(dz / BALL_R, 0, -dx / BALL_R);
      const angle = axis.length();
      if (angle > 1e-5) ball.quaternion.premultiply(tilt.setFromAxisAngle(axis.divideScalar(angle), Math.min(angle, SEEN * dt)));
      const s = THREE.MathUtils.clamp(flat.to(0, dt), -0.1, 0.16);
      ball.scale.setScalar(1 - s * 0.5);
    },
  };
}
