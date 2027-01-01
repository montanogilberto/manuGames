import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import type { Group } from 'three';
import { effectFor, SLOT_OF_ITEM } from '../../shared/arcade/effects.ts';
import { BLAST, drive, FUSE, SEND_EVERY, SHOULDER, STEP, trackOf, type Input, type Item, type Kart as KartState, type KartAct, type KartView } from '../../shared/arcade/kart.ts';
import { rubbing } from '../../shared/arcade/tires.ts';
import { useCoins } from '../coins.ts';
import { decals } from './gfx/decals.ts';
import { createSpace } from './gfx/space.ts';
import { bumpAt, cameraLimit, Gearbox, Grime, Ride, roomBehind, SOILS, sprayAt, underAt, WHEELS } from './kartRide.ts';
import { balloonModel, boxModel, COLORS, kartModel, kartParts, pieModel, topModel, trapModel, type KartModel } from './kartScene.ts';
import { engine, rush, squeal } from './kartSound.ts';
import { LOOKS, settingOf, world } from './kartWorld.ts';
import { putGlow, effectOf } from './looks.ts';
import { net } from './net.ts';
import { CALM, createStage, label, mix, mixAngle, NoGraphics, Timeline, turnTo, watchKeys, type Stage } from './scene.ts';
import { sound } from './sound.ts';
import { Hold, TOUCH } from './touch.tsx';
import './powers.css';
import { Veil, type Show } from './Veil.tsx';

const ITEM: Record<Item, [string, string]> = { turbo: ['🔥', 'Turbo'], aguacate: ['🥑', 'Aguacate'], trompo: ['🌀', 'Trompo'], escudo: ['🫧', 'Escudo'], rayo: ['⚡', 'Rayo'], triple: ['🔥', 'Turbo × 3'], doble: ['🔥', 'Turbo × 2'], super: ['🌈', 'Súper velocidad'], cambio: ['🔀', 'Cambio de lugar'], pastel: ['🥧', 'Pastel volador'], globo: ['🎈', 'Globo de agua'] };
const RAINBOW = ['#ff4d6d', '#ffb02e', '#ffe14d', '#4ddf7a', '#38a8ff', '#b06bff'];
interface Hud { place: number; of: number; lap: number; laps: number; time: string; item: Item | ''; big: string; note: string; cry: string }
const clock = (ms: number) => `${Math.floor(ms / 60_000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}`;

/** Color of what sticks to the body, darker than the dust in the air. */
const SOIL: Record<string, number> = { costa: 0x5b4a2c, desierto: 0xb98a55, nieve: 0xe4ecf4 };
/** The same for the prints on the ground. */
const PRINT: Record<string, number> = { costa: 0x2e2412, desierto: 0x5c3d20, nieve: 0x7f93ab };

