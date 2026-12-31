import type { ArcadeId, Options } from './protocol.ts';

/**
 * What a player wins over time in every game that lives here: levels, goals of the day, a campaign and looks. The rules are the same for all;
 * each game only fills its entry in LOOPS. Nothing here gives an advantage in a match, and nothing is sold for real money.
 */

/** Progress in one game. It travels signed inside the wallet (see server/coins.ts), so its names are short. */
export interface Progress {
  /** Experience. */ x: number; /** Matches, and matches won. */ m: number; w: number; /** Stages passed. */ s: number;
  /** Looks bought, and the one worn. */ k: LookId[]; on: LookId;
  /** Day of the goals, and how much of each is done. */ d: number; g: [number, number, number];
}
export const newProgress = (): Progress => ({ x: 0, m: 0, w: 0, s: 0, k: [], on: 'clasico', d: 0, g: [0, 0, 0] });

/** The day changes at midnight in central Mexico, for everyone. */
export const dayOf = (ms: number): number => Math.floor((ms - 6 * 3_600_000) / 86_400_000);

/** Experience to go from one level to the next: 60, 90, 120… */
const stepOf = (level: number) => 30 + level * 30;
export const TOP_LEVEL = 50;
export function levelOf(xp: number): { level: number; /** Experience since this level began, and how much it takes. */ have: number; need: number } {
  let [level, have] = [1, xp];
  while (level < TOP_LEVEL && have >= stepOf(level)) { have -= stepOf(level); level++; }
  return { level, have: Math.min(have, stepOf(level)), need: stepOf(level) };
}
const RANKS = [[1, 'Novato'], [5, 'Conocido'], [10, 'Veterano'], [20, 'Experto'], [35, 'Maestro'], [50, 'Leyenda']] as const;
export const rankOf = (level: number): string => RANKS.findLast(([from]) => level >= from)![1];

/** Colors for the kart, plane, bird, pieces… One line here is a new look in every game. Each comes from a level, from the campaign, or from GMUs. */
export const LOOKS = {
  clasico: { name: 'Clásico', main: 0, second: 0, trail: 0 },
  coral: { name: 'Coral', main: 0xff6f61, second: 0xfff1e6, trail: 0xff9d8a, level: 2 },
  esmeralda: { name: 'Esmeralda', main: 0x12a37a, second: 0xd8fff0, trail: 0x4ff0b8, level: 4 },
  medianoche: { name: 'Medianoche', main: 0x25306b, second: 0x9fb4ff, trail: 0x7f95ff, level: 7 },
  oro: { name: 'Oro', main: 0xe0a21a, second: 0x3a2a08, trail: 0xffd56b, level: 12 },
  campeon: { name: 'Campeón', main: 0xf4f5f7, second: 0xd9301a, trail: 0x1f9d55, stage: 8 },
  neon: { name: 'Neón', main: 0xff2fae, second: 0x19e3ff, trail: 0x19e3ff, price: 120 },
  galaxia: { name: 'Galaxia', main: 0x6a35d9, second: 0xffc4f7, trail: 0xc58bff, price: 200 },
} as const satisfies Record<string, Look>;
interface Look { name: string; main: number; second: number; trail: number; level?: number; stage?: number; price?: number }
export type LookId = keyof typeof LOOKS;
export const isLook = (value: unknown): value is LookId => typeof value === 'string' && Object.hasOwn(LOOKS, value);
export const lookOf = (id: LookId): Look => LOOKS[id];
export function ownsLook(p: Progress, id: LookId): boolean {
  const look = lookOf(id);
  if (look.price) return p.k.includes(id);
  return levelOf(p.x).level >= (look.level ?? 0) && p.s >= (look.stage ?? 0);
}

/** What it takes to pass a stage. */
export interface Aim { win?: true; /** Place or better. */ place?: number; /** At least this score, in one match. */ score?: number }
export interface Stage { name: string; options: Options; aim: Aim; /** How well the computer plays, from 0 to 1. */ skill: number; /** What this stage counts, when the game counts several things. */ unit?: Loop['unit'] }

