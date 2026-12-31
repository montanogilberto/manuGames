/** The colors that a player won for their kart, plane, bird, ball… Only for the eyes. */
export interface Paint { main: number; second: number; trail: number }
/** What the person in this seat of the match wears, or null for the usual colors. In team games the shirts keep the color of the team, and this only paints the shoes and the trail. */
export function paintOf(_seat: number): Paint | null { return null; }
