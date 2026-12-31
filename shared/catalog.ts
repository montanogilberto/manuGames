/** What the platform's server knows about each registered game. Every game follows the same rules; none is special. */
export interface CatalogEntry {
  /** Seats of a room, when its code is shared by hand and the game does not say. */
  seats: number;
  /** The game reports its own matches (see "Contrato para los juegos" in the README), so it is opened with a ticket. */
  reports: boolean;
}
export const CATALOG: Record<string, CatalogEntry> = {
  supergmo: { seats: 2, reports: true },
  fightgmo: { seats: 8, reports: false },
  quintoasalto: { seats: 10, reports: false },
  // These live inside manuGames (see server/arcade).
  kartgmo: { seats: 6, reports: true },
  golgmo: { seats: 6, reports: true },
  basketgmo: { seats: 6, reports: true },
  avionesgmo: { seats: 6, reports: true },
  pajarosgmo: { seats: 6, reports: true },
  bicigmo: { seats: 6, reports: true },
  motogmo: { seats: 6, reports: true },
  patinetagmo: { seats: 6, reports: true },
  robogmo: { seats: 4, reports: true },
  bloquesgmo: { seats: 6, reports: true },
  mesagmo: { seats: 8, reports: true },
};
export const isGame = (value: unknown): value is string => typeof value === 'string' && Object.hasOwn(CATALOG, value);
