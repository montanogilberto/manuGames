/** How the tires of kartGMO hold the road. The page and the server run the same numbers inside `drive`, and the page also uses them for the marks and the noise. */

/** How fast the sideways speed is lost, per second. The tires hold well while they slip a little; pushed beyond that they let go, and slide until they catch again. */
export function sideGrip(side: number, drifting: boolean, soft: boolean): number {
  if (drifting) return soft ? 1.8 : 2.2;
  const t = Math.max(0, Math.min(1, (Math.abs(side) - 6.5) / 8));
  const hold = 8 - 3 * t * t * (3 - 2 * t);
  // Grass, sand and snow give way under the tire.
  return soft ? hold * 0.62 : hold;
}

/** How much the tires are rubbing, from 0 to 1: sideways speed that they are fighting, wheels stopped by the brake, or wheels that spin when leaving. */
export function rubbing(side: number, ahead: number, gas: boolean, brake: boolean, spinning: boolean): number {
  const slide = Math.max(0, Math.abs(side) - 2.6) / 6;
  const lock = brake && ahead > 5 ? 0.55 : 0;
  const burn = gas && ahead > 0.4 && ahead < 7 ? 0.5 * (1 - ahead / 7) : 0;
  return Math.min(1, Math.max(slide, lock, burn, spinning && Math.abs(ahead) + Math.abs(side) > 4 ? 0.9 : 0));
}
