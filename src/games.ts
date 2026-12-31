import fightBrawl from './assets/fight-brawl.jpg';
import fightSkins from './assets/fight-skins.jpg';
import fightStory from './assets/fight-story.jpg';
import fightTraining from './assets/fight-training.jpg';
import fightVersus from './assets/fight-versus.jpg';
import fightCover from './assets/fightgmo-cover.jpg';
import quintoCover from './assets/quinto-cover.svg';
import superCampaign from './assets/super-campaign.jpg';
import superMap from './assets/super-map.jpg';
import superTraining from './assets/super-training.jpg';
import superCover from './assets/supergmo-cover.jpg';
import avionesCover from './assets/arcade/aviones.jpg';
import basketCover from './assets/arcade/basket.jpg';
import bloquesCover from './assets/arcade/bloques.jpg';
import damasCover from './assets/arcade/damas.jpg';
import golCover from './assets/arcade/gol.jpg';
import kartCover from './assets/arcade/kart-costa.jpg';
import kartDesierto from './assets/arcade/kart-desierto.jpg';
import kartNieve from './assets/arcade/kart-nieve.jpg';
import loteriaCover from './assets/arcade/loteria.jpg';
import memoramaCover from './assets/arcade/memorama.jpg';
import pajarosCover from './assets/arcade/pajaros.jpg';
import biciCover from './assets/arcade/bici.jpg';
import motoCover from './assets/arcade/moto.jpg';
import patinetaCover from './assets/arcade/patineta.jpg';
import roboCover from './assets/arcade/robo.jpg';
import alien from './assets/worlds/alien.jpg';
import beach from './assets/worlds/beach.jpg';
import city from './assets/worlds/city.jpg';
import desert from './assets/worlds/desert.jpg';
import factory from './assets/worlds/factory.jpg';
import jungle from './assets/worlds/jungle.jpg';
import ocean from './assets/worlds/ocean.jpg';
import snow from './assets/worlds/snow.jpg';
import space from './assets/worlds/space.jpg';
import volcano from './assets/worlds/volcano.jpg';

export type Tag = 'solo' | 'online' | 'pelea' | 'aventura' | 'carreras' | 'deportes' | 'mesa';

export const TAGS: Record<Tag, string> = {
  solo: 'Para jugar solo',
  online: 'Con amigos',
  aventura: 'Aventura',
  pelea: 'Pelea',
  carreras: 'Carreras',
  deportes: 'Deportes',
  mesa: 'Mesa y puzzle',
};

export interface Mode {
  id: string;
  name: string;
  text: string;
  image: string;
  /** Screen of the game that opens this mode directly. Without it, the player picks it in the game's own menu. */
  path?: string;
}

export interface Game {
  id: string;
  name: string;
  tagline: string;
  about: string;
  players: string;
  devices: string;
  tags: Tag[];
  cover: string;
  /** Where the game lives, without a trailing slash. */
  url: string;
  /** Path that opens the game, when it is not '/'. */
  start?: string;
  /** Not ready: registered, but kept out of the menu. */
  soon?: true;
  /** It lives in this same site (see src/arcade): its rooms are known without pasting their code. */
  here?: boolean;
  /** Path that enters a private room directly. With it, friends can join each other from the menu. */
  room?: (code: string) => string;
  modes: Mode[];
  gallery?: { title: string; note: string; path: string; items: { name: string; text: string; image: string }[] };
}

const address = (configured: string | undefined, published: string) => (configured || published).replace(/\/+$/, '');

/** The games that live in this site share one page. */
const here = (id: string) => ({ url: `${location.origin}/jugar`, start: `/#${id}`, here: true, room: (code: string) => `/#${id}/${code}` });

