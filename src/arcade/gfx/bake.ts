import * as THREE from 'three';
import { randomOf } from '../../../shared/arcade/land.ts';

/** Draws textures on the graphics card, once, when a game opens: nothing to download, and it takes no time. */

/** Noise without `sin`, so that every graphics card draws the same. `per` is how many cells fit before it repeats. */
export const NOISE = /* glsl */`
uint mixBits(uint n) { n = (n ^ (n >> 15u)) * 2246822519u; n = (n ^ (n >> 13u)) * 3266489917u; return n ^ (n >> 16u); }
float hash3(ivec3 p) { return float(mixBits(uint(p.x) * 1597334677u ^ uint(p.y) * 3812015801u ^ uint(p.z) * 2798796415u) & 0xffffffu) / 16777215.; }
ivec2 wrap(ivec2 p, ivec2 per) { return ((p % per) + per) % per; }
float hash2(vec2 p, ivec2 per) { return hash3(ivec3(wrap(ivec2(p), per), per.x)); }
float hash2(vec2 p, int per) { return hash2(p, ivec2(per)); }
float noise(vec2 p, ivec2 per) {
  vec2 i = floor(p), f = p - i; f = f * f * f * (f * (f * 6. - 15.) + 10.);
  return mix(mix(hash2(i, per), hash2(i + vec2(1., 0.), per), f.x), mix(hash2(i + vec2(0., 1.), per), hash2(i + 1., per), f.x), f.y);
}
float noise(vec2 p, int per) { return noise(p, ivec2(per)); }
float fbm(vec2 uv, int per, int octaves) {
  float s = 0., a = .5, t = 0.;
  for (int i = 0; i < octaves; i++) { s += noise(uv * float(per), per) * a; t += a; a *= .5; per *= 2; }
  return s / t;
}
/** Distance to the nearest seed, and to the second one. */
vec3 cells(vec2 uv, int per) {
  vec2 p = uv * float(per), i = floor(p); vec3 best = vec3(9., 9., 0.);
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 c = i + vec2(x, y); float r = hash2(c, per);
    vec2 d = c + vec2(r, hash2(c + 37., per)) - p; float l = length(d);
    if (l < best.x) best = vec3(l, best.x, r); else if (l < best.y) best.y = l;
  }
  return best;
}
float noise3(vec3 p) {
  vec3 i = floor(p), f = p - i; f = f * f * (3. - 2. * f); ivec3 c = ivec3(i);
  #define H(x, y, z) hash3(c + ivec3(x, y, z))
  return mix(mix(mix(H(0,0,0), H(1,0,0), f.x), mix(H(0,1,0), H(1,1,0), f.x), f.y), mix(mix(H(0,0,1), H(1,0,1), f.x), mix(H(0,1,1), H(1,1,1), f.x), f.y), f.z);
}`;

/** The same noise, already made: what is drawn on every frame reads it from here, which costs a hundred times less. `cloudy` repeats every 1 (8 lumps), `noise3` every 32. */
export const READY = /* glsl */`
uniform sampler2D uCloudy; uniform highp sampler3D uNoise3;
float cloudy(vec2 uv) { return texture2D(uCloudy, uv).r; }
float cloudy2(vec2 uv) { return texture2D(uCloudy, uv).g; }
float noise3(vec3 p) { vec3 i = floor(p), f = p - i; return texture(uNoise3, (i + f * f * (3. - 2. * f) + .5) / 32.).r; }`;