interface Loop {
  /** What this game counts (see `Outcome.score`). */ unit: [one: string, many: string]; /** Experience for each. */ worth: number;
  /** A good day of that. */ daily: number; /** What the look changes. */ wears: string; stages: Stage[];
}
const juntas = { sides: 'juntas' };
/** To add stages, add lines: the league goes on from them. */
export const LOOPS: Record<ArcadeId, Loop> = {
  kartgmo: {
    unit: ['rival superado', 'rivales superados'], worth: 5, daily: 8, wears: 'tu kart',
    stages: [
      { name: 'Primer paseo', options: { track: 'costa', laps: '2' }, aim: { place: 4 }, skill: 0.1 },
      { name: 'Brisa del mar', options: { track: 'costa', laps: '3' }, aim: { place: 3 }, skill: 0.3 },
      { name: 'Arena caliente', options: { track: 'desierto', laps: '2' }, aim: { place: 3 }, skill: 0.35 },
      { name: 'Camino helado', options: { track: 'nieve', laps: '2' }, aim: { place: 3 }, skill: 0.4 },
      { name: 'Copa Costa', options: { track: 'costa', laps: '3' }, aim: { win: true }, skill: 0.5 },
      { name: 'Copa Desierto', options: { track: 'desierto', laps: '3' }, aim: { win: true }, skill: 0.6 },
      { name: 'Copa Nieve', options: { track: 'nieve', laps: '3' }, aim: { win: true }, skill: 0.65 },
      { name: 'Gran final', options: { track: 'desierto', laps: '5' }, aim: { win: true }, skill: 0.75 },
    ],
  },
  golgmo: {
    unit: ['gol', 'goles'], worth: 6, daily: 5, wears: 'tus tenis',
    stages: [
      { name: 'Cascarita', options: { size: '1', minutes: '2', ...juntas }, aim: { score: 1 }, skill: 0 },
      { name: 'En pareja', options: { size: '2', minutes: '2', ...juntas }, aim: { win: true }, skill: 0.15 },
      { name: 'Barrio contra barrio', options: { size: '3', minutes: '2', ...juntas }, aim: { win: true }, skill: 0.25 },
      { name: 'Goleador', options: { size: '1', minutes: '3', ...juntas }, aim: { score: 3 }, skill: 0.35 },
      { name: 'Cuartos de final', options: { size: '2', minutes: '3', ...juntas }, aim: { win: true }, skill: 0.5 },
      { name: 'Semifinal', options: { size: '3', minutes: '3', ...juntas }, aim: { win: true }, skill: 0.6 },
      { name: 'Doblete', options: { size: '2', minutes: '3', ...juntas }, aim: { win: true, score: 2 }, skill: 0.65 },
      { name: 'La final', options: { size: '3', minutes: '5', ...juntas }, aim: { win: true }, skill: 0.75 },
    ],
  },
  basketgmo: {
    unit: ['punto', 'puntos'], worth: 2, daily: 24, wears: 'tus tenis',
    stages: [
      { name: 'Retas en el muelle', options: { size: '1', minutes: '2', ...juntas }, aim: { score: 4 }, skill: 0 },
      { name: 'Buen pase', options: { size: '2', minutes: '2', ...juntas }, aim: { win: true }, skill: 0.15 },
      { name: 'Quinteta corta', options: { size: '3', minutes: '2', ...juntas }, aim: { win: true }, skill: 0.25 },
      { name: 'Mano caliente', options: { size: '1', minutes: '3', ...juntas }, aim: { score: 12 }, skill: 0.35 },
      { name: 'Cuartos de final', options: { size: '2', minutes: '3', ...juntas }, aim: { win: true }, skill: 0.5 },
      { name: 'Semifinal', options: { size: '3', minutes: '3', ...juntas }, aim: { win: true }, skill: 0.6 },
      { name: 'Figura del partido', options: { size: '2', minutes: '3', ...juntas }, aim: { win: true, score: 10 }, skill: 0.65 },
      { name: 'La final', options: { size: '3', minutes: '5', ...juntas }, aim: { win: true }, skill: 0.75 },
    ],
  },
  avionesgmo: {
    unit: ['aro o acierto', 'aros y aciertos'], worth: 1, daily: 60, wears: 'tu avión',
    stages: [
      { name: 'Primer vuelo', options: { map: 'islas', play: 'carrera', laps: '1' }, aim: { place: 4 }, skill: 0.1 },
      { name: 'Vuelta a las islas', options: { map: 'islas', play: 'carrera', laps: '2' }, aim: { place: 3 }, skill: 0.3 },
      { name: 'Pintura fresca', options: { map: 'islas', play: 'combate', minutes: '2' }, aim: { score: 3 }, skill: 0.25 },
      { name: 'Entre paredes', options: { map: 'canon', play: 'carrera', laps: '2' }, aim: { place: 2 }, skill: 0.45 },
      { name: 'Duelo en el cañón', options: { map: 'canon', play: 'combate', minutes: '2' }, aim: { place: 2 }, skill: 0.5 },
      { name: 'Aire helado', options: { map: 'glaciar', play: 'carrera', laps: '3' }, aim: { win: true }, skill: 0.55 },
      { name: 'Tormenta de color', options: { map: 'glaciar', play: 'combate', minutes: '3' }, aim: { win: true }, skill: 0.65 },
      { name: 'As del aire', options: { map: 'canon', play: 'carrera', laps: '3' }, aim: { win: true }, skill: 0.75 },
    ],
  },
  pajarosgmo: {
    unit: ['pez entregado', 'peces entregados'], worth: 3, daily: 15, wears: 'tu plumaje',
    stages: [
      { name: 'Fuera del nido', options: { map: 'islas', minutes: '2' }, aim: { score: 2 }, skill: 0.1 },
      { name: 'Buena pesca', options: { map: 'islas', minutes: '2' }, aim: { score: 5 }, skill: 0.3 },
      { name: 'Río arriba', options: { map: 'canon', minutes: '2' }, aim: { place: 3 }, skill: 0.35 },
      { name: 'Aguas frías', options: { map: 'glaciar', minutes: '2' }, aim: { place: 3 }, skill: 0.45 },
      { name: 'Reina de las islas', options: { map: 'islas', minutes: '3' }, aim: { win: true }, skill: 0.5 },
      { name: 'Sombra del cañón', options: { map: 'canon', minutes: '3' }, aim: { win: true }, skill: 0.6 },
      { name: 'Ala de hielo', options: { map: 'glaciar', minutes: '3' }, aim: { win: true }, skill: 0.65 },
      { name: 'La gran migración', options: { map: 'islas', minutes: '5' }, aim: { win: true, score: 12 }, skill: 0.75 },
    ],
  },
  bloquesgmo: {
    unit: ['línea', 'líneas'], worth: 1, daily: 30, wears: 'el marco de tu tablero',
    stages: [
      { name: 'Primeras líneas', options: { minutes: '2' }, aim: { score: 4 }, skill: 0.5 },
      { name: 'Buen ritmo', options: { minutes: '2' }, aim: { score: 8 }, skill: 0.5 },
      { name: 'Sin prisa', options: { minutes: '3' }, aim: { score: 14 }, skill: 0.5 },
      { name: 'Todo encaja', options: { minutes: '2' }, aim: { score: 12 }, skill: 0.5 },
      { name: 'Arquitecto', options: { minutes: '3' }, aim: { score: 20 }, skill: 0.5 },
      { name: 'Contra el reloj', options: { minutes: '2' }, aim: { score: 16 }, skill: 0.5 },
      { name: 'Resistencia', options: { minutes: '5' }, aim: { score: 38 }, skill: 0.5 },
      { name: 'Obra maestra', options: { minutes: '3' }, aim: { score: 28 }, skill: 0.5 },
    ],
  },
  mesagmo: {
    unit: ['carta, par o captura', 'cartas, pares y capturas'], worth: 1, daily: 25, wears: 'el borde de tu mesa',
    stages: [
      { name: 'Corre y se va', options: { play: 'loteria', win: 'linea', pace: 'lento' }, aim: { score: 4 }, skill: 0.1, unit: ['carta', 'cartas'] },
      { name: 'Buena memoria', options: { play: 'memorama', pairs: '8' }, aim: { win: true }, skill: 0.1 },
      { name: 'Primera captura', options: { play: 'damas' }, aim: { score: 4 }, skill: 0.1, unit: ['captura', 'capturas'] },
      { name: '¡Lotería!', options: { play: 'loteria', win: 'linea', pace: 'normal' }, aim: { win: true }, skill: 0.35 },
      { name: 'Doce pares', options: { play: 'memorama', pairs: '12' }, aim: { win: true }, skill: 0.45 },
      { name: 'Coronada', options: { play: 'damas' }, aim: { win: true }, skill: 0.35 },
      { name: 'Tabla llena', options: { play: 'loteria', win: 'llena', pace: 'rapido' }, aim: { win: true }, skill: 0.6 },
      { name: 'Memoria de elefante', options: { play: 'memorama', pairs: '15' }, aim: { win: true }, skill: 0.75 },
    ],
  },
  bicigmo: {
    unit: ['rival superado', 'rivales superados'], worth: 5, daily: 8, wears: 'tu bici',
    stages: [
      { name: 'Primeros pedales', options: { track: 'bahia', laps: '1' }, aim: { place: 4 }, skill: 0.1 },
      { name: 'Brisa de la bahía', options: { track: 'bahia', laps: '2' }, aim: { place: 3 }, skill: 0.3 },
      { name: 'Cuesta arriba', options: { track: 'canon', laps: '1' }, aim: { place: 3 }, skill: 0.35 },
      { name: 'Aire frío', options: { track: 'fiordo', laps: '2' }, aim: { place: 3 }, skill: 0.4 },
      { name: 'Copa Bahía', options: { track: 'bahia', laps: '2' }, aim: { win: true }, skill: 0.5 },
      { name: 'Copa Cañón', options: { track: 'canon', laps: '2' }, aim: { win: true }, skill: 0.6 },
      { name: 'Copa Fiordo', options: { track: 'fiordo', laps: '2' }, aim: { win: true }, skill: 0.65 },
      { name: 'La gran vuelta', options: { track: 'canon', laps: '3' }, aim: { win: true }, skill: 0.75 },
    ],
  },
  motogmo: {
    unit: ['pirueta', 'piruetas'], worth: 4, daily: 10, wears: 'tu moto',
    stages: [
      { name: 'Primer salto', options: { track: 'canon', laps: '2' }, aim: { score: 1 }, skill: 0.1 },
      { name: 'Arena y rampas', options: { track: 'bahia', laps: '2' }, aim: { place: 4 }, skill: 0.25 },
      { name: 'De cabeza', options: { track: 'canon', laps: '2' }, aim: { score: 3 }, skill: 0.3 },
      { name: 'Hielo en las ruedas', options: { track: 'fiordo', laps: '2' }, aim: { place: 3 }, skill: 0.4 },
      { name: 'Copa Cañón', options: { track: 'canon', laps: '3' }, aim: { win: true }, skill: 0.5 },
      { name: 'Acróbata', options: { track: 'bahia', laps: '3' }, aim: { place: 3, score: 6 }, skill: 0.55 },
      { name: 'Copa Fiordo', options: { track: 'fiordo', laps: '3' }, aim: { win: true }, skill: 0.65 },
      { name: 'Gran final', options: { track: 'canon', laps: '5' }, aim: { win: true, score: 8 }, skill: 0.75 },
    ],
  },
  patinetagmo: {
    unit: ['truco', 'trucos'], worth: 1, daily: 45, wears: 'tu patineta',
    stages: [
      { name: 'Primeros trucos', options: { park: 'playa', minutes: '1' }, aim: { score: 3 }, skill: 0.1 },
      { name: 'Tarde de playa', options: { park: 'playa', minutes: '2' }, aim: { score: 10 }, skill: 0.25 },
      { name: 'Sombra de palmeras', options: { park: 'oasis', minutes: '2' }, aim: { place: 3 }, skill: 0.35 },
      { name: 'Sobre hielo', options: { park: 'hielo', minutes: '2' }, aim: { place: 3 }, skill: 0.45 },
      { name: 'Dueño de la playa', options: { park: 'playa', minutes: '2' }, aim: { win: true }, skill: 0.5 },
      { name: 'Sin parar', options: { park: 'oasis', minutes: '3' }, aim: { score: 25 }, skill: 0.55 },
      { name: 'Rey del hielo', options: { park: 'hielo', minutes: '3' }, aim: { win: true }, skill: 0.65 },
      { name: 'Leyenda del parque', options: { park: 'oasis', minutes: '3' }, aim: { win: true, score: 25 }, skill: 0.75 },
    ],
  },
  // Provisional: roboGMO is not in the menu yet (see `soon` in src/games.ts). Its numbers are set when the game is ready.
  robogmo: {
    unit: ['punto', 'puntos'], worth: 1, daily: 30, wears: 'tu robot',
    stages: [
      { name: 'Encendido', options: { mode: 'oleadas', arena: 'isla' }, aim: { score: 1 }, skill: 0.1 },
      { name: 'Defensa de la isla', options: { mode: 'oleadas', arena: 'isla' }, aim: { win: true }, skill: 0.2 },
      { name: 'Entre ruinas', options: { mode: 'todos', arena: 'ruinas' }, aim: { place: 3 }, skill: 0.3 },
      { name: 'Guardia de hielo', options: { mode: 'oleadas', arena: 'glaciar' }, aim: { win: true }, skill: 0.4 },
      { name: 'Último en pie', options: { mode: 'todos', arena: 'isla' }, aim: { win: true }, skill: 0.5 },
      { name: 'Ruinas sitiadas', options: { mode: 'oleadas', arena: 'ruinas' }, aim: { win: true }, skill: 0.6 },
      { name: 'Duelo helado', options: { mode: 'todos', arena: 'glaciar' }, aim: { win: true }, skill: 0.65 },
      { name: 'El coloso', options: { mode: 'oleadas', arena: 'ruinas' }, aim: { win: true }, skill: 0.75 },
    ],
  },
};

