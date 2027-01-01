/** Powers of golGMO, basketGMO and patinetaGMO: capsules that appear on the ground, are kept one at a time and are used with a button. Everyone finds the same ones; what a skin adds is in effects.ts. */
export type Power = 'rayo' | 'hielo' | 'canon' | 'fuego' | 'salto' | 'pase';
export const POWERS: Record<Power, { icon: string; name: string; color: number; /** Shouted when it is used. */ shout: string }> = {
  rayo: { icon: '⚡', name: 'Rayo', color: 0xffd23c, shout: '¡Súper velocidad!' },
  hielo: { icon: '❄️', name: 'Hielo', color: 0x6fd6ff, shout: '¡Congelado!' },
  canon: { icon: '💥', name: 'Súper tiro', color: 0xff6a3c, shout: '¡Súper tiro listo!' },
  fuego: { icon: '🔥', name: 'Súper tiro', color: 0xff8a1f, shout: '¡Súper tiro listo!' },
  salto: { icon: '🚀', name: 'Súper salto', color: 0x7dff8a, shout: '¡Súper salto!' },
  pase: { icon: '🎯', name: 'Súper pase', color: 0x4dffc3, shout: '¡Súper pase listo!' },
};
/** What a player has on, as bits. */
export const [FAST, SHOT, ICE, LEAP, PASS] = [1, 2, 4, 8, 16];
export interface PowersView {
  /** id, x, z and kind of what is on the ground. */ gifts: [number, number, number, Power][];
  /** What this person keeps, to use it when they want. */ mine: Power | '';
  /** Bits of each seat. */ on: number[];
  /** The last one used: its number, who, and what. */ last: [n: number, who: number, what: Power] | null;
}
