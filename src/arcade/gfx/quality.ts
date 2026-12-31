/** How much the 3D games ask of the graphics card. The person can choose; otherwise the page does, and keeps adjusting. */
export type Tier = 'low' | 'medium' | 'high';
export type Choice = 'auto' | Tier;
export const CHOICES: Record<Choice, string> = { auto: 'Automáticos', low: 'Bajos', medium: 'Medios', high: 'Altos' };

export interface Quality {
  tier: Tier; /** Most pixels per point of the screen. */ ratio: number; samples: number;
  /** Side of each shadow map; 0 turns them off. */ shadow: number; /** Meters with shadows. */ reach: number;
  /** Samples of the ambient occlusion; 0 turns it off. */ ao: number; rays: boolean; /** Steps through fog and light beams; 0 turns them off. */ volume: number;
  /** Side of each face of the sky, and steps through its clouds. */ sky: number; clouds: number;
  texture: number; particles: number; /** Share of the plants and the crowd. */ detail: number; /** Squares on each side of the land. */ land: number;
}
const TIERS: Record<Tier, Quality> = {
  low: { tier: 'low', ratio: 1, samples: 2, shadow: 0, reach: 0, ao: 0, rays: false, volume: 0, sky: 512, clouds: 40, texture: 256, particles: 500, detail: 0.35, land: 110 },
  medium: { tier: 'medium', ratio: 1.25, samples: 4, shadow: 1024, reach: 90, ao: 6, rays: true, volume: 8, sky: 768, clouds: 52, texture: 512, particles: 1400, detail: 0.65, land: 160 },
  high: { tier: 'high', ratio: 1.5, samples: 4, shadow: 2048, reach: 150, ao: 10, rays: true, volume: 14, sky: 1024, clouds: 64, texture: 1024, particles: 3000, detail: 1, land: 220 },
};
const ORDER: readonly Tier[] = ['low', 'medium', 'high'];

const KEY = 'manugames.graphics';
/** `learned`: the most this device could hold, from earlier matches. */
interface Saved { choice?: Choice; learned?: Tier }
const load = (): Saved => { try { return JSON.parse(localStorage.getItem(KEY) || '{}') as Saved; } catch { return {}; } };
const save = (change: Saved) => { try { localStorage.setItem(KEY, JSON.stringify({ ...load(), ...change })); } catch { /* only for this match */ } };
export const choiceOf = (): Choice => { const { choice } = load(); return choice && Object.hasOwn(CHOICES, choice) ? choice : 'auto'; };
/** Choosing starts over with what was learned. */
export const choose = (choice: Choice): void => { try { localStorage.setItem(KEY, JSON.stringify({ choice })); } catch { /* not saved */ } };

function guess(gpu: string): Tier {
  if (/swiftshader|llvmpipe|software|basic render/i.test(gpu)) return 'low';
  const { deviceMemory = 8 } = navigator as { deviceMemory?: number };
  if (matchMedia('(pointer: coarse)').matches) return deviceMemory <= 3 || navigator.hardwareConcurrency <= 4 ? 'low' : 'medium';
  return /intel|mali|adreno|powervr/i.test(gpu) && !/arc/i.test(gpu) ? 'medium' : 'high';
}
export function qualityFor(gpu: string): Quality {
  const choice = choiceOf();
  if (choice !== 'auto') return TIERS[choice];
  const { learned } = load();
  const best = guess(gpu);
  return TIERS[learned && ORDER.includes(learned) ? ORDER[Math.min(ORDER.indexOf(learned), ORDER.indexOf(best))]! : best];
}

/** Watches the time between frames and says how much of the resolution to draw. */
export class Governor {
  scale = 1;
  /** Effects that can be left out while playing: 0 none, 1 the volumes, 2 also occlusion and rays. */
  shed = 0;
  private readonly tier: Tier;
  private frames = 0;
  private spent = 0;
  private good = 0;
  private bad = 0;
  private stuck = 0;
  private top = 1;
  /** Seconds of the match not judged yet: at the start the browser is still sending everything to the graphics card. */
  private start = 3;
  /** Good seconds in a row before trying more again. It doubles with each failure, so that it does not go up and down all the time. */
  private patience = 10;
  constructor(tier: Tier) { this.tier = tier; }
  /** true = something changed. */
  frame(ms: number): boolean {
    // One long wait is a tab that was hidden, or the browser busy with something else. Several in a row are a device that cannot keep up.
    if (ms > 250) {
      this.frames = this.spent = 0;
      if (++this.stuck < 5 || document.hidden) return false;
      this.stuck = 0;
      if (this.scale <= 0.6 && this.shed === 2) return false;
      this.scale = 0.6; this.top = 0.6; this.shed = 2;
      return true;
    }
    this.stuck = 0;
    this.frames++; this.spent += ms;
    if (this.spent < 1000) return false;
    const mean = this.spent / this.frames;
    this.frames = this.spent = 0;
    if (this.start > 0) { this.start--; return false; }
    if (mean > 19.5) {
      if (this.good) this.patience = Math.min(160, this.patience * 2);
      this.good = 0;
      if (this.scale > 0.62) { this.top = Math.max(0.6, this.scale - 0.02); this.scale = Math.max(0.6, this.scale * (mean > 28 ? 0.72 : 0.86)); return true; }
      if (this.shed < 2) { this.shed++; return true; }
      // Not even so: the next match starts lower. Changing now would stop the game for a second.
      if (++this.bad === 4 && this.tier !== 'low' && choiceOf() === 'auto') save({ learned: ORDER[ORDER.indexOf(this.tier) - 1]! });
      return false;
    }
    this.bad = 0;
    // It goes back up slowly: first the resolution, then the effects.
    if (mean >= 17.4 || ++this.good % this.patience || (this.scale === 1 && !this.shed)) return false;
    if (this.scale < this.top) this.scale = Math.min(this.top, this.scale + 0.12);
    else if (this.shed) this.shed--;
    else { this.top = 1; this.scale = Math.min(1, this.scale + 0.12); }
    return true;
  }
}
