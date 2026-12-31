/** Looks for the avatar. Like nicknames, they come from a list: nobody can upload a picture or write anything. Prices are in GMUs (see coins.ts). */
export const SKINS = {
  clasica: { name: 'Clásica', price: 0, extra: '', paint: '' },
  fuego: { name: 'Fuego', price: 100, extra: '🔥', paint: 'linear-gradient(160deg, #ffb52e, #d9301a)' },
  hielo: { name: 'Hielo', price: 100, extra: '❄️', paint: 'linear-gradient(160deg, #d8f5ff, #3f8fd6)' },
  oro: { name: 'Realeza', price: 500, extra: '👑', paint: 'linear-gradient(160deg, #ffe58a, #b97a06)' },
  galaxia: { name: 'Galaxia', price: 400, extra: '✨', paint: 'radial-gradient(circle at 30% 25%, #a55cff, #2b1a6b 60%, #0c0a26)' },
  selva: { name: 'Selva', price: 150, extra: '🌿', paint: 'linear-gradient(160deg, #9bdc5a, #14623a)' },
  oceano: { name: 'Océano', price: 150, extra: '🌊', paint: 'linear-gradient(160deg, #57e0d0, #0b4f8a)' },
  neon: { name: 'Neón', price: 300, extra: '⚡', paint: 'linear-gradient(135deg, #ff3fb4, #4a35ff 55%, #18e0ff)' },
  gala: { name: 'Gala', price: 200, extra: '🎩', paint: 'linear-gradient(160deg, #6b7280, #15171b)' },
  musica: { name: 'Música', price: 200, extra: '🎧', paint: 'linear-gradient(160deg, #ff8fb1, #8a2be2)' },
  campeon: { name: 'Campeón', price: 300, extra: '🏆', paint: 'linear-gradient(135deg, #1f9d55, #f4f5f7 50%, #d9301a)' },
  fiesta: { name: 'Fiesta', price: 250, extra: '🎉', paint: 'conic-gradient(#ff6b61, #ffc53d, #2fd185, #57b6ff, #c77dff, #ff6b61)' },
} as const;
export type SkinId = keyof typeof SKINS;
export const PLAIN: SkinId = 'clasica';
export const isSkin = (value: unknown): value is SkinId => typeof value === 'string' && Object.hasOwn(SKINS, value);
