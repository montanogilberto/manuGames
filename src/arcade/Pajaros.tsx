import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { CARRY, fishAt, PER_SCHOOL, SCHOOLS, SEND_EVERY, sitesOf, soar, STEP, type News, type PajarosAct, type PajarosView } from '../../shared/arcade/pajaros.ts';
import { groundAt, type Flyer, type Input, type MapId } from '../../shared/arcade/vuelo.ts';
import { putGlow } from './looks.ts';
import { net } from './net.ts';
import { birdModel, fishingWorld, inThermal, signOf, surfaceAt, trailOf, under, type BirdModel } from './pajarosScene.ts';
import { CALM, createStage, label, mix, mixAngle, NoGraphics, Timeline, turnTo, watchKeys, type Stage } from './scene.ts';
import { islandSetting, skyWorld } from './skyWorld.ts';
import { sound } from './sound.ts';
import { Hold, Stick, TOUCH } from './touch.tsx';
import { Veil, type Show } from './Veil.tsx';
import './pajaros.css';

interface Hud { place: number; of: number; points: number; time: string; hurry: boolean; fish: number; golds: number; big: string; note: string; ranks: [seat: number, points: number][] }
type Tidings = { id: number; kind: 'good' | 'gold' | 'bad' | 'plain'; text: string };
const clock = (ms: number) => { const s = Math.ceil(ms / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
const FishIcon = (props: { 'data-on'?: string }) => <svg viewBox="0 0 34 20" aria-hidden="true" {...props}><path d="M2 3l8 5C14 3 19 2 23 3c5 1 8 4 10 7-2 3-5 6-10 7-4 1-9 0-13-5l-8 5 3-7z" /></svg>;
const NestIcon = () => <svg viewBox="0 0 34 26" aria-hidden="true"><path d="M1 13h32c-1 8-7 12-16 12S2 21 1 13z" /><path fill="#fff" d="M7 11c0-5 2-8 4-8s4 3 4 8zm12 0c0-5 2-8 4-8s4 3 4 8zm-6 0c0-6 2-10 4-10s4 4 4 10z" /></svg>;

/** The place seen from above, with +Z going up: X and Z are both turned around. */
const REACH = 340;
function chart(map: MapId): string {
  const n = 128;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = n;
  const c = canvas.getContext('2d')!;
  const image = c.createImageData(n, n);
  const [low, high] = { islas: [[222, 205, 150], [70, 128, 62]], canon: [[222, 170, 112], [140, 70, 42]], glaciar: [[150, 172, 196], [248, 252, 255]] }[map] as [number[], number[]];
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const h = groundAt(map, (0.5 - (i + 0.5) / n) * 2 * REACH, (0.5 - (j + 0.5) / n) * 2 * REACH);
    const k = Math.min(1, h / 40);
    const color = h < 0 ? [24 - h * 1.5, 92 - h * -4, 138 + h * 5] : low.map((v, x) => v + (high[x]! - v) * k);
    image.data.set([...color, 235], (j * n + i) * 4);
  }
  c.putImageData(image, 0, 0);
  return canvas.toDataURL();
}

export default function Pajaros() {
  const host = useRef<HTMLDivElement>(null);
  const dots = useRef<SVGGElement>(null);
  const shoals = useRef<SVGGElement>(null);
  const power = useRef<HTMLDivElement>(null);
  const marks = useRef<HTMLDivElement>(null);
  const pads = useRef({ x: 0, y: 0, flap: false });
  const [hud, setHud] = useState<Hud | null>(null);
  const [tidings, setTidings] = useState<Tidings | null>(null);
  const [show, setShow] = useState<Show>('loading');
  /** Grows when everything has to be drawn again from zero. */
  const [again, setAgain] = useState(0);
  const [first] = useState(() => net.get().view as PajarosView);
  const { me, map } = first;
  const ground = useMemo(() => chart(map), [map]);
  const sites = sitesOf(map);

  useEffect(() => {
    let stage: Stage;
    try { stage = createStage(host.current!, islandSetting(map)); } catch (e) { if (e instanceof NoGraphics) { setShow('none'); return; } throw e; }
    stage.lost(() => { setShow('loading'); setAgain((v) => v + 1); });
    const { scene, camera, sparks } = stage;
    scene.add(skyWorld(stage, map));
    const world = fishingWorld(stage, map, first.nicks.length, me);
    // The parts that nobody may be using at the end.
    stage.owned.push(world.parts.plumage, world.parts.scales, world.parts.gold, world.parts.fish, world.parts.goldFish);
    scene.add(world.g);
    const names: THREE.Sprite[] = [];
    const birds: BirdModel[] = first.nicks.map((nick, i) => {
      const m = birdModel(i, world.parts);
      putGlow(m.g, i, 6, 0);
      if (i !== me) { const l = label(nick); names[i] = l; l.position.y = 2.1; l.scale.multiplyScalar(1.25); m.g.add(l); }
      scene.add(m.g);
      return m;
    });
    const shades = birds.map(() => { const s = under(); scene.add(s.mesh); return s; });
    const { many } = world;

    const time = new Timeline<PajarosView>(STEP * SEND_EVERY * 1000);
    /** Our bird as we already see it, some steps ahead of the server. */
    let mine: Flyer | null = null;
    let last: Flyer | null = null;
    let load = 0;
    let pending: { n: number; input: Input }[] = [];
    let n = 0;
    let clockAt = 0;
    let matchAt = first.t;
    /** What the server corrected, which is hidden little by little. */
    const slip = { x: 0, y: 0, z: 0, a: 0 };
    let shown = '';
    let before: PajarosView | null = null;
    let heard = first.news.at(-1)?.[0] ?? 0;
    let quietAt = 0;
    let shake = 0;
    const say = (kind: Tidings['kind'], text: string) => { setTidings({ id: performance.now(), kind, text }); quietAt = performance.now() + 2200; };
    /** Water, feathers and light of what just happened, and its sound if it was ours. */
    const tell = ([, kind, who, from, amount]: News) => {
      const { x, y, z } = birds[who]!.g.position;
      const ours = who === me;
      if (kind === 'pesca' || kind === 'oro') {
        world.splash(x, z, 1);
        if (kind === 'oro') sparks.puff({ kind: 'spark', at: [x, y, z], go: [0, 5, 0], spread: 6, life: 0.9, size: 0.12, color: '#ffc42e', power: 9, weight: 9 }, Math.ceil(34 * many));
        if (ours) { sound.tone(900, 260, 0.16, 'sine', 0.14); sound.tune(kind === 'oro' ? [784, 988, 1319, 1568] : [660, 880], 0.07); say(kind === 'oro' ? 'gold' : 'good', kind === 'oro' ? '¡Pez dorado! Vale 3' : amount === CARRY ? '¡Llevas 3! Regresa a tu nido' : '¡Pescaste uno!'); }
      } else if (kind === 'nido') {
        const at = sites.nests[who]!;
        const color = signOf(who);
        sparks.puff({ kind: 'paper', at: [at.x, at.y + 1.2, at.z], go: [0, 7, 0], spread: 5, life: 1.8, size: 0.34, color, power: 1.2, weight: 7, drag: 0.5 }, Math.ceil(30 * many));
        sparks.puff({ kind: 'spark', at: [at.x, at.y + 1, at.z], go: [0, 8, 0], spread: 5, life: 1, size: 0.12, color: '#ffe08a', power: 6, weight: 9 }, Math.ceil(30 * many));
        if (ours) { if (amount >= 5) sound.win(); else sound.good(); say(amount >= 5 ? 'gold' : 'good', `+${amount} ${amount === 1 ? 'punto' : 'puntos'}`); }
      } else {
        const victim = birds[from]!.g.position;
        for (const seat of [from, who]) sparks.puff({ kind: 'paper', at: victim.toArray(), go: [0, 1.5, 0], spread: 4.5, life: 2, size: 0.32, color: signOf(seat), weight: 3, drag: 0.75 }, Math.ceil(12 * many));
        if (ours) { sound.tune([440, 660, 880], 0.06); say('good', `Le quitaste un pez a ${first.nicks[from]}`); }
        if (from === me) { sound.bad(); say('bad', `${first.nicks[who]} te quitó un pez`); if (!CALM) shake = 1; }
      }
    };
    const stop = net.onView((raw) => {
      const v = raw as PajarosView;
      time.push(v);
      matchAt = v.t; clockAt = performance.now();
      if (v.mine) {
        const { ack, k } = v.mine;
        load = v.b[v.me]![8];
        n = Math.max(n, ack);
        pending = pending.filter((p) => p.n > ack);
        const next = { ...k };
        for (const p of pending) soar(next, p.input, map, load);
        if (mine) {
          const far = Math.hypot(mine.x - next.x, mine.y - next.y, mine.z - next.z);
          if (far < 14) { slip.x += mine.x - next.x; slip.y += mine.y - next.y; slip.z += mine.z - next.z; slip.a += turnTo(next.a, mine.a); } else slip.x = slip.y = slip.z = slip.a = 0;
          if (last) { last.x += next.x - mine.x; last.y += next.y - mine.y; last.z += next.z - mine.z; last.a += next.a - mine.a; }
        } else last = { ...next };
        mine = next;
      }
      for (const item of v.news) if (item[0] > heard) { heard = item[0]; tell(item); }
      const count = Math.ceil(-v.t / 1000);
      const counted = before ? Math.ceil(-before.t / 1000) : count;
      if (count !== counted && count < 4 && count >= 0) sound.tone(count > 0 ? 440 : 880, undefined, count > 0 ? 0.18 : 0.5);
      if (before && v.left <= 10_000 && Math.ceil(v.left / 1000) !== Math.ceil(before.left / 1000)) sound.tone(v.left > 0 ? 980 : 520, undefined, v.left > 0 ? 0.08 : 0.6, 'square', 0.05);
      before = v;
      for (const [i, m] of birds.entries()) { m.carry(v.b[i]![8], v.b[i]![9]); world.fill(i, v.b[i]![11]); }
      const at = v.me >= 0 ? v.me : v.order[0]!;
      const b = v.b[at]!;
      const next: Hud = {
        place: v.order.indexOf(at) + 1, of: v.b.length, points: b[10], time: clock(v.left), hurry: v.left <= 15_000, fish: b[8], golds: b[9],
        big: count > 3 ? '¡Prepárate!' : count > 0 ? String(count) : v.t < 900 ? '¡A volar!' : v.over ? '¡Tiempo!' : '',
        note: v.me < 0 ? 'Estás mirando esta partida' : b[8] === CARRY ? 'Regresa a tu nido' : '',
        ranks: v.order.map((seat) => [seat, v.b[seat]![10]]),
      };
      const text = JSON.stringify(next);
      if (text !== shown) { shown = text; setHud(next); }
    });

    const keys = watchKeys();
    const stick = { x: 0, y: 0 };
    const read = (): Input => {
      const p = pads.current;
      const kx = (keys.any('ArrowRight', 'KeyD') ? 1 : 0) - (keys.any('ArrowLeft', 'KeyA') ? 1 : 0);
      const ky = (keys.any('ArrowUp', 'KeyW') ? 1 : 0) - (keys.any('ArrowDown', 'KeyS') ? 1 : 0);
      // Keys are all or nothing; the wings lean gradually.
      const go = (from: number, to: number) => from + Math.max(-0.09, Math.min(0.09, to - from));
      stick.x = go(stick.x, kx || p.x); stick.y = go(stick.y, ky || p.y);
      return [Math.round(stick.x * 100) / 100, Math.round(stick.y * 100) / 100, keys.any('Space') || p.flap ? 1 : 0, 0];
    };

    /** What each bird left undone in the last frame, to make the same amount of water whatever the speed of the screen. */
    const owed = birds.map(() => 0);
    /** Spray, and the trails of the wings. Only for the eyes: the server knows nothing of this. */
    const effects = (i: number, k: { x: number; y: number; z: number; a: number; r: number; v: number }, safe: boolean, floor: number, dt: number) => {
      const near = Math.hypot(k.x - camera.position.x, k.z - camera.position.z);
      if (near > 160) return;
      owed[i]! += dt * (near < 50 ? 40 : 12) * many;
      const times = Math.floor(owed[i]!);
      owed[i]! -= times;
      if (!times) return;
      const [fx, fz] = [Math.sin(k.a), Math.cos(k.a)];
      const wet = groundAt(map, k.x, k.z) < -0.3 && k.y - floor < 2;
      const trail = trailOf(i);
      for (const s of [1, -1]) {
        const [x, y, z] = [k.x + fz * s * 1.7 - fx * 0.7, k.y + s * k.r * 1.2, k.z - fx * s * 1.7 - fz * 0.7];
        if (wet) {
          sparks.puff({ kind: 'smoke', at: [k.x + fz * s * 0.7 - fx, floor + 0.65, k.z - fx * s * 0.7 - fz], go: [fx * k.v * 0.25 + fz * s * 2.2, 1.7, fz * k.v * 0.25 - fx * s * 2.2], spread: 1.3, life: 0.55, size: 0.34, grow: 3.4, color: '#eef8ff', alpha: 0.26, weight: 4, drag: 1 }, times);
          sparks.puff({ kind: 'spark', at: [k.x + fz * s * 0.5 - fx, floor + 0.2, k.z - fx * s * 0.5 - fz], go: [fx * k.v * 0.35 + fz * s * 3, 3.6, fz * k.v * 0.35 - fx * s * 3], spread: 1.2, life: 0.5, size: 0.07, color: '#dff4ff', power: 1.4, weight: 13 }, times);
        }
        if (k.v > 31 || trail) sparks.puff({ kind: 'spark', at: [x, y, z], go: [fx * k.v * 0.5, 0, fz * k.v * 0.5], life: 0.4, size: 0.07, color: trail ?? '#ffffff', power: trail ? 2.4 : 0.9, alpha: 0.5 }, times);
      }
      if (safe) sparks.puff({ kind: 'spark', at: [k.x, k.y, k.z], go: [fx * k.v, 0.5, fz * k.v], spread: 2.4, life: 0.5, size: 0.08, color: '#a8e4ff', power: 3 }, times);
    };

    const spot = new THREE.Vector3();
    /** Where the marks of this frame are. */
    let taken: [number, number][] = [];
    /** Puts a mark over a place of the world, or at the edge of the screen, pointing at it. */
    const point = (i: number, to: { x: number; y: number; z: number } | null, from: THREE.Vector3, weak = false) => {
      const el = marks.current?.children[i] as HTMLElement | undefined;
      if (!el) return;
      // Right under the beak it would only cover what it points at.
      el.hidden = !to || Math.hypot(to.x - from.x, to.y - from.y, to.z - from.z) < 16;
      if (!to || el.hidden) return;
      const { clientWidth: w, clientHeight: h } = host.current!;
      spot.set(to.x, to.y, to.z).applyMatrix4(camera.matrixWorldInverse);
      const behind = spot.z > -1;
      let [x, y] = [spot.x, spot.y];
      const f = h / 2 / Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
      if (behind) { const l = Math.hypot(x, y) || 1; [x, y] = [(x / l) * 4000, (y / l) * 4000 - 900]; } else { x = (x / -spot.z) * f; y = (y / -spot.z) * f; }
      // Room for the counters above and the buttons below.
      const [mx, my] = [w / 2 - 34, h * (TOUCH ? 0.26 : 0.36)];
      const over = Math.max(Math.abs(x) / mx, Math.abs(y) / my);
      const out = behind || over > 1;
      if (out) { x /= Math.max(1, over); y /= Math.max(1, over); }
      // The list of points is at the left, except on small screens.
      if (out && w > 860 && h > 460 && x < 220 - w / 2) y = Math.min(y, h / 2 - 375);
      const arrow = Math.atan2(-y, x);
      // Two marks at the same place could not be read.
      for (const [ox, oy] of taken) if (Math.abs(x - ox) < 46 && Math.abs(y - oy) < 54) { if (Math.abs(x) > mx - 60) y = oy + (oy > 0 ? -54 : 54); else x = ox + (x < ox ? -46 : 46); }
      taken.push([x, y]);
      el.style.transform = `translate(${(w / 2 + x).toFixed(1)}px, ${(h / 2 - y - 17).toFixed(1)}px)`;
      el.toggleAttribute('data-out', out); el.toggleAttribute('data-weak', weak);
      (el.children[1] as HTMLElement).style.transform = `rotate(${arrow}rad)`;
      const meters = `${Math.round(Math.hypot(to.x - from.x, to.z - from.z))} m`;
      if (el.children[2]!.textContent !== meters) el.children[2]!.textContent = meters;
    };

    let left = 0;
    let waiting: Input[] = [];
    let view = me >= 0 ? me : 0;
    let placed = false;
    let [heading, nose, hurtAt, warm] = [0, 0, 0, false];
    const eye = new THREE.Vector3();
    const nowAt = birds.map((_, i) => ({ x: first.b[i]![0], y: first.b[i]![1], z: first.b[i]![2], a: first.b[i]![3], p: 0, r: 0, v: 0 }));
    stage.loop((dt, now) => {
      const s = time.sample();
      if (!s) return;
      const { a, b, k } = s;
      if (quietAt && now > quietAt) { quietAt = 0; setTidings(null); }
      const over = time.last!.over;
      const ms = Math.min(matchAt + (over ? 0 : now - clockAt), first.t < 0 || !over ? Infinity : matchAt);
      if (mine && ms >= 0 && !over) {
        left += dt;
        while (left >= STEP) {
          left -= STEP;
          const input = read();
          last = { ...mine };
          if (soar(mine, input, map, load) && now - hurtAt > 450) {
            hurtAt = now;
            sound.tone(130, 60, 0.18, 'sine', 0.25);
            if (!CALM) shake = 0.6;
            sparks.puff({ kind: 'paper', at: [mine.x, mine.y, mine.z], go: [0, 2, 0], spread: 3, life: 1.3, size: 0.26, color: signOf(me), weight: 3, drag: 0.75 }, Math.ceil(6 * many));
          }
          pending.push({ n: ++n, input });
          waiting.push(input);
          if (waiting.length >= SEND_EVERY) { const act: PajarosAct = { n, i: waiting }; net.act(act); waiting = []; }
        }
        // Without a connection there is no use in keeping them all.
        if (pending.length > 90) pending = pending.slice(-90);
      }
      const fade = Math.exp(-9 * dt);
      slip.x *= fade; slip.y *= fade; slip.z *= fade; slip.a *= fade;
      const hover = b.t < 0 || over;
      for (const [i, m] of birds.entries()) {
        const [p, q] = [a.b[i]!, b.b[i]!];
        const o = nowAt[i]!;
        Object.assign(o, { x: mix(p[0], q[0], k), y: mix(p[1], q[1], k), z: mix(p[2], q[2], k), a: mixAngle(p[3], q[3], k), p: mix(p[4], q[4], k), r: mix(p[5], q[5], k), v: mix(p[6], q[6], k) });
        let flapping = (q[7] & 1) === 1;
        if (i === me && mine && last) {
          const f = left / STEP;
          Object.assign(o, { x: mix(last.x, mine.x, f) + slip.x, y: mix(last.y, mine.y, f) + slip.y, z: mix(last.z, mine.z, f) + slip.z, a: mixAngle(last.a, mine.a, f) + slip.a, p: mix(last.p, mine.p, f), r: mix(last.r, mine.r, f), v: mine.v });
          flapping = mine.pushing;
        }
        const floor = surfaceAt(map, o.x, o.z, stage.time.value);
        // The waves go up and down, and the rules do not know it: nobody is seen under the water.
        o.y = Math.max(o.y, floor + 0.75);
        m.g.position.set(o.x, o.y + (hover ? Math.sin(now / 500 + i) * 0.15 : 0), o.z); m.g.rotation.y = o.a;
        // Too near, a name would cover everything.
        if (names[i]) names[i].visible = camera.position.distanceToSquared(m.g.position) > 64;
        const beat = m.pose({ p: o.p, r: o.r, speed: o.v, flapping, hover: hover || i !== me && (q[7] & 4) !== 0 }, dt, now);
        if (beat && i === me && !hover) sound.tone(170, 75, 0.13, 'sine', 0.13);
        shades[i]!.at(map, o.x, o.y, o.z, o.a, floor);
        if (!hover) effects(i, o, (q[7] & 2) !== 0, floor, dt);
        dots.current?.children[i]?.setAttribute('transform', `translate(${(-o.x).toFixed(1)} ${(-o.z).toFixed(1)}) rotate(${((-o.a * 180) / Math.PI).toFixed(0)})`);
      }
      world.move(Math.max(0, ms), b.fish, b.gold);

      if (me < 0) view = b.order[0]!;
      const o = nowAt[view]!;
      const settle = placed ? dt : 10;
      placed = true;
      heading = mixAngle(heading, o.a, 1 - Math.exp(-5.5 * settle));
      nose += (o.p - nose) * (1 - Math.exp(-4 * settle));
      const tall = camera.aspect < 1;
      const back = (tall ? 9.5 : 8) + o.v * 0.05;
      shake = Math.max(0, shake - dt * 2.2);
      const [jx, jy] = [Math.sin(now * 0.061) * shake * shake * 0.4, Math.sin(now * 0.083) * shake * shake * 0.35];
      // Before starting, it goes around the bird until it is behind it.
      const swing = CALM || hover && over ? 0 : Math.max(0, Math.min(1, -(ms + 700) / 3000));
      const turn = heading + swing * swing * (3 - 2 * swing) * 2.5;
      const flat = back * Math.cos(nose * 0.55);
      eye.set(o.x - Math.sin(turn) * flat + jx, o.y + (tall ? 3.4 : 2.7) - Math.sin(nose * 0.55) * back + jy, o.z - Math.cos(turn) * flat);
      eye.y = Math.max(eye.y, surfaceAt(map, eye.x, eye.z, stage.time.value) + 1.3);
      camera.position.copy(eye);
      const ahead = 9 * (1 - swing);
      camera.lookAt(o.x + Math.sin(heading) * ahead, o.y + 0.7 + Math.sin(nose) * 5 * (1 - swing), o.z + Math.cos(heading) * ahead);
      if (!CALM) camera.rotateZ(-o.r * 0.1 * (1 - swing));
      const fov = (tall ? 74 : 62) + (CALM ? 0 : Math.max(0, o.v - 21) * 0.75);
      camera.fov += (fov - camera.fov) * Math.min(1, dt * 4);
      camera.updateProjectionMatrix(); camera.updateMatrixWorld();
      stage.post.speed = CALM ? 0 : Math.max(0, Math.min(1, (o.v - 32) / 14));

      const inside = !hover && inThermal(map, o.x, o.y, o.z);
      if (inside && !warm && view === me) sound.tone(260, 520, 0.6, 'sine', 0.07);
      warm = inside;
      shoals.current?.childNodes.forEach((el, i) => { const gold = (b.gold & (1 << i)) !== 0; (el as SVGElement).toggleAttribute('data-gold', gold); (el as SVGElement).style.opacity = gold || (b.fish >> (i * PER_SCHOOL)) & (2 ** PER_SCHOOL - 1) ? '1' : '.2'; });
      if (me >= 0) {
        const at = birds[me]!.g.position;
        const carried = b.b[me]![8];
        const near = (has: (i: number) => boolean) => { let [best, least] = [-1, Infinity]; for (let i = 0; i < SCHOOLS; i++) { const c = sites.schools[i]!; const far = Math.hypot(c.x - at.x, c.z - at.z); if (has(i) && far < least) { best = i; least = far; } } return best; };
        const full = carried >= CARRY || over;
        const fish = near((i) => ((b.fish >> (i * PER_SCHOOL)) & (2 ** PER_SCHOOL - 1)) !== 0);
        const gold = near((i) => (b.gold & (1 << i)) !== 0);
        const nest = sites.nests[me]!;
        taken = [];
        point(0, over || hover ? null : { ...nest, y: nest.y + 3 }, at, !carried);
        point(1, full || hover || fish < 0 || fish === gold ? null : { ...sites.schools[fish]!, y: 2 }, at);
        point(2, full || hover || gold < 0 ? null : { ...fishAt(map, gold, PER_SCHOOL, ms), y: 3 }, at);
        if (mine && power.current) { (power.current.firstChild as HTMLElement).style.transform = `scaleX(${mine.charge.toFixed(3)})`; power.current.toggleAttribute('data-low', mine.charge < 0.2); }
      }
    }, () => setShow('ready'));
    return () => { stop(); keys.stop(); stage.dispose(); };
  }, [first, again, map, me, sites]);

  return (
    <div className="arena" ref={host}>
      <Veil show={show} />
      {hud && (
        <>
          <div className="race fishing" role="status">
            <div className="points"><b>{hud.place}°<small> de {hud.of}</small></b><span data-hurry={hud.hurry || undefined}>{hud.time}</span></div>
            <span>{hud.points} {hud.points === 1 ? 'punto' : 'puntos'}</span>
            {me >= 0 && <div className="power" ref={power} role="img" aria-label="Fuerza para aletear"><i /></div>}
            <div className="catch" role="img" aria-label={`Llevas ${hud.fish} de ${CARRY} peces`}>{Array.from({ length: CARRY }, (_, i) => <FishIcon key={i} data-on={i < hud.golds ? 'oro' : i < hud.fish ? 'pez' : undefined} />)}</div>
            {hud.note && <em>{hud.note}</em>}
          </div>
          <ol className="ranks" aria-label="Puntos de todos">{hud.ranks.map(([seat, points]) => <li key={seat} data-me={seat === me || undefined}><i style={{ background: signOf(seat) }} /><span>{seat === me ? 'Tú' : first.nicks[seat]}</span>{points}</li>)}</ol>
          {hud.big && <strong className="shoutout" key={hud.big}>{hud.big}</strong>}
          {tidings && !hud.big && <p className="tidings" role="status" key={tidings.id} data-kind={tidings.kind}>{tidings.text}</p>}
        </>
      )}
      {me >= 0 && <div ref={marks} aria-hidden="true" style={{ inset: 0, pointerEvents: 'none' }}>{(['nido', 'pesca', 'oro'] as const).map((kind) => <div className="mark" key={kind} data-kind={kind} hidden style={{ position: 'absolute' }}><b>{kind === 'nido' ? <NestIcon /> : <FishIcon />}</b><i /><span /></div>)}</div>}
      <svg className="map sky" viewBox={`${-REACH} ${-REACH} ${REACH * 2} ${REACH * 2}`} aria-hidden="true">
        <image href={ground} x={-REACH} y={-REACH} width={REACH * 2} height={REACH * 2} />
        {sites.thermals.map((t, i) => <circle key={i} className="warm" cx={-t.x} cy={-t.z} r={17} />)}
        <g ref={shoals}>{sites.schools.map((s, i) => <circle key={i} className="shoal" cx={-s.x} cy={-s.z} r={13} />)}</g>
        {first.nicks.map((nick, i) => <circle key={nick} className="home" cx={-sites.nests[i]!.x} cy={-sites.nests[i]!.z} r={i === me ? 24 : 15} style={{ stroke: signOf(i) }} />)}
        <g ref={dots}>{first.nicks.map((nick, i) => (i === me ? <path key={nick} className="me" d="M0-32 20 22 0 10-20 22z" /> : <circle key={nick} r={15} fill={signOf(i)} />))}</g>
      </svg>
      {TOUCH && me >= 0 && (
        <>
          <Stick on={(x, y) => { pads.current.x = x; pads.current.y = -y; }} />
          <div className="pads right"><Hold label="Aletear" className="main" on={(d) => { pads.current.flap = d; }}>Aletear</Hold></div>
        </>
      )}
    </div>
  );
}
