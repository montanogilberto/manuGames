import type { Item } from './kart.ts';
import type { Power } from './powers.ts';
import type { ArcadeId } from './protocol.ts';

/**
 * Skins of the powers, sold for GMUs: each has its own color, picture, shout, glow and one real advantage. Bought once, for every game that has that
 * power. The advantage counts in every match, also between people.
 */
export const SLOTS = {
  velocidad: ['⚡', 'Súper velocidad'], tiro: ['💥', 'Súper tiro'], hielo: ['❄️', 'Hielo'], salto: ['🚀', 'Súper salto'], pastel: ['🥧', 'Pastel volador'], globo: ['🎈', 'Globo de agua'], escudo: ['🫧', 'Escudo'],
  turbo: ['💨', 'Turbo y energía'], robot: ['🤖', 'Robot'], bomba: ['🧩', 'Poder de bloques'], mesa: ['🎲', 'Suerte de mesa'],
} as const;
export type Slot = keyof typeof SLOTS;
export interface Effect {
  slot: Slot; icon: string; name: string; color: number; price: number;
  /** Said when it is used, by the powers that say something. */ shout: string;
  /** The advantage, for the shop. */ gives: string;
  /** Times that it lasts what the usual one does. */ lasts?: number; /** Each one that is found can be used twice. */ twice?: true;
  /** The match begins with one. */ starts?: true; /** While it is on, no attack works. */ immune?: true;
}
export const EFFECTS = {
  unicornio: { slot: 'velocidad', icon: '🦄', name: 'Unicornio', color: 0xff8ad8, price: 150, shout: '¡Modo unicornio!', gives: 'Inmune: nada te frena mientras corres, y dura más.', lasts: 1.5, immune: true },
  cometa: { slot: 'velocidad', icon: '☄️', name: 'Cometa', color: 0x5ea8ff, price: 120, shout: '¡Modo cometa!', gives: 'Empiezas la partida con una súper velocidad.', starts: true },
  estelar: { slot: 'tiro', icon: '🌟', name: 'Estelar', color: 0xb66bff, price: 100, shout: '¡Tiro estelar listo!', gives: 'Empiezas con un súper tiro y lo guardas más tiempo.', starts: true, lasts: 1.6 },
  dragon: { slot: 'tiro', icon: '🐲', name: 'Dragón', color: 0x3ddc6a, price: 150, shout: '¡Tiro de dragón listo!', gives: 'Cada súper tiro se usa dos veces.', twice: true },
  paleta: { slot: 'hielo', icon: '🍧', name: 'Raspado', color: 0xff7ab8, price: 100, shout: '¡Hecho raspado!', gives: 'Congela más tiempo.', lasts: 1.5 },
  gelatina: { slot: 'hielo', icon: '🍮', name: 'Gelatina', color: 0x58e06a, price: 150, shout: '¡Hecho gelatina!', gives: 'Cada hielo se usa dos veces.', twice: true },
  rana: { slot: 'salto', icon: '🐸', name: 'Rana', color: 0x2fbf4a, price: 100, shout: '¡Salto de rana!', gives: 'Empiezas con un súper salto y dura más.', starts: true, lasts: 1.4 },
  canguro: { slot: 'salto', icon: '🦘', name: 'Canguro', color: 0xf0954a, price: 150, shout: '¡Salto de canguro!', gives: 'Inmune mientras saltas, y se usa dos veces.', twice: true, immune: true },
  fresa: { slot: 'pastel', icon: '🍓', name: 'Fresa', color: 0xff86b0, price: 100, shout: '¡Pastel de fresa!', gives: 'Lanzas dos pasteles.', twice: true },
  chocolate: { slot: 'pastel', icon: '🍫', name: 'Chocolate', color: 0x6b3a1e, price: 80, shout: '¡Pastel de chocolate!', gives: 'El rival gira más tiempo.', lasts: 1.5 },
  pintura: { slot: 'globo', icon: '🎨', name: 'Pintura', color: 0xff4fc3, price: 100, shout: '¡Globo de pintura!', gives: 'Lanzas dos globos.', twice: true },
  slime: { slot: 'globo', icon: '🟢', name: 'Slime', color: 0x59d94a, price: 80, shout: '¡Globo de slime!', gives: 'El rival gira más tiempo.', lasts: 1.5 },
  chicle: { slot: 'escudo', icon: '🍬', name: 'Chicle', color: 0xff8fd0, price: 80, shout: '¡Escudo de chicle!', gives: 'El escudo dura el doble.', lasts: 2 },
  dorado: { slot: 'escudo', icon: '👑', name: 'Dorado', color: 0xffc93c, price: 120, shout: '¡Escudo dorado!', gives: 'Empiezas la carrera con un escudo.', starts: true },
  fenix: { slot: 'turbo', icon: '🔥', name: 'Fénix', color: 0xff7a2e, price: 120, shout: '', gives: 'Empiezas lleno y se recarga más rápido.' },
  fantasma: { slot: 'turbo', icon: '👻', name: 'Fantasma', color: 0xb9c8ff, price: 150, shout: '', gives: 'Los golpes y las caídas te frenan mucho menos tiempo.' },
  titan: { slot: 'robot', icon: '🛡️', name: 'Titán', color: 0xffc93c, price: 150, shout: '', gives: 'Empiezas con armadura, y vuelve en cada oleada y al levantarte.' },
  plasma: { slot: 'robot', icon: '🔫', name: 'Plasma', color: 0x4fe3ff, price: 150, shout: '', gives: 'Arma propia: tus disparos pegan 40% más.' },
  fiesta: { slot: 'bomba', icon: '🎆', name: 'Fiesta', color: 0xff5ac8, price: 100, shout: '', gives: 'Empiezas con el poder lleno.' },
  mago: { slot: 'bomba', icon: '🪄', name: 'Mago', color: 0x9a6bff, price: 150, shout: '', gives: 'Cada línea cuenta doble para llenar el poder.' },
  buho: { slot: 'mesa', icon: '🦉', name: 'Búho', color: 0xffe14d, price: 120, shout: '', gives: 'Lotería: tus cartas se marcan solas. Memorama: tu primer error no te quita el turno. Damas: la computadora piensa menos.' },
  trebol: { slot: 'mesa', icon: '🍀', name: 'Trébol', color: 0x35c768, price: 100, shout: '', gives: 'Lotería: empiezas con una casilla marcada. Memorama: empiezas con un par. Damas: la computadora se distrae.' },
} as const satisfies Record<string, Effect>;
export type EffectId = keyof typeof EFFECTS;
export const EFFECT_IDS = Object.keys(EFFECTS) as EffectId[];
export const isEffect = (value: unknown): value is EffectId => typeof value === 'string' && Object.hasOwn(EFFECTS, value);