/** Stage number `n`, from 0. After the campaign comes the league: the same places, harder each time, without an end. */
export function stageOf(game: ArcadeId, n: number): Stage {
  const { stages } = LOOPS[game];
  const base = stages[n % stages.length]!;
  if (n < stages.length) return base;
  const beyond = n - stages.length + 1;
  const more = 1 + Math.min(1, beyond * 0.04);
  // Whoever got this far wins: from here on, winning is always asked, where there is someone to beat.
  const aim: Aim = game === 'bloquesgmo' ? { score: Math.round(base.aim.score! * more) } : { win: true };
  return { name: `Liga ${beyond}`, options: base.options, aim, skill: Math.min(1, 0.7 + beyond * 0.02) };
}
export const campaignDone = (game: ArcadeId, p: Progress): boolean => p.s >= LOOPS[game].stages.length;
export function aimText(game: ArcadeId, { aim: { win, place, score }, unit = LOOPS[game].unit }: Stage): string {
  const parts = [win ? 'Gana' : place ? `Termina entre los primeros ${place}` : '', score ? `${win || place ? 'con' : 'Consigue'} ${score} ${unit[score === 1 ? 0 : 1]} o más` : ''].filter(Boolean);
  return parts.join(' ');
}
export const reached = (aim: Aim, r: { won: boolean; place: number; score: number }): boolean => (!aim.win || r.won) && (!aim.place || r.place <= aim.place) && (!aim.score || r.score >= aim.score);

