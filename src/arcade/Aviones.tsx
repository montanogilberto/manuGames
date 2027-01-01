import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { advance, aim, RANGE, RINGED, routeOf, SHOT, type AvionesView, type Plane } from '../../shared/arcade/aviones.ts';
import { floorAt, groundAt, SEND_EVERY, STEP, WORLD_R, type FlyAct, type Input, type MapId } from '../../shared/arcade/vuelo.ts';
import './aviones.css';
import { COLORS, css, paintballs, planeModel, planeParts, ringSet, TIP, trails } from './avionesScene.ts';
import { putGlow, paintOf } from './looks.ts';
import { net } from './net.ts';
import { CALM, createStage, label, mix, mixAngle, NoGraphics, Timeline, turnTo, watchKeys, type Stage } from './scene.ts';
import { islandSetting, skyWorld } from './skyWorld.ts';
import { sound } from './sound.ts';
import { Hold, Stick, TOUCH } from './touch.tsx';
import { Veil, type Show } from './Veil.tsx';

interface Hud { place: number; of: number; count: string; time: string; hurry: boolean; big: string; note: string }
const clock = (ms: number) => `${Math.floor(ms / 60_000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}`;
/** The dust that a plane raises when it flies low over the ground. */
const DUST: Record<MapId, string> = { islas: '#cdbb8c', canon: '#c98a58', glaciar: '#eef4fb' };
/** Half of the side of the map, in meters. */
const SEEN = WORLD_R * 1.04;
/** Seconds that what it says about a shot stays. */
const SAID_MS = 1700;

/** The land seen from above, with the same colors as the place. Both X and Z are turned around, as in kartGMO. */
function chart(canvas: HTMLCanvasElement, map: MapId): void {
  const side = canvas.width = canvas.height = 110;
  const c = canvas.getContext('2d')!;
  const image = c.createImageData(side, side);
  const [low, high] = { islas: [[214, 196, 140], [72, 128, 58]], canon: [[196, 144, 92], [142, 78, 46]], glaciar: [[120, 142, 164], [240, 246, 252]] }[map] as [number[], number[]];
  for (let j = 0; j < side; j++) for (let i = 0; i < side; i++) {
    const y = groundAt(map, (1 - (i / side) * 2) * SEEN, (1 - (j / side) * 2) * SEEN);
    const k = Math.min(1, Math.max(0, y / 34));
    image.data.set(y < 0 ? [26 + Math.max(-9, y) * 1.4, 104 + Math.max(-9, y) * 5, 142 + Math.max(-9, y) * 4, 255] : [0, 1, 2].map((n) => mix(low[n]!, high[n]!, k)).concat(255), (j * side + i) * 4);
  }
  c.putImageData(image, 0, 0);
}

