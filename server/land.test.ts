import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { gridKart, SHOULDER, spot, trackOf, settle } from '../shared/arcade/kart.ts';
import { flatOf, landOf, SEA, scatter } from '../shared/arcade/land.ts';
import { skyColor, sunlight } from '../src/arcade/gfx/atmosphere.ts';

const TRACKS = ['costa', 'desierto', 'nieve'];
const everywhere = (id: string): string => {
  const track = trackOf(id);
  const land = landOf(track);
  const heights: string[] = [];
  for (let x = -400; x <= 400; x += 40) for (let z = -400; z <= 400; z += 40) heights.push(land.height(x, z).toFixed(6));
  return createHash('sha256').update(JSON.stringify([heights, scatter(track, land, 60, 3, 3, 60)])).digest('hex');
};

test('two players get the same land and the same plants, and each track has its own', () => {
  const lands = TRACKS.map(everywhere);
  assert.deepEqual(TRACKS.map(everywhere), lands);
  assert.equal(new Set(lands).size, TRACKS.length);
});

test('the ground is flat wherever a kart can be, and nothing stands there', () => {
  for (const id of TRACKS) {
    const track = trackOf(id);
    const land = landOf(track);
    const wall = track.half + SHOULDER;
    assert.ok(flatOf(track) > wall);
    for (let i = 0; i < track.n; i += 3) for (const lat of [-wall, -track.half, 0, track.half, wall]) { const { x, z } = spot(track, i, lat); assert.equal(land.height(x, z), 0, `${id} ${i} ${lat}`); }
    const places = scatter(track, land, 200, 5, 0.9, 40);
    assert.ok(places.length > 100);
    for (const p of places) { assert.ok(land.road(p.x, p.z) >= wall + 0.9); assert.ok(p.y > SEA); }
  }
});

test('the server stops a kart before the wall that is drawn', () => {
  for (const id of TRACKS) {
    const track = trackOf(id);
    const kart = gridKart(track, 0);
    const out = spot(track, kart.at, track.half + SHOULDER + 6);
    Object.assign(kart, out);
    settle(kart, track);
    assert.ok(Math.abs(kart.lat) <= track.half + SHOULDER - 1 + 1e-6);
  }
});

test('the sky is blue at noon, and the sun turns red as it sets', () => {
  const [r, , b] = skyColor({ height: 60, turn: 0, haze: 1, power: 1 }, [0, 1, 0]);
  assert.ok(b > r * 2);
  const [noon, dusk] = [60, 2].map((height) => sunlight({ height, turn: 0, haze: 1, power: 1 }));
  assert.ok(dusk![0] / dusk![2] > (noon![0] / noon![2]) * 3);
});