/** Events change by themselves every week, in this order. To plan another, add a line. */
export interface Event { name: string; text: string; /** Double experience here. */ games: ArcadeId[]; /** The bonus for playing with someone is larger. */ friends?: true }
export const EVENTS: readonly Event[] = [
  { name: 'Semana del aire', text: 'Doble experiencia en avionesGMO y pajarosGMO.', games: ['avionesgmo', 'pajarosgmo'] },
  { name: 'Semana de la cancha', text: 'Doble experiencia en golGMO y basketGMO.', games: ['golgmo', 'basketgmo'] },
  { name: 'Semana en equipo', text: 'El bono por jugar con alguien vale el doble en todos los juegos.', games: [], friends: true },
  { name: 'Semana de motores', text: 'Doble experiencia en kartGMO y avionesGMO.', games: ['kartgmo', 'avionesgmo'] },
  { name: 'Semana de mesa', text: 'Doble experiencia en bloquesGMO y mesaGMO.', games: ['bloquesgmo', 'mesagmo'] },
];
/** Weeks start on Monday: day 4 was one. */
const weekOf = (day: number) => Math.floor((day - 4) / 7);
export const eventOf = (day: number): Event => EVENTS[weekOf(day) % EVENTS.length]!;
/** Days left, counting today. */
export const eventLeft = (day: number): number => 7 - ((day - 4) % 7);

