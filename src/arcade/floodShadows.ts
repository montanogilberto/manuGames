import * as THREE from 'three';

/** Shadows that one lamp tower gives to something on the grass. */
export interface Tower { x: number; y: number; z: number; /** How dark. */ power: number }
/**
 * At night each player has a shadow for every tower, and they turn around them as they run. Only the strongest light has a real shadow map; the others
 * are soft stains, all in one draw. Without shadow maps, they are all like this.
 */
export function floodShadows(towers: readonly Tower[], bodies: number) {
  const count = towers.length * bodies;
  const plane = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  const g = new THREE.InstancedBufferGeometry();
  g.index = plane.index; g.setAttribute('position', plane.getAttribute('position')); g.instanceCount = 0;
  // Where it starts and how far it goes; then its width and how dark it is.
  const line = new THREE.InstancedBufferAttribute(new Float32Array(count * 4), 4).setUsage(THREE.DynamicDrawUsage);
  const look = new THREE.InstancedBufferAttribute(new Float32Array(count * 2), 2).setUsage(THREE.DynamicDrawUsage);
  g.setAttribute('aLine', line); g.setAttribute('aLook', look);
  const mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2,
    vertexShader: 'attribute vec4 aLine; attribute vec2 aLook; varying vec3 vAt; void main() { float l = length(aLine.zw); vec2 d = aLine.zw / max(l, 1e-3); vec2 s = vec2(-d.y, d.x); float k = position.z + .5; vAt = vec3(position.x * 2., k, aLook.y); float w = aLook.x * (1. + k * .7); vec2 p = aLine.xy + d * (k * (l + aLook.x) - aLook.x * .5) + s * position.x * w; gl_Position = projectionMatrix * viewMatrix * vec4(p.x, .02, p.y, 1.); }',
    fragmentShader: 'varying vec3 vAt; void main() { float soft = mix(.35, .95, vAt.y); float side = smoothstep(1., 1. - soft, abs(vAt.x)); float ends = smoothstep(0., .1, vAt.y) * smoothstep(1., .55, vAt.y); gl_FragColor = vec4(vec3(0.), vAt.z * side * ends); }',
  }));
  mesh.frustumCulled = false; mesh.renderOrder = 1;
  let n = 0;
  return {
    mesh,
    begin(): void { n = 0; },
    /** Something `tall` meters high and `wide`, whose lowest point is at height `y`. */
    add(x: number, y: number, z: number, tall: number, wide: number): void {
      for (const t of towers) {
        if (n >= count) return;
        const [dx, dz] = [x - t.x, z - t.z];
        const from = y / (t.y - y);
        const to = (y + tall) / (t.y - y - tall);
        line.setXYZW(n, x + dx * from, z + dz * from, dx * (to - from), dz * (to - from));
        look.setXY(n, wide, t.power / (1 + y * 0.5));
        n++;
      }
    },
    end(): void { g.instanceCount = n; line.needsUpdate = look.needsUpdate = true; },
  };
}