/** Height, color and roughness of each surface. `uv` goes from 0 to 1 and the edges match. */
const SURFACES = {
  asphalt: { bump: .75, code: `
    vec3 c = cells(uv, 90); vec3 big = cells(uv + .31, 46);
    float stone = smoothstep(.62, .1, c.x) * (.55 + .45 * c.z); float worn = fbm(uv, 4, 4);
    float crack = smoothstep(.03, .0, abs(fbm(uv + .5, 5, 5) - .5)) * smoothstep(.55, .7, fbm(uv + .2, 3, 3));
    h = stone * .6 + smoothstep(.5, .1, big.x) * .3 - crack * .9;
    color = mix(vec3(.050, .053, .058), vec3(.155, .155, .16), stone * c.z) * (.75 + worn * .55) * (1. - crack * .6);
    rough = mix(.93, .74, worn) - stone * .1;` },
  grass: { bump: 2.2, code: `
    float blades = fbm(uv, 64, 3);
    float a = noise(uv * vec2(192., 64.), ivec2(192, 64)); float b = noise(uv.yx * vec2(192., 64.) + 7., ivec2(192, 64));
    float clump = fbm(uv, 7, 4); h = max(a, b) * .7 + blades * .5 + clump * .3;
    color = mix(vec3(.050, .115, .020), vec3(.175, .285, .055), h * .75) ; color = mix(color, vec3(.27, .27, .085), smoothstep(.58, .8, clump) * .5);
    rough = .92;` },
  turf: { bump: 1.7, code: `
    float a = noise(uv * vec2(220., 60.), ivec2(220, 60)); float b = noise(uv * vec2(128., 40.) + 9., ivec2(128, 40));
    h = a * .65 + b * .35; float clump = fbm(uv, 9, 4);
    color = mix(vec3(.030, .110, .024), vec3(.105, .270, .055), h) * (.82 + clump * .36); rough = .86 - h * .12;` },
  sand: { bump: 1.5, code: `
    float wave = fbm(uv, 5, 3); float ripple = .5 + .5 * sin((uv.y * 26. + wave * 3.2) * 6.28318);
    float grain = noise(uv * 256., 256); h = ripple * .42 + grain * .22 + wave * .5;
    color = mix(vec3(.50, .315, .150), vec3(.72, .505, .280), ripple * .35 + wave * .5 + grain * .2); rough = .95 - grain * .1;` },
  snow: { bump: .8, code: `
    float soft = fbm(uv, 4, 5); float grain = noise(uv * 256., 256); h = soft * 1.6 + grain * .1;
    color = mix(vec3(.66, .74, .86), vec3(.90, .93, .97), smoothstep(.25, .65, soft)); rough = mix(.62, .38, step(.93, grain));` },
  rock: { bump: 3., code: `
    float s = fbm(uv, 4, 6); vec3 c = cells(uv + (s - .5) * .12, 7); float edge = smoothstep(0., .13, c.y - c.x);
    float layer = .5 + .5 * sin((uv.y * 9. + s * 2.) * 6.28318);
    h = edge * .5 + s * .8 + layer * .16; color = mix(vec3(.21, .195, .18), vec3(.47, .44, .41), s * .7 + c.z * .3) * mix(.6, 1., edge); rough = .88 - s * .15;` },
  water: { bump: 2.4, code: `
    h = fbm(uv + (fbm(uv + .4, 5, 2) - .5) * .09, 7, 5); color = vec3(h); rough = .1;` },
  concrete: { bump: 1., code: `
    float s = fbm(uv, 5, 6); vec3 pore = cells(uv, 40); h = s * .5 + smoothstep(.05, .16, pore.x) * .3;
    color = vec3(.40, .40, .39) * (.72 + s * .56) * mix(.7, 1., smoothstep(.03, .12, pore.x)); rough = .9 - s * .12;` },
  // Boards cut along the trunk: the grain runs with u. Light enough to be tinted with the color of the material.
  wood: { bump: 1.1, code: `
    float bend = fbm(uv, 2, 3); float lines = uv.y * 9. + (bend - .5) * 5.; float ring = lines - floor(lines); ring = ring * ring * smoothstep(1., .86, ring);
    float fiber = noise(uv * vec2(6., 150.), ivec2(6, 150)) * .6 + noise(uv * vec2(14., 256.) + 5., ivec2(14, 256)) * .4;
    float pore = smoothstep(.66, .84, noise(uv * vec2(18., 200.) + 11., ivec2(18, 200))) * (.35 + .65 * ring);
    h = .55 + fiber * .22 - ring * .12 - pore * .4; float tone = fbm(uv + .43, 3, 3);
    color = mix(vec3(.62, .44, .27), vec3(.33, .19, .095), ring * .75 + fiber * .22) * (.8 + tone * .42) * (1. - pore * .5); rough = .56 + pore * .3 - ring * .08 + fiber * .08;` },
  // Brushed along u, with a few longer scratches. Neutral: the color of the material says which metal it is, with `metalness` 1.
  metal: { bump: .34, code: `
    float brush = noise(uv * vec2(3., 256.), ivec2(3, 256)) * .5 + noise(uv * vec2(7., 190.) + 3., ivec2(7, 190)) * .3 + noise(uv * vec2(20., 256.) + 8., ivec2(20, 256)) * .2;
    float scratch = smoothstep(.80, .95, noise(uv * vec2(5., 128.) + 21., ivec2(5, 128))); float worn = fbm(uv + .17, 4, 4);
    h = .5 + brush * .4 - scratch * .35; color = vec3(.80, .81, .83) * (.84 + brush * .2 + worn * .08) * (1. - scratch * .16); rough = .2 + brush * .2 + worn * .14 + scratch * .1;` },
} as const;
export type Surface = keyof typeof SURFACES;
export interface Maps { /** Color, in sRGB. */ map: THREE.Texture; /** Direction of the surface, and its height in alpha. */ normal: THREE.Texture; /** Occlusion, roughness and metal, in the order three.js reads them. */ orm: THREE.Texture }