/** Three goals per game and day, the same for everyone. */
export interface Goal { text: string; need: number; counts: (m: Played) => number }
export function goalsOf(game: ArcadeId, day: number): [Goal, Goal, Goal] {
  const turn = day + Object.keys(LOOPS).indexOf(game);
  const matches = 2 + (turn % 2);
  const { daily, unit } = LOOPS[game];
  const need = Math.max(1, Math.round(daily * [0.7, 1, 1.3][turn % 3]!));
  const social = turn % 3 === 1;
  return [
    { text: `Juega ${matches} partidas`, need: matches, counts: () => 1 },
    social ? { text: 'Juega una partida con otra persona', need: 1, counts: (m) => (m.together ? 1 : 0) }
      : game === 'bloquesgmo' ? { text: `Haz ${Math.round(daily / 3)} líneas en una partida`, need: 1, counts: (m) => (m.score >= Math.round(daily / 3) ? 1 : 0) }
        : { text: 'Gana una partida', need: 1, counts: (m) => (m.won ? 1 : 0) },
    { text: `Suma ${need} ${unit[need === 1 ? 0 : 1]}`, need, counts: (m) => m.score },
  ];
}
export const GOAL_COINS = 10;
export const STAGE_COINS = 20;
export const CAMPAIGN_COINS = 100;

