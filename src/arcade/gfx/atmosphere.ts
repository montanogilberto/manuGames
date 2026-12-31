/** Light of the sky: Rayleigh scattering (the air), Mie scattering (haze) and ozone, in kilometers. The same numbers feed the shader of the sky, the sun and the haze of the distance, so all three match. */
export type Rgb = [number, number, number];
export interface Air { /** Height of the sun, in degrees. */ height: number; /** Direction of the sun, in degrees from +Z to +X. */ turn: number; /** How much haze: 1 is a clear day. */ haze: number; /** Light of the sky at large; 1 is the real one. */ power: number }

export const EARTH = 6360;
const TOP = 6420;
export const RAYLEIGH: Rgb = [0.0058, 0.0135, 0.0331];
export const MIE = 0.0042;
const OZONE: Rgb = [0.00065, 0.00188, 0.000085];
const SUN = 20;

export function sunOf({ height, turn }: Air): Rgb {
  const [h, t] = [(height * Math.PI) / 180, (turn * Math.PI) / 180];
  return [Math.sin(t) * Math.cos(h), Math.sin(h), Math.cos(t) * Math.cos(h)];
}
/** Kilometers to the edge of a sphere, from inside it. */
const exit = (y: number, dy: number, r: number) => { const b = y * dy; return -b + Math.sqrt(Math.max(0, b * b - y * y + r * r)); };
/** Air crossed toward the sun: Rayleigh and Mie. */
function depthTo(h0: number, dy: number, steps: number): [number, number] {
  const y = EARTH + h0;
  const step = exit(y, dy, TOP) / steps;
  let [r, m] = [0, 0];
  for (let i = 0; i < steps; i++) { const t = (i + 0.5) * step; const h = Math.max(0, Math.sqrt(y * y + t * t + 2 * y * t * dy) - EARTH); r += Math.exp(-h / 8) * step; m += Math.exp(-h / 1.2) * step; }
  return [r, m];
}
const through = (r: number, m: number, haze: number): Rgb => RAYLEIGH.map((b, i) => Math.exp(-(b * r + MIE * haze * 1.1 * m + OZONE[i]! * r * 1.6))) as Rgb;

/** Color of the sunlight that arrives, 1 being the light outside the air. */
export const sunlight = (air: Air): Rgb => through(...depthTo(0.1, Math.max(0.005, sunOf(air)[1]), 24), air.haze);

/** Color of the sky in one direction. Same sum as `SKY`, below. */
export function skyColor(air: Air, dir: Rgb): Rgb {
  const sun = sunOf(air);
  const dy = Math.max(0.004, dir[1]);
  const mu = dir[0] * sun[0] + dir[1] * sun[1] + dir[2] * sun[2];
  const [phaseR, phaseM] = [0.0597 * (1 + mu * mu), phase(mu, 0.76)];
  const y = EARTH + 0.1;
  const step = exit(y, dy, TOP) / 24;
  const out: Rgb = [0, 0, 0];
  let [r, m] = [0, 0];
  for (let i = 0; i < 24; i++) {
    const t = (i + 0.5) * step;
    const h = Math.max(0, Math.sqrt(y * y + t * t + 2 * y * t * dy) - EARTH);
    const [dr, dm] = [Math.exp(-h / 8) * step, Math.exp(-h / 1.2) * step];
    r += dr; m += dm;
    const [lr, lm] = depthTo(h, Math.max(0.005, sun[1]), 6);
    const light = through(r + lr, m + lm, air.haze);
    for (const c of [0, 1, 2] as const) out[c] += light[c] * (RAYLEIGH[c] * dr * (phaseR + 0.018) + MIE * air.haze * dm * phaseM);
  }
  return out.map((v) => v * SUN * air.power) as Rgb;
}
const phase = (mu: number, g: number) => ((1 - g * g) / (4 * Math.PI)) / (1 + g * g - 2 * g * mu) ** 1.5;

const vec = (c: readonly number[]) => `vec3(${c.map((v) => v.toFixed(8)).join(', ')})`;
/** `vec3 skyColor(vec3 dir)` in GLSL. Needs the uniforms uSun, uHaze and uPower. */
export const SKY = /* glsl */`
uniform vec3 uSun; uniform float uHaze; uniform float uPower;
float skyExit(float y, float dy, float r) { float b = y * dy; return -b + sqrt(max(0., b * b - y * y + r * r)); }
float hg(float mu, float g) { return (1. - g * g) / 12.5664 / pow(1. + g * g - 2. * g * mu, 1.5); }
vec2 airTo(float h0, float dy) {
  float y = ${EARTH}. + h0; float s = skyExit(y, dy, ${TOP}.) / 6.; vec2 d = vec2(0.);
  for (int i = 0; i < 6; i++) { float t = (float(i) + .5) * s; float h = max(0., sqrt(y * y + t * t + 2. * y * t * dy) - ${EARTH}.); d += exp(-h / vec2(8., 1.2)) * s; }
  return d;
}
vec3 airLeft(vec2 d) { return exp(-(${vec(RAYLEIGH)} * d.x + ${MIE} * uHaze * 1.1 * d.y + ${vec(OZONE)} * d.x * 1.6)); }
vec3 skyColor(vec3 dir) {
  float dy = max(.004, dir.y); float mu = dot(dir, uSun);
  float pr = .0597 * (1. + mu * mu); float pm = hg(mu, .76);
  float y = ${EARTH}.1; float s = skyExit(y, dy, ${TOP}.) / 24.;
  vec3 sum = vec3(0.); vec2 d = vec2(0.);
  for (int i = 0; i < 24; i++) {
    float t = (float(i) + .5) * s; float h = max(0., sqrt(y * y + t * t + 2. * y * t * dy) - ${EARTH}.);
    vec2 k = exp(-h / vec2(8., 1.2)) * s; d += k;
    sum += airLeft(d + airTo(h, max(.005, uSun.y))) * (${vec(RAYLEIGH)} * k.x * (pr + .018) + ${MIE} * uHaze * k.y * pm);
  }
  return sum * ${SUN}. * uPower;
}`;