export const TRIANGLE = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
const FLAT = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
export const SCREEN_VERTEX = /* glsl */`varying vec2 vUv; void main() { vUv = position.xy * .5 + .5; gl_Position = vec4(position.xy, 0., 1.); }`;
/** Covers a whole target with one shader. */
export function fill(renderer: THREE.WebGLRenderer, material: THREE.ShaderMaterial, target: THREE.WebGLRenderTarget | null): void {
  const mesh = new THREE.Mesh(TRIANGLE, material);
  mesh.frustumCulled = false;
  const before = renderer.getRenderTarget();
  renderer.setRenderTarget(target);
  renderer.render(mesh, FLAT);
  renderer.setRenderTarget(before);
}

/** Starts compiling without waiting, so that several are done at the same time. The target only says whether it is the screen (null). */
export function early(renderer: THREE.WebGLRenderer, target: THREE.WebGLRenderTarget | null, ...objects: THREE.Object3D[]): void {
  const before = renderer.getRenderTarget();
  renderer.setRenderTarget(target);
  for (const o of objects) renderer.compile(o, FLAT);
  renderer.setRenderTarget(before);
}

const flat = (uniforms: Record<string, THREE.IUniform>, code: string) => new THREE.ShaderMaterial({ vertexShader: SCREEN_VERTEX, depthTest: false, depthWrite: false, uniforms, fragmentShader: `precision highp int; varying vec2 vUv; ${code}` });
/** `coming`: the surfaces that will be asked for, to compile them together. */
export function baker(renderer: THREE.WebGLRenderer, size: number, coming: readonly Surface[]) {
  const done = new Map<Surface, Maps>();
  const targets: THREE.WebGLRenderTarget[] = [];
  const cloudy = new THREE.WebGLRenderTarget(512, 512, { depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping });
  const lumps = new THREE.ShaderMaterial({ vertexShader: SCREEN_VERTEX, depthTest: false, depthWrite: false, fragmentShader: `precision highp int; varying vec2 vUv; ${NOISE} void main() { gl_FragColor = vec4(fbm(vUv, 8, 5), fbm(vUv + .37, 9, 5), 0., 1.); }` });
  // The same two for every surface, so they are compiled once.
  const facing = flat({ uRaw: { value: null }, uBump: { value: 1 } }, `uniform sampler2D uRaw; uniform float uBump; float at(float x, float y) { return texture2D(uRaw, vUv + vec2(x, y) / 512.).r; }
    void main() { gl_FragColor = vec4(normalize(vec3(vec2(at(-1., 0.) - at(1., 0.), at(0., -1.) - at(0., 1.)) * uBump, 1.)) * .5 + .5, clamp(at(0., 0.), 0., 1.)); }`);
  const shaded = flat({ uRaw: { value: null } }, `uniform sampler2D uRaw; void main() { vec2 c = texture2D(uRaw, vUv).rg; float a = 0.; for (int i = 0; i < 8; i++) { float t = float(i) * .7854; a += texture2D(uRaw, vUv + vec2(cos(t), sin(t)) * .008).r; }
    gl_FragColor = vec4(clamp(1. - (a / 8. - c.r) * 1.4, .35, 1.), clamp(c.g, 0., 1.), 0., 1.); }`);
  const maker = (name: Surface) => flat({ uColor: { value: 0 } }, `${NOISE} uniform float uColor; void surface(vec2 uv, out float h, out vec3 color, out float rough) { ${SURFACES[name].code} }
    void main() { float h, r; vec3 c; surface(vUv, h, c, r); gl_FragColor = uColor > .5 ? vec4(c, 1.) : vec4(h, r, 0., 1.); }`);
  const makers = new Map(coming.map((name) => [name, maker(name)]));
  early(renderer, cloudy, ...[lumps, facing, shaded, ...makers.values()].map((m) => new THREE.Mesh(TRIANGLE, m)));
  targets.push(cloudy);
  const rand = randomOf(9);
  const cube = new THREE.Data3DTexture(Uint8Array.from({ length: 32 ** 3 }, () => rand() * 256), 32, 32, 32);
  cube.format = THREE.RedFormat; cube.minFilter = cube.magFilter = THREE.LinearFilter; cube.wrapS = cube.wrapT = cube.wrapR = THREE.RepeatWrapping; cube.unpackAlignment = 1; cube.needsUpdate = true;
  return {
    /** Draws the noise. Until then other shaders can start compiling. */ open() { fill(renderer, lumps, cloudy); lumps.dispose(); }, blank: cloudy,
    /** What `READY` needs. */ noise: { uCloudy: { value: cloudy.texture }, uNoise3: { value: cube } },
    surface(name: Surface): Maps {
      const old = done.get(name);
      if (old) return old;
      const { bump } = SURFACES[name];
      const pass = (material: THREE.ShaderMaterial, options: THREE.RenderTargetOptions) => {
        const target = new THREE.WebGLRenderTarget(size, size, { depthBuffer: false, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, ...options });
        fill(renderer, material, target);
        return target;
      };
      const fine: THREE.RenderTargetOptions = { generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, anisotropy: Math.min(8, renderer.capabilities.getMaxAnisotropy()) };
      const made = makers.get(name) ?? maker(name);
      makers.delete(name);
      // First its height and roughness; from those come the light it lets in and the way each point faces.
      const raw = pass(made, { type: THREE.HalfFloatType });
      made.uniforms.uColor!.value = 1;
      // Colors are written in linear light: the card turns them to sRGB, and back when they are read.
      const map = pass(made, { ...fine, colorSpace: THREE.SRGBColorSpace });
      made.dispose();
      facing.uniforms.uRaw!.value = shaded.uniforms.uRaw!.value = raw.texture; facing.uniforms.uBump!.value = bump;
      const [normal, orm] = [pass(facing, fine), pass(shaded, fine)];
      raw.dispose();
      targets.push(map, normal, orm);
      const maps: Maps = { map: map.texture, normal: normal.texture, orm: orm.texture };
      done.set(name, maps);
      return maps;
    },
    dispose() { for (const t of targets) t.dispose(); for (const m of makers.values()) m.dispose(); cube.dispose(); facing.dispose(); shaded.dispose(); },
  };
}
export type Baker = ReturnType<typeof baker>;