/** To add a game, add an entry here. Everything else on the page is built from this list. */
const ALL: Game[] = [
  {
    id: 'supergmo',
    name: 'superGMO',
    tagline: 'Aventura 3D para uno o dos jugadores',
    about: 'Recorre 10 mundos con 5 niveles cada uno, vence a los jefes y toma la bandera. Juega solo o invita a alguien con un código QR.',
    players: '1 o 2 jugadores',
    devices: 'Computadora y teléfono',
    tags: ['aventura', 'solo', 'online'],
    cover: superCover,
    url: address(import.meta.env.VITE_SUPERGMO_URL, 'https://supergmo.azurewebsites.net'),
    room: (code) => `/join/${code}`,
    modes: [
      { id: 'campaign', name: 'Campaña', text: 'Elige mundo y nivel, y llega hasta el jefe.', image: superCampaign, path: '/worlds' },
      { id: 'map', name: 'Mapa de mundos', text: 'Camina entre islas para entrar a cada lugar.', image: superMap },
      { id: 'training', name: 'Entrenamiento', text: 'Corre, trepa y pelea contra el reloj.', image: superTraining },
    ],
    gallery: {
      title: 'Mundos de superGMO',
      note: 'Empiezas en la Selva y desbloqueas los demás al avanzar.',
      path: '/worlds',
      items: [
        { name: 'Selva', text: 'Invasión tropical', image: jungle },
        { name: 'Playa', text: 'Asalto a la costa', image: beach },
        { name: 'Ciudad', text: 'Guerra urbana', image: city },
        { name: 'Desierto', text: 'Arena y emboscadas', image: desert },
        { name: 'Nieve', text: 'Combate ártico', image: snow },
        { name: 'Volcán', text: 'Supervivencia en la lava', image: volcano },
        { name: 'Fábrica', text: 'Robots industriales', image: factory },
        { name: 'Océano', text: 'Combate submarino', image: ocean },
        { name: 'Planeta Alien', text: 'Criaturas de otro mundo', image: alien },
        { name: 'Espacio', text: 'La última fortaleza', image: space },
      ],
    },
  },
  {
    id: 'fightgmo',
    name: 'fightGMO',
    tagline: 'Peleas 3D uno contra uno y por equipos',
    about: 'Combos, Ki y Modo Súper en peleas de 60 segundos por round. Reta a alguien en línea, juega la historia o arma equipos de hasta 4 contra 4.',
    players: '1 a 8 jugadores',
    devices: 'Computadora, control y teléfono',
    tags: ['pelea', 'solo', 'online'],
    cover: fightCover,
    url: address(import.meta.env.VITE_FIGHTGMO_URL, 'https://fightgmo.azurewebsites.net'),
    room: (code) => `/join/${code}`,
    modes: [
      { id: 'story', name: 'Historia', text: 'Seis capítulos para Gael y seis para Gilbertito.', image: fightStory, path: '/story' },
      { id: 'training', name: 'Entrenamiento', text: 'Practica golpes y combos sin límite de tiempo.', image: fightTraining, path: '/training' },
      { id: 'skins', name: 'Crea tu skin', text: 'Diseña la ropa y el accesorio de tu peleador.', image: fightSkins, path: '/skins' },
      { id: 'versus', name: 'Pelear', text: 'Contra un amigo en línea o contra la computadora.', image: fightVersus },
      { id: 'brawl', name: 'Batalla campal', text: 'Equipos de 2 contra 2 hasta 4 contra 4.', image: fightBrawl },
    ],
  },
  {
    id: 'quintoasalto',
    name: 'Quinto Asalto',
    tagline: 'Disparos 3D por equipos',
    about: 'Asaltos de una sola vida: gana el equipo que llegue primero a cinco. Juega contra bots, busca rivales o abre una sala privada para tus amigos.',
    players: '1 a 10 jugadores',
    devices: 'Computadora con mouse',
    tags: ['online', 'solo'],
    cover: quintoCover,
    url: address(import.meta.env.VITE_QUINTOASALTO_URL, 'https://rivalsgmo.azurewebsites.net'),
    room: (code) => `/#sala=${code}`,
    modes: [],
  },
  {
    id: 'kartgmo',
    name: 'kartGMO',
    tagline: 'Carreras 3D con turbo, trampas y trompos',
    about: 'Derrapa para salir con turbo, junta objetos y cruza la meta antes que nadie en tres pistas. La computadora completa la parrilla si faltan corredores.',
    players: '1 a 6 jugadores',
    devices: 'Computadora y teléfono',
    tags: ['carreras', 'online', 'solo'],
    cover: kartCover,
    ...here('kartgmo'),
    modes: [
      { id: 'costa', name: 'Pista Costa', text: 'Curvas amplias entre palmeras.', image: kartCover, path: '/#kartgmo:costa' },
      { id: 'desierto', name: 'Pista Desierto', text: 'La más larga.', image: kartDesierto, path: '/#kartgmo:desierto' },
      { id: 'nieve', name: 'Pista Nieve', text: 'Angosta y llena de vueltas.', image: kartNieve, path: '/#kartgmo:nieve' },
    ],
  },
  {
    id: 'golgmo',
    name: 'golGMO',
    tagline: 'Futbol arcade de partidos cortos',
    about: 'Partidos de dos minutos en cancha chica, con porteros y gol de oro. Juega contra tus amigos o en el mismo equipo contra la computadora.',
    players: '1 a 6 jugadores',
    devices: 'Computadora y teléfono',
    tags: ['deportes', 'online', 'solo'],
    cover: golCover,
    ...here('golgmo'),
    modes: [],
  },
  {
    id: 'basketgmo',
    name: 'basketGMO',
    tagline: 'Basquetbol arcade en una cancha sobre el mar',
    about: 'Roba, pasa, bloquea y suelta el tiro en el momento justo. Partidos cortos de hasta 3 contra 3, contra tus amigos o en el mismo equipo contra la computadora.',
    players: '1 a 6 jugadores',
    devices: 'Computadora y teléfono',
    tags: ['deportes', 'online', 'solo'],
    cover: basketCover,
    ...here('basketgmo'),
    modes: [],
  },
  {
    id: 'avionesgmo',
    name: 'avionesGMO',
    tagline: 'Carreras de aros y combates de pintura en avión',
    about: 'Vuela entre islas, cañones y glaciares. Cruza los aros antes que nadie o llena de pintura a los demás. La computadora completa el grupo si falta gente.',
    players: '1 a 6 jugadores',
    devices: 'Computadora y teléfono',
    tags: ['carreras', 'online', 'solo'],
    cover: avionesCover,
    ...here('avionesgmo'),
    modes: [],
  },
  {
    id: 'pajarosgmo',
    name: 'pajarosGMO',
    tagline: 'Vuela como ave, pesca y defiende tu nido',
    about: 'Aletea, planea y aprovecha las corrientes de aire. Pesca al ras del mar, lleva los peces a tu nido y quítaselos a los demás.',
    players: '1 a 6 jugadores',
    devices: 'Computadora y teléfono',
    tags: ['aventura', 'online', 'solo'],
    cover: pajarosCover,
    ...here('pajarosgmo'),
    modes: [],
  },
  {
    id: 'bicigmo',
    name: 'biciGMO',
    tagline: 'Carreras de bici junto al mar',
    about: 'Dosifica tu energía, ponte detrás de otra bici para cansarte menos y salta en las rampas. Seis rutas de costa, desierto y nieve.',
    players: '1 a 6 jugadores',
    devices: 'Computadora y teléfono',
    tags: ['carreras', 'online', 'solo'],
    cover: biciCover,
    ...here('bicigmo'),
    modes: [],
  },
  {
    id: 'motogmo',
    name: 'motoGMO',
    tagline: 'Motos, rampas y vueltas en el aire',
    about: 'Acelera, salta y da vueltas en el aire para llenar el turbo. Cae derecho y llega antes que los demás.',
    players: '1 a 6 jugadores',
    devices: 'Computadora y teléfono',
    tags: ['carreras', 'online', 'solo'],
    cover: motoCover,
    ...here('motogmo'),
    modes: [],
  },
  {
    id: 'patinetagmo',
    name: 'patinetaGMO',
    tagline: 'Trucos en parques junto al agua',
    about: 'Salta, gira la tabla y deslízate por los tubos. Junta trucos sin caerte y haz más puntos que nadie antes de que acabe el tiempo.',
    players: '1 a 6 jugadores',
    devices: 'Computadora y teléfono',
    tags: ['deportes', 'online', 'solo'],
    cover: patinetaCover,
    ...here('patinetagmo'),
    modes: [],
  },
  {
    id: 'robogmo',
    soon: true,
    name: 'roboGMO',
    tagline: 'Robots contra oleadas, o todos contra todos',
    about: 'Controla un robot, esquiva y dispara. Defiende la arena con tus amigos contra las oleadas y su coloso, o a ver quién queda en pie.',
    players: '1 a 4 jugadores',
    devices: 'Computadora y teléfono',
    tags: ['aventura', 'online', 'solo'],
    cover: roboCover,
    ...here('robogmo'),
    modes: [],
  },
  {
    id: 'bloquesgmo',
    name: 'bloquesGMO',
    tagline: 'Acomoda piezas y completa líneas',
    about: 'Todos reciben las mismas piezas al mismo tiempo. Completa filas y columnas, sube de nivel y supera tu récord o el de tus amigos.',
    players: '1 a 6 jugadores',
    devices: 'Computadora y teléfono',
    tags: ['mesa', 'solo', 'online'],
    cover: bloquesCover,
    ...here('bloquesgmo'),
    modes: [],
  },
  {
    id: 'mesagmo',
    name: 'mesaGMO',
    tagline: 'Lotería, memorama y damas',
    about: 'Los juegos de mesa de siempre, cada quien desde su teléfono. Si falta gente, juega la computadora.',
    players: '1 a 8 jugadores',
    devices: 'Computadora y teléfono',
    tags: ['mesa', 'online', 'solo'],
    cover: loteriaCover,
    ...here('mesagmo'),
    modes: [
      { id: 'loteria', name: 'Lotería', text: 'Marca tu tabla y grita ¡Lotería!', image: loteriaCover, path: '/#mesagmo:loteria' },
      { id: 'memorama', name: 'Memorama', text: 'Encuentra los pares antes que los demás.', image: memoramaCover, path: '/#mesagmo:memorama' },
      { id: 'damas', name: 'Damas', text: 'Uno contra uno, por turnos.', image: damasCover, path: '/#mesagmo:damas' },
    ],
  },
];

export const GAMES: Game[] = ALL.filter((g) => !g.soon);