export default function Aviones() {
  const host = useRef<HTMLDivElement>(null);
  const [crafts, dots, land] = [useRef<SVGGElement>(null), useRef<SVGGElement>(null), useRef<HTMLCanvasElement>(null)];
  const [goal, sight, turbo, energy] = [useRef<HTMLDivElement>(null), useRef<HTMLDivElement>(null), useRef<HTMLDivElement>(null), useRef<HTMLDivElement>(null)];
  const pads = useRef({ x: 0, y: 0, push: false, use: false });
  const [hud, setHud] = useState<Hud | null>(null);
  const [splats, setSplats] = useState<{ id: number; color: string; x: number; y: number; turn: number }[]>([]);
  const [show, setShow] = useState<Show>('loading');
  /** Grows when everything has to be drawn again from zero. */
  const [again, setAgain] = useState(0);
  const [first] = useState(() => net.get().view as AvionesView);
  const { me, map, play } = first;
  const race = play === 'carrera';
  const [colors] = useState(() => first.nicks.map((_, i) => { const own = paintOf(i); const main = own?.main ?? COLORS[i % COLORS.length]!; return { main, second: own?.second ?? 0x232a35, trail: own?.trail ?? new THREE.Color(main).lerp(new THREE.Color(0xffffff), 0.55).getHex() }; }));

  useEffect(() => { chart(land.current!, map); }, [map]);
  useEffect(() => {
    const route = routeOf(map);
    const { rings } = route;
    let stage: Stage;
    try { stage = createStage(host.current!, islandSetting(map)); } catch (e) { if (e instanceof NoGraphics) { setShow('none'); return; } throw e; }
    stage.lost(() => { setShow('loading'); setAgain((v) => v + 1); });
    const { scene, camera, sparks, quality } = stage;
    scene.add(skyWorld(stage, map));
    const set = ringSet(stage, route, !race);
    const lines = trails(quality.tier === 'low' ? 220 : 560, stage.time);
    const balls = paintballs();
    const parts = planeParts(stage);
    // The parts that no plane may be using at the end.
    stage.owned.push(set, parts.fire, parts.flame, parts.guard, parts.bubble);
    scene.add(set.g, lines.mesh, balls.mesh);
    const names: (THREE.Sprite | null)[] = [];
    const models = first.nicks.map((nick, i) => {
      const m = planeModel(stage, colors[i]!, parts);
      putGlow(m.g, i, 9, 0);
      const l = i === me ? null : label(nick);
      if (l) { m.g.add(l); names.push(l); } else names.push(null);
      scene.add(m.g);
      return m;
    });

    const time = new Timeline<AvionesView>(STEP * SEND_EVERY * 1000);
    /** Our plane as we already see it, some steps ahead of the server. */
    let mine: Plane | null = null;
    let last: Plane | null = null;
    let pending: { n: number; input: Input }[] = [];
    let n = 0;
    let clockAt = 0;
    let raceAt = first.t;
    /** What the server corrected, which is hidden little by little. */
    const slip = { x: 0, y: 0, z: 0, a: 0, p: 0 };
    let shown = '';
    let before: AvionesView | null = null;
    let seen = first.shots.at(-1)?.[0] ?? 0;
    let said = { text: '', until: 0 };
    let shake = 0;
    let splat = 0;
    let view = me >= 0 ? me : first.order[0]!;
    const mid = new THREE.Vector3();
    /** Paint that arrives: a cloud and drops of its color. */
    const burst = (at: THREE.Vector3, color: number, big: boolean) => {
      const place = at.toArray();
      sparks.puff({ kind: 'smoke', at: place, go: [0, 1, 0], spread: big ? 7 : 4, life: big ? 1.1 : 0.7, size: big ? 1.8 : 1, grow: 3.2, color, power: 1.5, alpha: 0.85, drag: 2 }, big ? 16 : 7);
      sparks.puff({ kind: 'paper', at: place, go: [0, 3, 0], spread: big ? 13 : 8, life: 1, size: big ? 0.5 : 0.32, color, power: 1.4, weight: 12, drag: 1 }, big ? 34 : 12);
      if (big) sparks.puff({ kind: 'spark', at: place, spread: 16, life: 0.7, size: 0.18, color, power: 6, drag: 1.5 }, 24);
    };
    const throwPaint = (from: number, to: number, out = false) => {
      const { g } = models[from]!;
      const start = mid.set(0, -0.3, 3).applyQuaternion(g.quaternion).add(g.position).clone();
      const c = colors[from]!.main;
      const miss = new THREE.Vector3(0, 0, RANGE * 0.9).applyQuaternion(g.quaternion).add(start);
      balls.fire(start, () => (to >= 0 ? models[to]!.g.position : miss), c, (at) => {
        if (to < 0) return;
        burst(at, c, out);
        models[to]!.splash(c);
      });
      if (start.distanceTo(camera.position) < 160) sound.tone(from === me ? 520 : 380, 180, 0.09, 'square', from === me ? 0.05 : 0.02);
    };
    const pass = (x: number, y: number, z: number, i: number) => {
      const own = i === view;
      const r = rings.reduce((a, b) => (Math.hypot(b.x - x, b.y - y, b.z - z) < Math.hypot(a.x - x, a.y - y, a.z - z) ? b : a));
      for (let t = 0; t < (own ? 26 : 8); t++) {
        const a = Math.random() * 6.283;
        const [s, u] = [Math.cos(a), Math.sin(a)];
        sparks.puff({ kind: 'spark', at: [r.x - Math.cos(r.a) * s * 11, r.y + u * 11, r.z + Math.sin(r.a) * s * 11], go: [Math.sin(r.a) * 16 + Math.cos(r.a) * s * 7, -u * 7, Math.cos(r.a) * 16 - Math.sin(r.a) * s * 7], spread: 3, life: 0.8, size: 0.16, color: race ? '#ffc14a' : '#6fe0ff', power: 7, drag: 1 });
      }
      if (own) { sound.tone(880, 1320, 0.16, 'triangle', 0.12); sound.tone(1320, 1760, 0.18, 'triangle', 0.08, 0.07); }
    };

    const stop = net.onView((raw) => {
      const v = raw as AvionesView;
      time.push(v);
      raceAt = v.t; clockAt = performance.now();
      if (v.mine && v.mine.done === null) {
        const { ack, plane } = v.mine;
        n = Math.max(n, ack);
        pending = pending.filter((p) => p.n > ack);
        const next = { ...plane };
        for (const p of pending) advance(next, p.input, route, play);
        if (mine) {
          const far = Math.hypot(mine.x - next.x, mine.y - next.y, mine.z - next.z);
          if (far < 20) { slip.x += mine.x - next.x; slip.y += mine.y - next.y; slip.z += mine.z - next.z; slip.a += turnTo(next.a, mine.a); slip.p += mine.p - next.p; } else slip.x = slip.y = slip.z = slip.a = slip.p = 0;
          if (last) { last.x += next.x - mine.x; last.y += next.y - mine.y; last.z += next.z - mine.z; last.a += next.a - mine.a; last.p += next.p - mine.p; }
        } else last = { ...next };
        mine = next;
      } else mine = null;

      const now = performance.now();
      for (const [id, from, to, out] of v.shots) {
        if (id <= seen) continue;
        seen = id;
        // Our own shot already left, when the button was pressed.
        if (from !== me || !mine) throwPaint(from, to, out === 1);
        else if (out && models[to]) burst(models[to].g.position, colors[from]!.main, true);
        if (to === me && me >= 0) {
          const id = ++splat;
          setSplats((all) => [...all.slice(-3), { id, color: css(colors[from]!.main), x: Math.random() < 0.5 ? 12 + Math.random() * 20 : 68 + Math.random() * 20, y: 22 + Math.random() * 45, turn: Math.random() * 360 }]);
          sound.tone(240, 90, 0.22, 'sine', 0.22);
          if (!CALM) shake = Math.max(shake, 0.6);
          said = { text: `Te pintó ${v.nicks[from]}`, until: now + SAID_MS };
        } else if (from === me && to >= 0) {
          said = { text: out ? `¡Punto! Mareaste a ${v.nicks[to]}` : `¡Le diste a ${v.nicks[to]}!`, until: now + SAID_MS };
          if (out) sound.good(); else sound.tone(990, 1240, 0.1, 'triangle', 0.1);
        }
      }

      const at = v.me >= 0 ? v.me : v.order[0]!;
      const [, , , , , , , marks, count] = v.p[at]!;
      const old = before?.p[at];
      if (old && v.me >= 0) {
        if (marks & 1 && !(old[7] & 1)) sound.tone(160, 720, 0.4, 'sawtooth', 0.05);
        if (marks & 2 && !(old[7] & 2)) sound.tone(800, 140, 0.9, 'square', 0.06);
      }
      // Ours is noticed at once by the page itself.
      if (before && race) v.p.forEach((p, i) => { if (p[8] > before!.p[i]![8] && (i !== me || !mine)) pass(p[0], p[1], p[2], i); });
      const down = Math.ceil(-v.t / 1000);
      const counted = before ? Math.ceil(-before.t / 1000) : down;
      if (down !== counted && down < 4) sound.tone(down > 0 ? 440 : 880, undefined, down > 0 ? 0.18 : 0.5);
      const done = v.mine?.done ?? null;
      const lap = Math.min(v.laps, Math.floor(count / rings.length) + 1);
      if (race && old && lap > 1 && Math.floor(old[8] / rings.length) + 1 < lap && done === null) sound.good();
      before = v;
      const left = race ? 0 : v.long - Math.max(0, v.t);
      const next: Hud = {
        place: race ? v.order.indexOf(at) + 1 : 1 + v.p.filter((p) => p[8] > count).length, of: v.p.length,
        count: race ? `Vuelta ${lap} de ${v.laps} · Aro ${done !== null || count >= v.laps * rings.length ? rings.length : (count % rings.length) + 1} de ${rings.length}` : count === 1 ? '1 punto' : `${count} puntos`,
        time: race ? clock(Math.max(0, done ?? v.t)) : clock(Math.ceil(left / 1000) * 1000), hurry: !race && left <= 15_000,
        big: down > 3 ? '¡Prepárate!' : down > 0 ? String(down) : v.t < 900 ? '¡A volar!' : done !== null ? '¡Meta!' : marks & 2 && v.me >= 0 ? '¡Mareado!' : '',
        note: v.me < 0 ? `Estás mirando a ${v.nicks[at]}` : done !== null && !v.over ? 'Esperando a los demás…' : now < said.until ? said.text : race && lap === v.laps && lap > 1 ? 'Última vuelta' : '',
      };
      const text = JSON.stringify(next);
      if (text !== shown) { shown = text; setHud(next); }
    });

    const keys = watchKeys();
    const motor = sound.motor();
    let [turn, climb] = [0, 0];
    const read = (): Input => {
      const p = pads.current;
      const kx = (keys.any('ArrowRight', 'KeyD') ? 1 : 0) - (keys.any('ArrowLeft', 'KeyA') ? 1 : 0);
      const ky = (keys.any('ArrowUp', 'KeyW') ? 1 : 0) - (keys.any('ArrowDown', 'KeyS') ? 1 : 0);
      // Keys are all or nothing, so they arrive gradually. The stick is softer near its center.
      const soft = (v: number) => (Math.abs(v) < 0.08 ? 0 : v * (0.55 + 0.45 * Math.abs(v)));
      const [wantX, wantY] = [kx || soft(p.x), ky || soft(-p.y)];
      turn += Math.max(-0.1, Math.min(0.1, wantX - turn)); climb += Math.max(-0.09, Math.min(0.09, wantY - climb));
      return [Math.round(turn * 100) / 100, Math.round(climb * 100) / 100, keys.any('Space') || p.push ? 1 : 0, keys.any('KeyE', 'ShiftLeft', 'ShiftRight', 'Enter') || p.use ? 1 : 0];
    };

    /** What each plane was doing in the last image, and where its nose was. */
    const was = models.map(() => ({ puffs: 0, spin: 0, p: 0 }));
    const tip = new THREE.Vector3();
    /** Trails, spray and dust of one plane. Only for the eyes: the server knows nothing of this. */
    const effects = (i: number, lean: number, speed: number, marks: number, dt: number) => {
      const { g, body } = models[i]!;
      const { x, y, z } = g.position;
      const away = g.position.distanceTo(camera.position);
      const strong = Math.min(0.75, 0.14 + Math.abs(lean) * 0.4 + (marks & 1 ? 0.35 : 0));
      for (const s of [-1, 1]) { tip.set(s * TIP, 0.2, 0.1).applyQuaternion(body.quaternion).applyQuaternion(g.quaternion).add(g.position); lines.draw(`${i}${s}`, tip.x, tip.y, tip.z, colors[i]!.trail, strong); }
      const old = was[i]!;
      const ground = groundAt(map, x, z);
      const high = y - Math.max(0, ground);
      // The same amount whatever the speed of the screen; far planes make less.
      old.puffs += dt * (away < 60 ? 46 : away < 160 ? 12 : 0);
      const times = Math.min(4, Math.floor(old.puffs));
      old.puffs -= Math.floor(old.puffs);
      if (!times) return;
      const [fx, fz] = [Math.sin(g.rotation.y), Math.cos(g.rotation.y)];
      if (high < 6.5) {
        const k = 1 - high / 6.5;
        if (ground < -0.4) for (const s of [-1, 1]) {
          const at: [number, number, number] = [x - fx * 2 + fz * s * 1.6, 0.5, z - fz * 2 - fx * s * 1.6];
          sparks.puff({ kind: 'smoke', at, go: [fx * speed * 0.22 + fz * s * 5, 3.5 + k * 5, fz * speed * 0.22 - fx * s * 5], spread: 2, life: 0.9, size: 0.7 + k, grow: 3, color: '#eaf6fb', alpha: 0.42 * k + 0.1, weight: 7, drag: 1 }, times);
          sparks.puff({ kind: 'spark', at, go: [fx * speed * 0.3 + fz * s * 7, 6 + k * 5, fz * speed * 0.3 - fx * s * 7], spread: 3, life: 0.7, size: 0.05, color: '#dff4ff', power: 1.8, weight: 15 }, times);
        } else sparks.puff({ kind: 'smoke', at: [x - fx * 3, y - high * 0.7 + 0.4, z - fz * 3], go: [fx * speed * 0.15, 2, fz * speed * 0.15], spread: 2.4, life: 1.2, size: 1.2, grow: 3.4, color: DUST[map], alpha: 0.4 * k, drag: 1.2 }, times);
      }
      if (marks & 2) sparks.puff({ kind: 'smoke', at: [x, y, z], spread: 1.5, life: 1.1, size: 0.9, grow: 3, color: '#f3f5f8', alpha: 0.5, drag: 1.5 }, times);
      else if (marks & 4 && away < 90) sparks.puff({ kind: 'paper', at: [x - fx * 2, y, z - fz * 2], go: [fx * speed * 0.6, 0, fz * speed * 0.6], spread: 1.6, life: 0.7, size: 0.16, color: '#ffffff', weight: 9 }, 1);
    };

    /** Puts a mark of the page over a place of the scene. Returns whether that place is in view. */
    const pin = (el: HTMLElement | null, to: THREE.Vector3, edge: boolean): boolean => {
      if (!el || !host.current) return false;
      const { clientWidth: w, clientHeight: h } = host.current;
      mid.copy(to).applyMatrix4(camera.matrixWorldInverse);
      const behind = mid.z > -0.1;
      const [ex, ey] = [mid.x, mid.y];
      mid.applyMatrix4(camera.projectionMatrix);
      let [px, py] = behind ? [ex * 1e3, ey * 1e3 || -1] : [mid.x, mid.y];
      const over = Math.max(Math.abs(px) / (1 - 96 / w), Math.abs(py) / (1 - 130 / h));
      const out = behind || over > 1;
      if (out && edge) {
        px /= over; py /= over;
        // The corners above are for the numbers and the map.
        if (py > 0) py = Math.min(py, 1 - (Math.abs(px) * w > w - 460 ? 500 : 130) / h);
      }
      el.style.transform = `translate(${((px * 0.5 + 0.5) * w).toFixed(1)}px, ${((0.5 - py * 0.5) * h).toFixed(1)}px)`;
      if (edge) (el.firstElementChild as SVGElement).style.transform = out ? `rotate(${(Math.atan2(px * w, py * h) * 57.2958 - 180).toFixed(0)}deg)` : 'none';
      return !out;
    };

    let left = 0;
    let waiting: Input[] = [];
    let placed = false;
    let [heading, tilt, bank, near] = [0, 0, 0, -1];
    const [eye, look, up, target] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
    stage.loop((dt, now) => {
      const s = time.sample();
      if (!s) return;
      const { a, b, k } = s;
      const t = raceAt + (now - clockAt);
      if (mine && t >= 0 && !b.over) {
        left += dt;
        while (left >= STEP) {
          left -= STEP;
          const input = read();
          last = { ...mine };
          const did = advance(mine, input, route, play);
          if (did & RINGED) pass(mine.x, mine.y, mine.z, me);
          if (did & SHOT) {
            let [best, wide] = [-1, 1];
            for (const [i, m] of models.entries()) { if (i === me || b.p[i]![7] & 26) continue; const off = aim(mine, m.g.position); if (off < wide) { wide = off; best = i; } }
            throwPaint(me, best);
          }
          pending.push({ n: ++n, input });
          waiting.push(input);
          if (waiting.length >= SEND_EVERY) { const act: FlyAct = { n, i: waiting }; net.act(act); waiting = []; }
        }
        // Without a connection there is no use in keeping them all.
        if (pending.length > 90) pending = pending.slice(-90);
      }
      const fade = Math.exp(-9 * dt);
      slip.x *= fade; slip.y *= fade; slip.z *= fade; slip.a *= fade; slip.p *= fade;
      if (me < 0) view = b.order[0]!;
      for (const [i, m] of models.entries()) {
        const [p, q] = [a.p[i]!, b.p[i]!];
        let [x, y, z, angle, nose, lean, speed] = [mix(p[0], q[0], k), mix(p[1], q[1], k), mix(p[2], q[2], k), mixAngle(p[3], q[3], k), mix(p[4], q[4], k), mix(p[5], q[5], Math.min(1, k)), mix(p[6], q[6], k)];
        let marks = q[7];
        const own = i === me && mine && last;
        if (own) {
          const f = left / STEP;
          [x, y, z] = [mix(last!.x, mine!.x, f) + slip.x, mix(last!.y, mine!.y, f) + slip.y, mix(last!.z, mine!.z, f) + slip.z];
          angle = mixAngle(last!.a, mine!.a, f) + slip.a; nose = mix(last!.p, mine!.p, f) + slip.p; lean = mix(last!.r, mine!.r, f); speed = mine!.v;
          marks = (marks & 8) + (mine!.pushing ? 1 : 0) + (mine!.spin > 0 ? 2 : 0) + (mine!.slow > 0 ? 4 : 0) + (mine!.shield > 0 ? 16 : 0);
        }
        // While it waits for the start, it floats.
        if (t < 0) y += Math.sin(now / 520 + i * 1.7) * 0.22;
        const old = was[i]!;
        m.g.position.set(x, y, z);
        m.g.rotation.set(-nose, angle, 0, 'YXZ');
        old.spin = marks & 2 ? old.spin + dt * 11 : old.spin * Math.exp(-7 * dt) % (Math.PI * 2);
        m.body.rotation.z = lean * 1.05 + old.spin;
        m.body.rotation.y = -lean * 0.08;
        m.pose(own ? turn : lean, own ? climb : Math.max(-1, Math.min(1, ((nose - old.p) / Math.max(dt, 0.001)) * 0.8 + nose * 0.3)), t < 0 ? 20 : speed, (marks & 1) === 1, dt);
        old.p = nose;
        m.bubble.visible = !race && (marks & 16) !== 0 && (i !== view || CALM);
        effects(i, lean, speed, marks, dt);
        const l = names[i];
        // Far away, the names stay as big as they are up close.
        if (l) { const far = camera.position.distanceTo(m.g.position); const size = Math.max(1, Math.min(7, far / 26)); l.scale.set(4.2 * size, 0.79 * size, 1); l.position.y = 1.9 + size * 0.8; l.material.opacity = Math.min(1, Math.max(0, (far - 9) / 8)); }
        crafts.current?.children[i]?.setAttribute('transform', `translate(${-x} ${-z}) rotate(${(-angle * 57.2958).toFixed(0)})`);
        if (i === view) motor.set(b.over ? 0 : Math.min(1.4, speed / 48 + (marks & 1 ? 0.25 : 0)));
      }
      balls.move(dt, (at, c) => sparks.puff({ kind: 'paper', at: at.toArray(), spread: 1, life: 0.35, size: 0.2, color: c, power: 1.4 }));

      const craft = models[view]!.g;
      const { x, y, z } = craft.position;
      const [facing, nose] = [craft.rotation.y, -craft.rotation.x];
      const speed = view === me && mine ? mine.v : b.p[view]![6];
      const lean = view === me && mine ? mine.r : b.p[view]![5];
      const ease = (rate: number) => 1 - Math.exp(-rate * dt);
      heading = placed ? mixAngle(heading, facing, ease(6)) : facing;
      tilt = placed ? mix(tilt, nose, ease(4.5)) : nose;
      bank = CALM ? 0 : mix(bank, lean * 0.3, ease(4));
      placed = true;
      const tall = camera.aspect < 1;
      const back = (tall ? 15.5 : 12.5) + (speed - 36) * 0.07;
      // It opens in front of the planes and goes around while the count runs.
      const open = CALM || t >= -300 ? 0 : THREE.MathUtils.smoothstep(-t - 300, 0, 3400);
      const angle = heading + open * 2.5;
      const flat = Math.cos(tilt * 0.75);
      eye.set(x - Math.sin(angle) * back * flat, y - Math.sin(tilt * 0.75) * back + (tall ? 4.6 : 3.9) - open * 2.2, z - Math.cos(angle) * back * flat);
      eye.y = Math.max(eye.y, floorAt(map, eye.x, eye.z) + 1.6);
      shake = Math.max(0, shake - dt * 2.2);
      eye.x += Math.sin(now * 0.061) * shake * shake * 0.6; eye.y += Math.sin(now * 0.083) * shake * shake * 0.5;
      const reach = 16 * (1 - open);
      look.set(x + Math.sin(heading) * reach * flat, y + Math.sin(tilt) * reach + (tall ? 1.4 : 1.9) * (1 - open * 0.7), z + Math.cos(heading) * reach * flat);
      camera.up.copy(up.set(-Math.cos(heading) * Math.sin(bank), Math.cos(bank), Math.sin(heading) * Math.sin(bank)));
      camera.position.copy(eye); camera.lookAt(look);
      const fov = (tall ? 76 : 62) + (CALM ? 0 : Math.max(0, speed - 34) * 0.62);
      camera.fov += (fov - camera.fov) * ease(5);
      camera.updateProjectionMatrix(); camera.updateMatrixWorld();
      stage.post.speed = CALM ? 0 : Math.max(0, Math.min(1, (speed - 42) / 16)) * 0.55;

      // Where to go: the ring that comes next, or the nearest rival.
      const count = view === me && mine ? mine.rings : race ? b.p[view]![8] : 0;
      const over = b.over || (b.p[view]![7] & 8) !== 0;
      let far = Infinity;
      near = -1;
      if (race) { const r = rings[count % rings.length]!; target.set(r.x, r.y, r.z); far = target.distanceTo(craft.position); target.y += far > 45 ? 15 : 0; } else {
        for (const [i, m] of models.entries()) { if (i === view) continue; const d = m.g.position.distanceTo(craft.position) + (b.p[i]![7] & 18 ? 150 : 0); if (d < far) { far = d; target.copy(m.g.position); target.y += 3; } }
        let close = Infinity;
        rings.forEach((r, i) => { const d = Math.hypot(r.x - x, r.y - y, r.z - z); if (i !== mine?.last && d < close) { close = d; near = i; } });
      }
      set.show(count, mine?.last ?? -1, near);
      const tag = goal.current;
      if (tag) { tag.hidden = over || far === Infinity || t < -300; if (!tag.hidden) { pin(tag, target, true); const text = `${Math.round(far / 5) * 5} m`; if (tag.lastElementChild!.textContent !== text) tag.lastElementChild!.textContent = text; } }
      const cross = sight.current;
      if (cross) {
        cross.hidden = me < 0 || over || t < 0;
        if (!cross.hidden && mine) {
          const [ca, sa] = [Math.cos(nose), Math.sin(nose)];
          target.set(x + Math.sin(facing) * ca * 90, y + sa * 90, z + Math.cos(facing) * ca * 90);
          pin(cross, target, false);
          cross.toggleAttribute('data-hot', models.some((m, i) => i !== me && !(b.p[i]![7] & 26) && aim(mine!, m.g.position) < 1));
        }
      }
      if (mine) { turbo.current?.style.setProperty('--k', mine.charge.toFixed(2)); energy.current?.style.setProperty('--k', mine.energy.toFixed(2)); energy.current?.toggleAttribute('data-low', mine.energy < 0.35); }
      if (dots.current) for (const [i, d] of [...dots.current.children].entries()) d.toggleAttribute('data-next', race && i === count % rings.length);
    }, () => setShow('ready'));
    return () => { stop(); keys.stop(); motor.stop(); stage.dispose(); };
  }, [first, again]);

  const route = routeOf(map);
  return (
    <div className="arena" ref={host}>
      <Veil show={show} />
      {splats.map((s) => <div key={s.id} className="splat" aria-hidden="true" style={{ left: `${s.x}%`, top: `${s.y}%` }} onAnimationEnd={() => setSplats((all) => all.filter((o) => o.id !== s.id))}>
        <svg viewBox="-50 -50 100 100" fill={s.color}><g transform={`rotate(${s.turn})`}><path d="M0-27C9-31 12-44 17-41S13-24 21-19 41-19 42-13 27-6 27 1 44 11 40 17 24 13 18 19 17 41 10 41 5 26-2 26-17 38-21 34-16 20-22 15-43 13-43 7-28 2-28-5-39-19-34-23-22-16-17-21-9-23 0-27Z" /><circle cx="38" cy="-33" r="4.500" /><circle cx="-38" cy="27" r="3.500" /><circle cx="29" cy="36" r="3" /><circle cx="-33" cy="-37" r="2.500" /></g></svg>
      </div>)}
      <div className="goal" ref={goal} data-rival={!race || undefined} aria-hidden="true" hidden><svg viewBox="0 0 34 34"><path d="M17 29 5 11l12 5 12-5Z" /></svg><b /></div>
      <div className="sight" ref={sight} aria-hidden="true" hidden><svg viewBox="0 0 46 46"><path d="M15 6H8a2 2 0 0 0-2 2v7M31 6h7a2 2 0 0 1 2 2v7M15 40H8a2 2 0 0 1-2-2v-7M31 40h7a2 2 0 0 0 2-2v-7" /><circle cx="23" cy="23" r="1.500" /></svg></div>
      {hud && (
        <>
          <div className="race flight" role="status">
            <b>{hud.place}°<small> de {hud.of}</small></b><span>{hud.count}</span><span data-hurry={hud.hurry || undefined}>{hud.time}</span>
            {me >= 0 && <div className="gauge" ref={turbo} aria-hidden="true">Turbo<i /></div>}
            {me >= 0 && !race && <div className="gauge energy" ref={energy} aria-hidden="true">Energía<i /></div>}
            {hud.note && <em>{hud.note}</em>}
          </div>
          {hud.big && <strong className="shoutout" key={hud.big}>{hud.big}</strong>}
        </>
      )}
      <div className="map sky" aria-hidden="true">
        <canvas ref={land} />
        <svg viewBox={`${-SEEN} ${-SEEN} ${SEEN * 2} ${SEEN * 2}`}>
          {race && <polygon points={route.rings.map((r) => `${-r.x},${-r.z}`).join(' ')} />}
          <g className="rings" ref={dots}>{route.rings.map((r, i) => <circle key={i} cx={-r.x} cy={-r.z} r={race ? 15 : 11} />)}</g>
          <g className="crafts" ref={crafts}>{first.nicks.map((nick, i) => <path key={nick} d={i === me ? 'M0-46 32 36 0 20-32 36Z' : 'M0-33 23 26 0 14-23 26Z'} fill={css(colors[i]!.main)} data-me={i === me || undefined} />)}</g>
        </svg>
      </div>
      {TOUCH && me >= 0 && (
        <>
          <Stick on={(x, y) => { pads.current.x = x; pads.current.y = y; }} />
          <div className="pads right">
            <Hold label="Pintura" on={(d) => { pads.current.use = d; }}>Pintura</Hold>
            <Hold label="Turbo" className="main" on={(d) => { pads.current.push = d; }}>Turbo</Hold>
          </div>
        </>
      )}
    </div>
  );
}