/** What has skins in each game. */
export const SLOTS_OF: Record<ArcadeId, Slot[]> = {
  kartgmo: ['velocidad', 'pastel', 'globo', 'escudo'], golgmo: ['velocidad', 'tiro', 'hielo'], basketgmo: ['velocidad', 'tiro', 'hielo', 'salto'], patinetagmo: ['velocidad', 'hielo', 'salto'],
  avionesgmo: ['turbo'], pajarosgmo: ['turbo'], bicigmo: ['turbo'], motogmo: ['turbo'], robogmo: ['robot'], bloquesgmo: ['bomba'], mesagmo: ['mesa'],
};
/** The super pass has no skins. */
export const SLOT_OF_POWER: Partial<Record<Power, Slot>> = { rayo: 'velocidad', hielo: 'hielo', canon: 'tiro', fuego: 'tiro', salto: 'salto' };
/** In kartGMO the lightning is another thing: it falls on those in front. */
export const SLOT_OF_ITEM: Partial<Record<Item, Slot>> = { super: 'velocidad', pastel: 'pastel', globo: 'globo', escudo: 'escudo' };
/** The look that is on for a power, among those that are on, or null for the usual one. */
export const effectFor = (using: readonly EffectId[] | undefined, slot: Slot | undefined): Effect | null => { const id = using?.find((e) => EFFECTS[e].slot === slot); return id ? EFFECTS[id] : null; };