export default function Kart() {
  const host = useRef<HTMLDivElement>(null);
  const dots = useRef<SVGGElement>(null);
  const pads = useRef({ left: false, right: false, brake: false, use: false });
  const [hud, setHud] = useState<Hud | null>(null);
  const using = useCoins((c) => c.purse?.using);
  const own = hud?.item ? effectFor(using, SLOT_OF_ITEM[hud.item]) : null;
  const [show, setShow] = useState<Show>('loading');
  /** Grows when everything has to be drawn again from zero. */
  const [again, setAgain] = useState(0);
  const [first] = useState(() => net.get().view as KartView);
  const map = useMemo(() => {
    const t = trackOf(first.track);
    const [x0, x1, z0, z1] = [Math.min(...t.x), Math.max(...t.x), Math.min(...t.z), Math.max(...t.z)];
    // Seen from above, with the start going up: X and Z are both turned around.
    return { box: `${-x1 - 14} ${-z1 - 14} ${x1 - x0 + 28} ${z1 - z0 + 28}`, line: t.x.map((x, i) => `${(-x).toFixed(1)},${(-t.z[i]!).toFixed(1)}`).join(' ') };
  }, [first]);

  useEffect(() => {
    const track = trackOf(first.track);
    const look = LOOKS[track.land];
    let stage: Stage;
    try { stage = createStage(host.current!, settingOf(first.track)); } catch (e) { if (e instanceof NoGraphics) { setShow('none'); return; } throw e; }
    stage.lost(() => { setShow('loading'); setAgain((v) => v + 1); });
    const { scene, camera, sparks } = stage;
    scene.add(world(stage, track));
    const low = stage.quality.tier === 'low';
    /** Rubber on the road, and the print of the tires on what is soft. */
    const rubber = decals({ shape: 'skid', count: low ? 160 : 500, life: 9 }, stage.time);
    const prints = decals({ shape: 'tread', count: low ? 160 : 700, life: first.track === 'nieve' ? 16 : 11 }, stage.time);
    scene.add(rubber.mesh, prints.mesh);
    const space = createSpace('open');
    const soil = SOILS[first.track]!;
    const parts = kartParts();
    // The parts that no kart may be using at the end.
    stage.owned.push(parts.fire, parts.flame, parts.visor, parts.metal, parts.dark);
    const { me } = first;
    const models: KartModel[] = first.nicks.map((nick, i) => {
      const m = kartModel(COLORS[i % COLORS.length]!, parts, SOIL[first.track]);
      putGlow(m.g, i, 5.5, 0.8);
      if (i !== me) { const l = label(nick); l.position.y = 3; m.g.add(l); }
      scene.add(m.g);
      return m;
    });
    const oneBox = boxModel(stage.time);
    const boxes = track.boxes.map((b) => { const m = oneBox.clone(); m.position.set(b.x, 0, b.z); scene.add(m); return m; });
    /** Things that appear and disappear, by their number. */
    const things = (make: (from: number) => Group) => {
      const all = new Map<number, Group>();
      return (now: [id: number, x: number, z: number, from?: number][], each: (g: Group, x: number, z: number) => void) => {
        for (const [id, g] of all) if (!now.some((n) => n[0] === id)) { scene.remove(g); all.delete(id); }
        for (const [id, x, z, from = -1] of now) { let g = all.get(id); if (!g) { g = make(from); g.position.set(x, 0, z); scene.add(g); all.set(id, g); } each(g, x, z); }
      };
    };
    const traps = things(() => trapModel());
    const tops = things(() => topModel());
    const pies = things((from) => pieModel(effectOf(from, 'pastel')?.color));
    /** The water balloons in the air. The page draws the curve; the server says when it bursts. */
    const balloons = new Map<number, { g: Group; ball: THREE.Mesh; age: number; x: number; z: number; fromX: number; fromZ: number; color: number | undefined }>();
    const bubbles = models.map((m, i) => { const b = new THREE.Mesh(new THREE.SphereGeometry(2.3, 24, 16), new THREE.MeshBasicMaterial({ color: effectOf(i, 'escudo')?.color ?? 0x7fdcff, transparent: true, opacity: 0.3, depthWrite: false })); b.position.y = 0.9; b.visible = false; b.renderOrder = 5; m.g.add(b); return b; });
    let cry = { text: '', until: 0 };
    const say = (text: string) => { cry = { text, until: performance.now() + 1300 }; };

    space.bed(first.track === 'costa' ? 'birds' : 'wind', first.track === 'costa' ? 0.5 : 0.6);
    const time = new Timeline<KartView>(STEP * SEND_EVERY * 1000);
    /** Our kart as we already see it, some steps ahead of the server. */
    let mine: KartState | null = null;
    let last: KartState | null = null;
    let pending: { n: number; input: Input }[] = [];
    let n = 0;
    let clockAt = 0;
    let raceAt = first.t;
    /** What the server corrected, which is hidden little by little. */
    const slip = { x: 0, z: 0, a: 0 };
    let shown = '';
    let before: KartView | null = null;
    const stop = net.onView((raw) => {
      const v = raw as KartView;
      time.push(v);
      raceAt = v.t; clockAt = performance.now();
      if (v.mine && v.mine.done === null) {
        const { ack, kart } = v.mine;
        n = Math.max(n, ack);
        pending = pending.filter((p) => p.n > ack);
        const next = { ...kart };
        const was = mine && { x: mine.vx, z: mine.vz };
        for (const p of pending) drive(next, p.input, track);
        if (mine) {
          const far = Math.hypot(mine.x - next.x, mine.z - next.z);
          if (far < 12) { slip.x += mine.x - next.x; slip.z += mine.z - next.z; slip.a += turnTo(next.a, mine.a); } else { slip.x = slip.z = slip.a = 0; }
          // The server says that another kart pushed ours: it cannot be known here before.
          if (was && far < 12) knock(v.me, next.vx - was.x, next.vz - was.z, next.a, next.x, next.z, false);
          if (last) { last.x += next.x - mine.x; last.z += next.z - mine.z; last.a += next.a - mine.a; }
        } else last = { ...next };
        mine = next;
      } else mine = null;

      const at = v.me >= 0 ? v.me : v.order[0]!;
      const [, , , , marks, run] = v.k[at]!;
      const old = before?.k[at];
      if (before) {
        const nowOn = v.me >= 0 ? v.k[v.me]![4] : 0;
        const wasOn = v.me >= 0 ? before.k[v.me]![4] : 0;
        if (v.bolt && v.bolt[0] !== before.bolt?.[0]) { sound.tone(1400, 90, 0.5, 'sawtooth', 0.08); if (v.bolt[1] === v.me) say('¡Rayo para todos!'); }
        if (nowOn & 32 && !(wasOn & 32)) say('¡Zaz! Te cayó un rayo');
        if (nowOn & 2 && !(wasOn & 2)) say('¡Ups!');
        if (nowOn & 64 && !(wasOn & 64)) { say(effectOf(v.me, 'velocidad')?.shout ?? '¡Súper velocidad!'); sound.tune([523, 659, 784, 1047, 1319], 0.06); }
        if (nowOn & 16 && !(wasOn & 16)) { say(effectOf(v.me, 'escudo')?.shout ?? '¡Escudo!'); sound.tone(500, 900, 0.25, 'sine', 0.15); }
        for (const [slot, now, was] of [['pastel', v.pies, before.pies], ['globo', v.balloons, before.balloons]] as const) {
          const text = effectOf(v.me, slot)?.shout;
          if (text && now.some((o) => o[3] === v.me && !was.some((w) => w[0] === o[0]))) say(text);
        }
        if (v.swap && v.swap[0] !== before.swap?.[0]) {
          const [, who, whom] = v.swap;
          for (const s of [who, whom]) { const [x, z] = v.k[s]!; sparks.puff({ kind: 'spark', at: [x, 1.2, z], go: [0, 5, 0], spread: 6, life: 0.8, size: 0.14, color: '#c58bff', power: 9, weight: 5 }, 40); }
          if (who === v.me || whom === v.me) { say(who === v.me ? '¡Cambio de lugar!' : '¡Te cambiaron de lugar!'); sound.tune([440, 880, 440, 880], 0.07); }
        }
      }
      if (old && v.me >= 0) {
        if (marks & 1 && !(old[4] & 1)) sound.tone(120, 420, 0.4, 'sawtooth', 0.04);
        if (v.mine!.kart.item && !before!.mine!.kart.item) sound.tune([660, 880, 1100], 0.07);
      }
      const count = Math.ceil(-v.t / 1000);
      const counted = before ? Math.ceil(-before.t / 1000) : count;
      if (count !== counted && count < 4) sound.tone(count > 0 ? 440 : 880, undefined, count > 0 ? 0.18 : 0.5);
      const lap = Math.max(1, Math.min(v.laps, Math.floor(run / track.n) + 1));
      const done = v.mine?.done ?? null;
      const wrong = v.mine && v.t > 0 && done === null && v.k[at]![3] > 6 && Math.abs(turnTo(v.mine.kart.a, track.a[v.mine.kart.at]!)) > 2;
      if (old && lap > 1 && Math.floor(old[5] / track.n) + 1 < lap) sound.good();
      before = v;
      const next: Hud = {
        cry: performance.now() < cry.until ? cry.text : '',
        place: v.order.indexOf(at) + 1, of: v.k.length, lap, laps: v.laps, time: clock(Math.max(0, done ?? v.t)), item: v.mine?.kart.item ?? '',
        big: count > 3 ? '¡Prepárate!' : count > 0 ? String(count) : v.t < 900 ? '¡Arranca!' : done !== null ? '¡Meta!' : wrong ? '¡Da la vuelta!' : '',
        note: v.me < 0 ? 'Estás mirando esta partida' : done !== null && !v.over ? 'Esperando a los demás…' : lap === v.laps && lap > 1 ? 'Última vuelta' : '',
      };
      const text = JSON.stringify(next);
      if (text !== shown) { shown = text; setHud(next); }
    });

    const keys = watchKeys();
    let steer = 0;
    let gas = false;
    let brakes = false;
    const read = (): Input => {
      const p = pads.current;
      const side = (keys.any('ArrowRight', 'KeyD') || p.right ? 1 : 0) - (keys.any('ArrowLeft', 'KeyA') || p.left ? 1 : 0);
      // Keys are all or nothing; the wheel turns gradually.
      steer += Math.max(-0.12, Math.min(0.12, side - steer));
      const brake = keys.any('Space', 'ArrowDown', 'KeyS') || p.brake;
      const pedal = TOUCH ? !keys.any('ArrowDown', 'KeyS') : keys.any('ArrowUp', 'KeyW');
      return [Math.round(steer * 100) / 100, pedal ? 1 : 0, brake ? 1 : 0, keys.any('KeyE', 'ShiftLeft', 'ShiftRight', 'Enter') || p.use ? 1 : 0];
    };

    /** What each kart was doing in the last frame, to notice changes. */
    const was = models.map(() => ({ marks: 0, puffs: 0 }));
    let boxesWere = first.boxes;
    /** How each kart moves on its springs, sounds and gets dirty. */
    const lives = models.map((_, i) => ({
      ride: new Ride(), box: new Gearbox(), grime: new Grime(), ground: [0, 0, 0, 0], under: ['road', 'road', 'road', 'road'] as ReturnType<typeof underAt>[],
      motor: space.voice(engine(i === me ? 1 : 0.86 + ((i * 0.37) % 0.3)), { near: 7, gone: 95 }), skid: space.voice(squeal, { near: 8, gone: 80 }),
      vx: 0, vz: 0, ax: 0, az: 0, /** Seconds until another blow counts. */ calm: 0,
    }));
    const wind = space.voice(rush('bandpass', 0.6), { here: true });
    const floor = space.voice(rush('lowpass', 0.9), { here: true });
    /** Smoke, dust, sparks and marks of one kart. Only for the eyes: the server knows nothing of this. */
    const effects = (i: number, x: number, z: number, angle: number, speed: number, marks: number, lat: number, charge: number, rub: number, dt: number) => {
      const old = was[i]!;
      const [fx, fz] = [Math.sin(angle), Math.cos(angle)];
      const offRoad = Math.abs(lat) > track.half;
      const slide = (marks & 6) !== 0 && speed > 6;
      if (marks & 2 && !(old.marks & 2)) {
        sparks.puff({ kind: 'spark', at: [x, 0.8, z], go: [0, 6, 0], spread: 9, life: 0.7, size: 0.14, color: '#ffb347', power: 9, weight: 16, drag: 0.5 }, 26);
        sparks.puff({ kind: 'smoke', at: [x, 0.7, z], go: [0, 2.4, 0], spread: 3.4, life: 1.1, size: 1, grow: 3, color: '#6b6660', alpha: 0.6, drag: 1.5 }, 12);
        lives[i]!.ride.kick(1.6, 0.4, 0.9); space.hit('rubber', x, 0.5, z, 0.9);
        if (i === view && !CALM) shake = 1;
      }
      if (marks & 1 && !(old.marks & 1)) lives[i]!.ride.kick(0.2, -1.1);
      if (marks & 1 && !(old.marks & 1)) sparks.puff({ kind: 'spark', at: [x - fx * 1.8, 0.7, z - fz * 1.8], go: [-fx * 7, 1.5, -fz * 7], spread: 3, life: 0.5, size: 0.1, color: '#ff9a2e', power: 10, weight: 6 }, 16);
      if (marks & 32 && !(old.marks & 32)) for (let y = 0; y < 9; y++) sparks.puff({ kind: 'spark', at: [x, y, z], spread: 1.4, life: 0.4, size: 0.3, color: '#ffe14d', power: 12 }, 4);
      if (old.marks & 16 && !(marks & 16)) { sparks.puff({ kind: 'spark', at: [x, 1.2, z], go: [0, 2, 0], spread: 6, life: 0.6, size: 0.12, color: '#7fdcff', power: 7, weight: 4 }, 24); if (i === view) sound.tone(1100, 500, 0.15, 'sine', 0.15); }
      if (marks & 64) sparks.puff({ kind: 'spark', at: [x - fx * 1.8, 0.8, z - fz * 1.8], go: [-fx * 5, 1.2, -fz * 5], spread: 1.6, life: 0.7, size: 0.2, color: effectOf(i, 'velocidad')?.color ?? RAINBOW[Math.floor(Math.random() * RAINBOW.length)]!, power: 6, drag: 1 }, 3);
      old.marks = marks;
      // The same amount whatever the speed of the screen; far karts make less.
      old.puffs += dt * (Math.hypot(x - camera.position.x, z - camera.position.z) < 45 ? 34 : 7);
      const times = Math.floor(old.puffs);
      old.puffs -= times;
      for (const s of [-1, 1]) {
        const [wx, wz] = [x - fx * 0.95 - fz * s * 0.9, z - fz * 0.95 + fx * s * 0.9];
        const { under, ride, grime } = lives[i]!;
        const w = s < 0 ? 3 : 2;
        // A wheel without weight leaves nothing.
        const down = ride.load[w]! > 0.15;
        const id = i * 4 + w;
        if (down && under[w] !== 'soft' && rub > 0.22) rubber.trail(id, wx, 0, wz, 0.4, Math.min(0.75, rub * 0.75 * Math.min(1.4, ride.load[w]!))); else rubber.lift(id);
        if (down && under[w] === 'soft' && speed > 0.6) prints.trail(id, wx, 0, wz, 0.5, first.track === 'nieve' ? 0.6 : 0.5, PRINT[first.track]); else prints.lift(id);
        // Water of the sea, or of melted snow, that the wheels throw back.
        if (times && speed > 11 && grime.wet > 0.22) sparks.puff({ kind: 'smoke', at: [wx, 0.2, wz], go: [-fx * speed * 0.1, 2.2, -fz * speed * 0.1], spread: 0.7, life: 0.5, size: 0.2, grow: 2.6, color: '#dce9f2', alpha: 0.3 * grime.wet, weight: 5, drag: 1 }, Math.min(1, times));
        if (!times) continue;
        if (offRoad && speed > 4) sparks.puff({ kind: 'smoke', at: [wx, 0.25, wz], go: [-fx * speed * 0.12, 1.5, -fz * speed * 0.12], spread: 0.9, life: 1, size: 0.55, grow: 3.4, color: look.dust, alpha: 0.5, drag: 1.2 }, times);
        else if (slide || rub > 0.45) sparks.puff({ kind: 'smoke', at: [wx, 0.25, wz], go: [fx * speed * 0.18, 0.9, fz * speed * 0.18], spread: 0.6, life: 1.1, size: 0.5, grow: 4, color: '#d5d8dc', alpha: 0.34, drag: 1.2 }, times);
        // The color says how much turbo the drift has earned.
        if (charge > 0.7) sparks.puff({ kind: 'spark', at: [wx, 0.12, wz], go: [-fx * 3 + fz * s * 1.6, 2.6, -fz * 3 - fx * s * 1.6], spread: 1.5, life: 0.4, size: 0.075, color: charge > 1.5 ? '#ff7a18' : '#3aa6ff', power: 11, weight: 12 }, times);
      }
    };

    let left = 0;
    let waiting: Input[] = [];
    let view = me >= 0 ? me : 0;
    let shake = 0;
    let placed = false;
    let [reach, tilt] = [0, 0];
    /** The speed changed at once: something was hit. Only for the eyes and ears. (dvx, dvz) in the world. */
    const knock = (i: number, dvx: number, dvz: number, angle: number, x: number, z: number, wall: boolean) => {
      const hard = Math.hypot(dvx, dvz);
      const life = lives[i]!;
      if (hard < 3.2 || hard > 60 || life.calm > 0) return;
      life.calm = 0.25;
      const power = Math.min(1, hard / 18);
      const [c, s] = [Math.cos(angle), Math.sin(angle)];
      // It is pushed away from what it hit.
      const [px, pz] = [-(dvx * c - dvz * s) / hard, -(dvx * s + dvz * c) / hard];
      const edge = 1 / Math.max(Math.abs(px) / 0.86, Math.abs(pz) / 1.6);
      const [bx, bz] = [px * edge, pz * edge];
      models[i]!.paint.dent(bx, 0.48, bz, 0.25 + power * 0.75);
      life.ride.kick(power * 1.1, pz * power * 1.8, -px * power * 1.8);
      const [wx, wz] = [x + bx * c + bz * s, z - bx * s + bz * c];
      space.hit(wall ? 'stone' : 'metal', wx, 0.5, wz, 0.3 + power * 0.7); if (wall) space.hit('metal', wx, 0.5, wz, 0.2 + power * 0.5);
      sparks.puff({ kind: 'spark', at: [wx, 0.5, wz], go: [dvx * 0.3, 2, dvz * 0.3], spread: 4, life: 0.4, size: 0.05, color: '#ffd28a', power: 9, weight: 14, drag: 0.6 }, Math.round(4 + power * 12));
      if (i === view && !CALM) shake = Math.max(shake, 0.3 + power * 0.6);
    };
    /** The last two images of the server that were drawn, to notice blows of the others. */
    let seen: { b: KartView; v: [number, number][] } | null = null;
    let heading = 0;
    let turned = models.map(() => 0);
    stage.loop((dt, now) => {
      const s = time.sample();
      if (!s) return;
      const { a, b, k } = s;
      if (mine && raceAt + (now - clockAt) >= 0) {
        left += dt;
        while (left >= STEP) {
          left -= STEP;
          const input = read();
          last = { ...mine };
          drive(mine, input, track);
          gas = input[1] === 1; brakes = input[2] === 1;
          // Against the wall, which is always as far from the center.
          if (Math.abs(mine.lat) > track.half + SHOULDER - 1.02) knock(me, mine.vx - last.vx, mine.vz - last.vz, mine.a, mine.x, mine.z, true);
          pending.push({ n: ++n, input });
          waiting.push(input);
          if (waiting.length >= SEND_EVERY) { const act: KartAct = { n, i: waiting }; net.act(act); waiting = []; }
        }
        // Without a connection there is no use in keeping them all.
        if (pending.length > 90) pending = pending.slice(-90);
      }
      if (seen?.b !== b) {
        const sent = STEP * SEND_EVERY;
        const v = b.k.map((q, i): [number, number] => [(q[0] - a.k[i]![0]) / sent, (q[1] - a.k[i]![1]) / sent]);
        if (seen?.b === a) for (const [i, [vx, vz]] of v.entries()) if (!(i === me && mine)) {
          const [x, z, angle] = b.k[i]!;
          knock(i, vx - seen.v[i]![0], vz - seen.v[i]![1], angle, x, z, false);
        }
        seen = { b, v };
      }
      const fade = Math.exp(-9 * dt);
      slip.x *= fade; slip.z *= fade; slip.a *= fade;
      for (const [i, m] of models.entries()) {
        const [p, q] = [a.k[i]!, b.k[i]!];
        // Changing places with another is not a drive there.
        const far = Math.hypot(q[0] - p[0], q[1] - p[1]) > 6 ? 1 : k;
        let [x, z, angle, speed, marks] = [mix(p[0], q[0], far), mix(p[1], q[1], far), mixAngle(p[2], q[2], k), mix(p[3], q[3], k), q[4]];
        let lean = turnTo(p[2], q[2]) * 1.2;
        if (i === me && mine && last) {
          const f = left / STEP;
          [x, z, angle] = [mix(last.x, mine.x, f) + slip.x, mix(last.z, mine.z, f) + slip.z, mixAngle(last.a, mine.a, f) + slip.a];
          speed = Math.hypot(mine.vx, mine.vz);
          marks = (mine.boost > 0 ? 1 : 0) + (mine.spin > 0 ? 2 : 0) + (mine.drift ? 4 : 0) + (mine.shield > 0 ? 16 : 0) + (mine.slow > 0 ? 32 : 0) + (mine.rush > 0 ? 64 : 0);
          lean = -steer * 0.1 - (mine.drift ? Math.sign(mine.drift) * 0.3 : 0);
        }
        m.g.position.set(x, 0, z); m.g.rotation.y = angle;
        turned[i] = marks & 2 ? turned[i]! + dt * 13 : turned[i]! * Math.exp(-10 * dt) % (Math.PI * 2);
        m.body.rotation.y += (lean + turned[i]! - m.body.rotation.y) * Math.min(1, dt * 14);
        const turn = i === me && mine ? steer : Math.max(-1, Math.min(1, -turnTo(p[2], q[2]) * 9));
        bubbles[i]!.visible = (marks & 16) !== 0;
        for (const f of m.flames) { f.visible = (marks & 65) !== 0; f.scale.set(1, 1, 1 + Math.random() * 0.5); }
        const near = ((Math.round(q[5]) % track.n) + track.n) % track.n;
        const lat = i === me && mine ? mine.lat : (x - track.x[near]!) * -Math.cos(track.a[near]!) + (z - track.z[near]!) * Math.sin(track.a[near]!);
        const life = lives[i]!;
        const own = i === me && mine !== null;
        const [c, sn] = [Math.cos(angle), Math.sin(angle)];
        const [vx, vz] = own ? [mine!.vx, mine!.vz] : [(q[0] - p[0]) / (STEP * SEND_EVERY), (q[1] - p[1]) / (STEP * SEND_EVERY)];
        // How the speed changes, smoothed: images and steps do not go at the same time.
        const [ax, az] = [(vx - life.vx) / Math.max(dt, 1e-3), (vz - life.vz) / Math.max(dt, 1e-3)];
        life.vx = vx; life.vz = vz; life.calm = Math.max(0, life.calm - dt);
        const soon = 1 - Math.exp(-11 * dt);
        if (Math.hypot(ax, az) < 400) { life.ax += (ax - life.ax) * soon; life.az += (az - life.az) * soon; }
        const [ahead, right] = [vx * sn + vz * c, -vx * c + vz * sn];
        // The ground under each wheel. `lat` grows to the right of the road.
        const road = turnTo(track.a[near]!, angle + m.body.rotation.y);
        let softs = 0;
        for (const [w, [ox, oz]] of WHEELS.entries()) {
          const at = lat - ox * Math.cos(road) - oz * Math.sin(road);
          life.under[w] = underAt(at, track.half); if (life.under[w] === 'soft') softs += 0.25;
          life.ground[w] = bumpAt(at, track.half, x + ox * c + oz * sn, z - ox * sn + oz * c) * Math.min(1, speed / 4);
        }
        life.ride.step(dt, life.ground, life.ax * sn + life.az * c, -life.ax * c + life.az * sn);
        const spinning = (marks & 2) !== 0;
        const pushing = own ? gas : ahead > 1 && life.ax * sn + life.az * c > -6;
        const rub = b.t < 0 ? 0 : rubbing(right, ahead, pushing, own ? brakes : life.ax * sn + life.az * c < -18, spinning);
        life.box.update(ahead, b.over ? 0 : pushing ? 1 : 0, dt, spinning ? 1 : rub * 0.4);
        life.grime.update(soil, speed, softs, sprayAt(first.track, x), dt);
        m.paint.set(life.grime.dirt, life.grime.wet);
        m.pose(turn, speed, dt, life.ride, own && brakes && ahead > 5 && !mine!.drift);
        life.motor.at(x, 0.7, z); life.motor.set('rpm', life.box.rpm); life.motor.set('load', life.box.load); life.motor.loud(b.over ? 0.25 : (own ? 0.5 : 0.75) * (0.55 + life.box.load * 0.45));
        life.skid.at(x, 0.1, z); life.skid.set('much', softs < 0.6 ? rub : 0); life.skid.loud(rub > 0.12 && softs < 0.6 ? 0.55 : 0);
        effects(i, x, z, angle, speed, marks, lat, own ? Math.abs(mine!.drift) : 0, rub, dt);
        dots.current?.children[i]?.setAttribute('transform', `translate(${-x} ${-z})`);
        if (i === view) {
          const fast = Math.min(1.4, speed / 29);
          wind.set('much', fast * fast * 0.34); wind.set('hertz', 380 + fast * 620);
          // Each curb has its teeth: the faster, the higher.
          const curb = life.under.includes('curb') && speed > 3;
          floor.set('much', curb ? 0.5 : softs * Math.min(1, speed / 9) * 0.55); floor.set('hertz', curb ? 90 + speed * 9 : first.track === 'nieve' ? 1300 : first.track === 'desierto' ? 900 : 480);
          if (softs > 0 && speed > 5 && !CALM) shake = Math.max(shake, softs * 0.16);
        }
      }
      rubber.flush(); prints.flush();
      parts.fire.uniforms.uTime!.value = stage.time.value;
      for (const [i, { x, z }] of track.boxes.entries()) if (boxesWere & (1 << i) && !(b.boxes & (1 << i))) {
        sparks.puff({ kind: 'spark', at: [x, 1.3, z], go: [0, 3, 0], spread: 6, life: 0.6, size: 0.1, color: '#ffc93c', power: 9, weight: 9 }, 20);
        sparks.puff({ kind: 'paper', at: [x, 1.3, z], go: [0, 4, 0], spread: 5, life: 1, size: 0.3, color: '#ffb01f', weight: 9 }, 10);
      }
      boxesWere = b.boxes;
      boxes.forEach((m, i) => { m.visible = (b.boxes & (1 << i)) !== 0; const [c] = m.children; c!.rotation.set(0.35, now / 700 + i, 0); c!.position.y = 1.35 + Math.sin(now / 420 + i) * 0.13; });
      traps(b.traps, () => { /* they do not move */ });
      tops(b.tops, (g, x, z) => { g.position.x += (x - g.position.x) * Math.min(1, dt * 16); g.position.z += (z - g.position.z) * Math.min(1, dt * 16); g.rotation.y += dt * 22; });

      pies(b.pies, (g, x, z) => { g.position.x += (x - g.position.x) * Math.min(1, dt * 18); g.position.z += (z - g.position.z) * Math.min(1, dt * 18); g.rotation.y += dt * 14; });
      for (const [id, o] of balloons) if (!b.balloons.some((n) => n[0] === id)) {
        scene.remove(o.g); balloons.delete(id);
        sparks.puff({ kind: 'spark', at: [o.x, 0.6, o.z], go: [0, 7, 0], spread: 9, life: 0.9, size: 0.2, color: o.color ?? '#5bbcff', power: 4, weight: 14 }, low ? 30 : 80);
        sparks.puff({ kind: 'smoke', at: [o.x, 0.6, o.z], go: [0, 2, 0], spread: 5, life: 0.8, size: 1.2, grow: 3, color: '#d8efff', alpha: 0.5, drag: 1.5 }, 12);
        sound.tone(500, 120, 0.3, 'triangle', 0.14);
      }
      for (const [id, x, z, from] of b.balloons) {
        let o = balloons.get(id);
        if (!o) {
          // It comes from the nearest kart behind; if it is seen too late, it just falls.
          const near = models.map((m) => m.g.position).sort((p, q) => Math.hypot(p.x - x, p.z - z) - Math.hypot(q.x - x, q.z - z))[0]!;
          const color = effectOf(from, 'globo')?.color;
          o = { ...balloonModel(BLAST, color), color, age: 0, x, z, fromX: near.x, fromZ: near.z };
          o.g.position.set(x, 0, z); scene.add(o.g); balloons.set(id, o);
        }
        o.age += dt;
        const t = Math.min(1, o.age / FUSE);
        o.ball.position.set((o.fromX - x) * (1 - t), 1.4 + Math.sin(t * Math.PI) * 6 - t, (o.fromZ - z) * (1 - t));
      }

      if (me < 0) view = b.order[0]!;
      const { x, z } = models[view]!.g.position;
      heading = placed ? mixAngle(heading, models[view]!.g.rotation.y, 1 - Math.exp(-7 * dt)) : models[view]!.g.rotation.y;
      placed = true;
      const speed = view === me && mine ? Math.hypot(mine.vx, mine.vz) : b.k[view]![3];
      const tall = camera.aspect < 1;
      // Speeding up it stays behind, braking it comes closer; and it never goes into the hills beside the road.
      const life = lives[view]!;
      const [s0, c0] = [Math.sin(heading), Math.cos(heading)];
      const pull = CALM ? 0 : Math.max(-1, Math.min(1, (life.ax * s0 + life.az * c0) / 30));
      reach += (pull * 0.9 - reach) * Math.min(1, dt * 3);
      tilt += ((CALM ? 0 : life.ride.roll * 0.35) - tilt) * Math.min(1, dt * 5);
      const near = ((Math.round(b.k[view]![5]) % track.n) + track.n) % track.n;
      const lat = view === me && mine ? mine.lat : (x - track.x[near]!) * -Math.cos(track.a[near]!) + (z - track.z[near]!) * Math.sin(track.a[near]!);
      const want = (tall ? 9 : 7.2) + speed * 0.03 + reach;
      const back = roomBehind(lat, -Math.sin(turnTo(track.a[near]!, heading)), want, cameraLimit(track));
      shake = Math.max(0, shake - dt * 2.2);
      const [jx, jy] = [Math.sin(now * 0.061) * shake * shake * 0.35, Math.sin(now * 0.083) * shake * shake * 0.3];
      camera.position.set(x - Math.sin(heading) * back + jx, (tall ? 5 : 3.5) + (want - back) * 0.45 + jy, z - Math.cos(heading) * back);
      camera.lookAt(x + Math.sin(heading) * 7, 1.2, z + Math.cos(heading) * 7);
      if (tilt) camera.rotateZ(tilt);
      const fov = (tall ? 74 : 62) + Math.max(0, speed - 20) * (CALM ? 0.25 : 0.75);
      camera.fov += (fov - camera.fov) * Math.min(1, dt * 5);
      camera.updateProjectionMatrix();
      stage.post.speed = CALM || low ? 0 : Math.max(0, Math.min(1, (speed - 23) / 18));
      camera.updateMatrixWorld();
      if (first.track === 'costa') space.bed('waves', 0.15 + 0.85 * Math.max(0, Math.min(1, (60 - x) / 80)));
      space.frame(camera, dt);
    }, () => setShow('ready'));
    return () => { stop(); keys.stop(); space.dispose(); rubber.dispose(); prints.dispose(); stage.dispose(); };
  }, [first, again]);

  return (
    <div className="arena" ref={host}>
      <Veil show={show} />
      {hud && (
        <>
          <div className="race" role="status"><b>{hud.place}°<small> de {hud.of}</small></b><span>Vuelta {hud.lap} de {hud.laps}</span><span>{hud.time}</span>{hud.note && <em>{hud.note}</em>}</div>
          {hud.big && <strong className="shoutout" key={hud.big}>{hud.big}</strong>}
          {hud.cry && !hud.big && <strong className="shoutout cry" key={hud.cry}>{hud.cry}</strong>}
          {first.me >= 0 && (hud.item
            ? <Hold className="item full" label={`Usar ${ITEM[hud.item][1]}`} on={(d) => { pads.current.use = d; }}><span aria-hidden="true">{own?.icon ?? ITEM[hud.item][0]}</span>{ITEM[hud.item][1]}{!TOUCH && <small>Tecla E</small>}</Hold>
            : <div className="pad item" aria-hidden="true" />)}
        </>
      )}
      <svg className="map" viewBox={map.box} aria-hidden="true"><polygon points={map.line} /><g ref={dots}>{first.nicks.map((nick, i) => <circle key={nick} r={i === first.me ? 9 : 7} fill={`#${COLORS[i % COLORS.length]!.toString(16).padStart(6, '0')}`} data-me={i === first.me || undefined} />)}</g></svg>
      {TOUCH && first.me >= 0 && (
        <>
          <div className="pads left"><Hold label="Izquierda" on={(d) => { pads.current.left = d; }}>◀</Hold><Hold label="Derecha" on={(d) => { pads.current.right = d; }}>▶</Hold></div>
          <div className="pads right"><Hold label="Derrapar" className="main" on={(d) => { pads.current.brake = d; }}>Derrapar</Hold></div>
        </>
      )}
    </div>
  );
}
