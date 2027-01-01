import type { MapId } from '../../shared/arcade/vuelo.ts';
import type { ArcadeId, Options } from '../../shared/arcade/protocol.ts';

/** Draws one image of the game out of sight while people wait in the room. The browser keeps the shaders it compiles, so the match opens in a moment instead of making the person miss the start. */
export function warm(game: ArcadeId, options: Options, stopped: () => boolean): Promise<void> { return (working = working.then(() => (stopped() ? undefined : prepare(game, options, stopped))).catch(() => { /* the match will get it ready */ })); }
let working: Promise<void> = Promise.resolve();
/** A match that starts meanwhile waits for this: both at once would take longer. */
export const warmed = (): Promise<void> => working;

async function prepare(game: ArcadeId, options: Options, stopped: () => boolean): Promise<void> {
  const { createStage, NoGraphics } = await import('./scene.ts');
  const fill = await FILLS[game]?.(options);
  if (!fill) return;
  if (stopped()) return;
  const host = document.createElement('div');
  let stage;
  try { stage = createStage(host, fill.setting); } catch (e) { if (e instanceof NoGraphics) return; throw e; }
  fill.add(stage);
  await new Promise<void>((done) => { stage.loop(() => { /* one image is enough */ }, done); });
  stage.dispose();
}
export type Fill = { setting: import('./scene.ts').Setting; add: (stage: import('./scene.ts').Stage) => void };
async function kart(id: string): Promise<Fill> {
  const [{ settingOf, world }, { boxModel, kartModel, kartParts }, { trackOf }] = await Promise.all([import('./kartWorld.ts'), import('./kartScene.ts'), import('../../shared/arcade/kart.ts')]);
  return { setting: settingOf(id), add: (stage) => { const model = kartModel(0xffffff, kartParts()); for (const f of model.flames) f.visible = true; const [x, z] = [trackOf(id).x[0]!, trackOf(id).z[0]!]; stage.camera.position.set(x, 4, z - 9); stage.camera.lookAt(x, 1, z); stage.scene.add(world(stage, trackOf(id)), model.g, boxModel()); } };
}
async function gol(rain: boolean): Promise<Fill> {
  const [{ ballMesh, settingFor, stadium }, { footballer }, { CARDS }] = await Promise.all([import('./stadium.ts'), import('./footballer.ts'), import('./referee.ts')]);
  return { setting: settingFor(rain), add: (stage) => { stage.camera.position.set(0, 17, 25); stage.camera.lookAt(0, 0, 0); stage.scene.add(stadium(stage, rain).g, ballMesh(1), footballer(0xffffff, 0xffffff, false, 0).g, CARDS.yellow()); } };
}
/** Each new game brings its own `fill`, next to its scene. */
const FILLS: Partial<Record<ArcadeId, (options: Options) => Promise<Fill>>> = {
  kartgmo: (o) => kart(o.track!),
  golgmo: (o) => gol(o.weather === 'lluvia'),
  basketgmo: async () => (await import('./basketScene.ts')).fill(),
  avionesgmo: async (o) => (await import('./avionesScene.ts')).fill(o.map as MapId),
  pajarosgmo: async (o) => (await import('./pajarosScene.ts')).fill(o.map as MapId),
  bicigmo: async (o) => (await import('./rideScene.ts')).fill('bici', o),
  motogmo: async (o) => (await import('./rideScene.ts')).fill('moto', o),
  patinetagmo: async (o) => (await import('./skateScene.ts')).fill(o),
  robogmo: async (o) => (await import('./roboScene.ts')).fill(o),
};