/** A finished match, as the server saw it. */
export interface Played { game: ArcadeId; day: number; won: boolean; score: number; /** With at least one other person. */ together: boolean; /** Number of the stage that was passed, or null. */ stage: number | null }
/** What changed with a match, to tell the player. */
export interface News { xp: number; level: number | null; goals: string[]; stage: string | null; looks: LookId[]; /** GMUs apart from those of the match. */ coins: number }

export function advance(old: Progress | undefined, m: Played): { progress: Progress; news: News } {
  const p: Progress = structuredClone(old ?? newProgress());
  const event = eventOf(m.day);
  const before = { level: levelOf(p.x).level, looks: (Object.keys(LOOKS) as LookId[]).filter((id) => ownsLook(p, id)) };
  let xp = 20 + (m.won ? 25 : 0) + Math.min(40, Math.max(0, Math.round(m.score * LOOPS[m.game].worth)));
  if (m.together) xp *= event.friends ? 2 : 1.5;
  if (event.games.includes(m.game)) xp *= 2;
  xp = Math.round(xp);
  p.x += xp; p.m++; if (m.won) p.w++;
  if (p.d !== m.day) { p.d = m.day; p.g = [0, 0, 0]; }
  const done: string[] = [];
  goalsOf(m.game, m.day).forEach((goal, i) => {
    const was = p.g[i]!;
    p.g[i] = Math.min(goal.need, was + Math.max(0, goal.counts(m)));
    if (was < goal.need && p.g[i]! >= goal.need) done.push(goal.text);
  });
  let coins = done.length * GOAL_COINS;
  let stage: string | null = null;
  // Only the next one counts: repeating an old stage is just for fun.
  if (m.stage !== null && m.stage === p.s) {
    stage = stageOf(m.game, p.s).name;
    p.s++;
    coins += STAGE_COINS + (p.s === LOOPS[m.game].stages.length ? CAMPAIGN_COINS : 0);
  }
  const { level } = levelOf(p.x);
  return { progress: p, news: { xp, level: level > before.level ? level : null, goals: done, stage, looks: (Object.keys(LOOKS) as LookId[]).filter((id) => ownsLook(p, id) && !before.looks.includes(id)), coins } };
}
