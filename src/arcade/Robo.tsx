import { useEffect, useRef, useState } from 'react';
import { Color, Plane, Raycaster, Vector2, Vector3 } from 'three';
import { ARENA, ARENAS, BOLT, clear, FOE_BOLT, GIFTS, keepIn, lead, LIFE, PULSE, SEND_EVERY, STEP, STOMP, walk, type Robot, type RobotInput, type RobotsAct, type RobotsView } from '../../shared/arcade/robots.ts';
import { arenaWorld, domes, LOOKS, settingOf } from './arenaWorld.ts';
import { putGlow, paintOf } from './looks.ts';
import { net } from './net.ts';
import './robo.css';
import { COLORS, machines, robotModel, wideOf } from './roboScene.ts';
import { CALM, createStage, label, mix, mixAngle, NoGraphics, Timeline, watchKeys, type Stage } from './scene.ts';
import { sound } from './sound.ts';
import { Hold, Stick, TOUCH } from './touch.tsx';
import { Veil, type Show } from './Veil.tsx';

const clock = (ms: number) => { const s = Math.ceil(ms / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
const css = (c: number) => `#${c.toString(16).padStart(6, '0')}`;
interface Hud {
  title: string; lines: string[]; hurry: boolean; big: string; note: string; life: number; charge: number; boss: number | null; playing: boolean;
  team: { nick: string; color: string; life: number; me: boolean; down: boolean; points: number }[]; waves: boolean;
}

export default function Robo() {
  const host = useRef<HTMLDivElement>(null);
  const radar = useRef<HTMLCanvasElement>(null);
  const hurt = useRef<HTMLDivElement>(null);
  const pads = useRef({ x: 0, y: 0, fire: false, dash: false, pulse: false });
  const [hud, setHud] = useState<Hud | null>(null);
  const [show, setShow] = useState<Show>('loading');
  /** Grows when everything has to be drawn again from zero. */
  const [again, setAgain] = useState(0);
  const [first] = useState(() => net.get().view as RobotsView);

  useEffect(() => {
    const { me, arena } = first;
    const waves = first.mode === 'oleadas';
    const light = domes();
    const el = host.current!;
    let stage: Stage;
    try { stage = createStage(el, settingOf(arena, light)); } catch (e) { if (e instanceof NoGraphics) { setShow('none'); return; } throw e; }
    stage.lost(() => { setShow('loading'); setAgain((v) => v + 1); });
    const { scene, camera, sparks } = stage;
    const { dust } = LOOKS[arena]!;
    scene.add(arenaWorld(stage, arena));
    const all = machines(stage, light);
    scene.add(all.g);
    const paints = first.nicks.map((_, i) => paintOf(i));
    const colorOf = (i: number) => paints[i]?.main ?? COLORS[i % COLORS.length]!;
    const shines = first.nicks.map((_, i) => { const c = new Color(paints[i]?.trail ?? colorOf(i)); c.offsetHSL(0, 0.1, 0.08); return c; });
    const [hot, foeHot] = [shines.map((c) => c.clone().multiplyScalar(4.5).addScalar(0.7)), new Color(5, 0.7, 2.6)];
    const models = first.nicks.map((nick, i) => {
      const m = robotModel(i, paints[i]!);
      putGlow(m.g, i, 5, 1.3);
      if (i !== me) { const l = label(nick); l.position.y = 3.1; l.scale.multiplyScalar(0.8); m.g.add(l); }
      scene.add(m.g, m.shade);
      return m;
    });

    const time = new Timeline<RobotsView>(STEP * SEND_EVERY * 1000);
    /** Our robot as we already see it, some steps ahead of the server. */
    let mine: Robot | null = null;
    let last: Robot | null = null;
    let pending: { n: number; input: RobotInput }[] = [];
    let [n, clockAt, matchAt] = [0, 0, first.t];
    /** What the server corrected, which is hidden little by little. */
    const slip = new Vector3();
    let before: RobotsView | null = null;
    let shown = '';
    let shout: { text: string; until: number } | null = null;
    let [shake, sting] = [0, 0];

    const pen = radar.current?.getContext('2d') ?? null;
    /** Who is where, for what is out of view. */
    const chart = (v: RobotsView) => {
      if (!pen) return;
      const { width: w } = pen.canvas;
      const at = (m: number) => ((m / ARENA + 1) / 2) * (w - 16) + 8;
      const dot = (x: number, z: number, r: number, color: string) => { pen.fillStyle = color; pen.beginPath(); pen.arc(at(x), at(z), r, 0, 7); pen.fill(); };
      pen.clearRect(0, 0, w, w);
      for (const [x, z, r] of ARENAS[arena]!.posts) dot(x, z, (r / ARENA) * (w / 2), '#ffffff2e');
      for (const [x, z, kind] of v.gifts) dot(x, z, kind > 1 ? 8 : 6, css(GIFTS[kind].color));
      for (const [, kind, x, z] of v.foes) dot(x, z, kind === 2 ? 15 : 6, kind === 2 ? '#ff5a3c' : '#ffa07a');
      v.k.forEach(([x, z, , , marks], i) => { if (marks & 1) return; if (i === v.me) dot(x, z, 11, '#fff'); dot(x, z, 8, css(colorOf(i))); });
    };
    const stop = net.onView((raw) => {
      const v = raw as RobotsView;
      time.push(v);
      matchAt = v.t; clockAt = performance.now();
      if (v.mine) {
        const { ack, robot } = v.mine;
        n = Math.max(n, ack);
        pending = pending.filter((p) => p.n > ack);
        const next = { ...robot };
        for (const p of pending) walk(next, p.input, arena);
        if (mine && last) {
          const [dx, dz] = [mine.x - next.x, mine.z - next.z];
          if (Math.hypot(dx, dz) < 6) slip.set(slip.x + dx, 0, slip.z + dz); else slip.set(0, 0, 0);
          last.x -= dx; last.z -= dz;
        } else last = { ...next };
        mine = next;
      }
      chart(v);

      const now = performance.now();
      const count = Math.ceil(-v.t / 1000);
      const counted = before ? Math.ceil(-before.t / 1000) : count;
      if (count !== counted && count < 4 && count >= 0) sound.tone(count > 0 ? 440 : 880, undefined, count > 0 ? 0.18 : 0.5);
      if (before) {
        if (v.wave > before.wave) { shout = { text: v.wave === v.waves ? '¡El coloso!' : `Oleada ${v.wave}`, until: now + 1700 }; sound.tune(v.wave === v.waves ? [196, 185, 147] : [392, 523], 0.16, 'sawtooth'); }
        else if (v.pause > 0 && before.pause === 0 && v.wave > 0) { shout = { text: '¡Bien!', until: now + 1500 }; sound.good(); }
        if (v.won !== null && before.won === null) { if (v.won) sound.win(); else sound.tune([330, 262, 196, 131], 0.2, 'sawtooth'); }
        const [p, q] = [before.k[me], v.k[me]];
        if (p && q) {
          if (q[3] < p[3]) { sting = 1; if (!CALM) shake = Math.max(shake, 0.5); sound.tone(170, 90, 0.13, 'sawtooth', 0.07); }
          if (q[3] > p[3] && !(p[4] & 1)) sound.tune([659, 880], 0.07);
          if (q[4] & 1 && !(p[4] & 1)) { sound.bad(); if (!CALM) shake = 1; }
        }
      }
      // The gift that has just gone, next to this robot, is ours.
      const spot = v.k[me];
      if (before && spot) for (const [x, z, kind] of before.gifts) if (kind > 1 && Math.hypot(x - spot[0], z - spot[1]) < 2.6 && !v.gifts.some((g) => g[0] === x && g[1] === z)) { shout = { text: GIFTS[kind].name, until: now + 1300 }; sound.tune([660, 880, 1100, 1320], 0.06); }
      before = v;
      if (shout && now > shout.until) shout = null;
      const own = v.k[me];
      const down = own ? (own[4] & 1) !== 0 : false;
      const place = own ? 1 + v.k.filter((o) => o[5] > own[5]).length : 0;
      const wait = v.mine ? Math.ceil(v.mine.robot.down) : 0;
      const helped = waves && v.k.some((o, i) => i !== me && !(o[4] & 1));
      const boss = v.foes.find((f) => f[1] === 2);
      const next: Hud = {
        waves,
        title: waves ? `Oleada ${Math.max(1, v.wave)}` : clock(v.leftMs),
        lines: waves ? [`de ${v.waves}`, v.wave === 0 ? 'Ya vienen' : v.pause ? `Sigue en ${v.pause} s` : `Quedan ${v.left}`, `Repuestos: ${v.spares}`] : own ? [`${place}° de ${v.k.length}`, own[5] === 1 ? '1 derribo' : `${own[5]} derribos`] : [],
        hurry: !waves && v.leftMs <= 10_000,
        big: count > 3 ? '¡Prepárate!' : count > 0 ? String(count) : v.t < 900 ? '¡A luchar!' : v.ended ? (waves ? (v.won ? '¡Arena defendida!' : 'Cayó la arena') : '¡Se acabó!') : shout?.text ?? '',
        note: me < 0 ? 'Estás mirando esta partida' : v.ended ? (waves ? (v.won ? 'Ganaron juntos' : 'Esta vez ganaron las máquinas') : '') : down ? (wait > 60 ? 'Sin repuestos: vuelves en la próxima oleada' : `Te levantas en ${wait} s${helped ? '. Si alguien se acerca, más rápido' : ''}`) : '',
        life: own ? own[3] : 0, charge: v.mine ? Math.floor(v.mine.robot.charge * 20) * 5 : 0, boss: boss ? Math.ceil(boss[5] * 100) : null, playing: me >= 0,
        team: v.k.map((o, i) => ({ nick: v.nicks[i]!, color: css(colorOf(i)), life: o[3], me: i === me, down: (o[4] & 1) !== 0, points: o[5] })).sort((a, b) => (waves ? 0 : b.points - a.points)),
      };
      const text = JSON.stringify(next);
      if (text !== shown) { shown = text; setHud(next); }
    });

    const keys = watchKeys();
    const mouse = { x: 0, y: -0.4, down: false };
    const seen = (e: PointerEvent) => { if (e.pointerType === 'touch') return; const r = el.getBoundingClientRect(); mouse.x = ((e.clientX - r.left) / r.width) * 2 - 1; mouse.y = 1 - ((e.clientY - r.top) / r.height) * 2; };
    const press = (e: PointerEvent) => { if (e.pointerType === 'touch' || e.button !== 0) return; seen(e); mouse.down = true; };
    const free = () => { mouse.down = false; };
    el.addEventListener('pointermove', seen); el.addEventListener('pointerdown', press); addEventListener('pointerup', free); addEventListener('blur', free);
    const [ray, spot, flat, ndc] = [new Raycaster(), new Vector3(), new Plane(new Vector3(0, 1, 0), -1.2), new Vector2()];
    let aim = first.mine?.robot.a ?? 0;
    /** The nearest one in sight, with where it is going. */
    const nearest = (r: Robot): number | null => {
      if (!before) return null;
      const s = time.last!;
      const targets = waves ? s.foes.filter((f) => !(f[6] & 8)).map((f) => ({ id: f[0], x: f[2], z: f[3] })) : s.k.flatMap((o, i) => (i === me || o[4] & 17 ? [] : [{ id: i, x: o[0], z: o[1] }]));
      let [best, far] = [null as number | null, 20];
      for (const t of targets) { const d = Math.hypot(t.x - r.x, t.z - r.z); const v = pace.get(t.id); if (d < far && clear(r.x, r.z, t.x, t.z, arena)) { far = d; best = lead(r.x, r.z, t.x, t.z, v?.vx ?? 0, v?.vz ?? 0, BOLT.v); } }
      return best;
    };
    const read = (): RobotInput => {
      const p = pads.current;
      let mx = (keys.any('ArrowRight', 'KeyD') ? 1 : 0) - (keys.any('ArrowLeft', 'KeyA') ? 1 : 0) || p.x;
      let mz = (keys.any('ArrowDown', 'KeyS') ? 1 : 0) - (keys.any('ArrowUp', 'KeyW') ? 1 : 0) || p.y;
      const size = Math.hypot(mx, mz);
      if (size < 0.15) mx = mz = 0; else if (size > 1) { mx /= size; mz /= size; }
      if (TOUCH) { const to = nearest(mine!); if (to !== null) aim = to; else if (size > 0.2) aim = Math.atan2(mx, mz); } else {
        ray.setFromCamera(ndc.set(mouse.x, mouse.y), camera);
        if (ray.ray.intersectPlane(flat, spot)) aim = Math.atan2(spot.x - mine!.x, spot.z - mine!.z);
      }
      const buttons = (keys.any('Space') || mouse.down || p.fire ? 1 : 0) + (keys.any('ShiftLeft', 'ShiftRight') || p.dash ? 2 : 0) + (keys.any('KeyE') || p.pulse ? 4 : 0);
      return [Math.round(mx * 100) / 100, Math.round(mz * 100) / 100, Math.round(aim * 1000) / 1000, buttons];
    };

    /** Our own shots fly at once: waiting for those of the server would feel late. */
    let bolts: { x: number; z: number; a: number; life: number }[] = [];
    let firedAt = -1e4;
    const act = (did: number, r: Robot) => {
      if (before?.ended) return;
      if (did & 1) {
        firedAt = performance.now();
        bolts.push({ x: r.x + Math.sin(r.a) * 1.2, z: r.z + Math.cos(r.a) * 1.2, a: r.a, life: BOLT.life });
        sparks.puff({ kind: 'spark', at: models[me]!.muzzle(r.a, r.x, r.z), go: [Math.sin(r.a) * 7, 0.6, Math.cos(r.a) * 7], spread: 2, life: 0.14, size: 0.09, color: shines[me]!, power: 9 }, 3);
        sound.tone(760, 240, 0.08, 'square', 0.035);
      }
      if (did & 2) sound.tone(260, 620, 0.16, 'sine', 0.12);
      if (did & 4) { wave(r.x, r.z, me); sound.tone(110, 720, 0.34, 'sawtooth', 0.08); sound.tone(60, 42, 0.5, 'sine', 0.24); }
    };
    const wave = (x: number, z: number, who: number) => {
      const color = who < 0 ? new Color(1, 0.3, 0.1) : shines[who]!;
      all.dome(x, z, color, who < 0 ? STOMP : PULSE);
      sparks.puff({ kind: 'spark', at: [x, 0.5, z], go: [0, 2.5, 0], spread: 12, life: 0.55, size: 0.08, color, power: 8, weight: 8, drag: 1.5 }, 34);
      sparks.puff({ kind: 'smoke', at: [x, 0.4, z], go: [0, 0.8, 0], spread: 7, life: 0.9, size: 0.7, grow: 3, color: dust, alpha: 0.4, drag: 2.5 }, who < 0 ? 26 : 12);
      if (!CALM && Math.hypot(x - eye.x, z - eye.z) < 16) shake = Math.max(shake, who < 0 ? 1 : 0.55);
    };
    /** Something breaks. */
    const boom = (x: number, y: number, z: number, big: number, colors: readonly (string | number)[]) => {
      all.burst(x, y, z, Math.round(5 + big * 7), 3 + big * 2.2, colors, 0.18 + big * 0.1);
      sparks.puff({ kind: 'spark', at: [x, y + 0.3, z], go: [0, 3, 0], spread: 6 + big * 2, life: 0.55, size: 0.09, color: '#ffc168', power: 11, weight: 11 }, Math.round(12 * big));
      sparks.puff({ kind: 'spark', at: [x, y + 0.3, z], life: 0.12, size: 1.3 * big, color: '#ffe2b0', power: 7 }, 1);
      sparks.puff({ kind: 'smoke', at: [x, y + 0.3, z], go: [0, 1.7, 0], spread: 1.4, life: 1.1, size: 0.6 * big, grow: 3, color: '#4a4e55', alpha: 0.55, drag: 1.4 }, Math.round(4 * big));
      if (Math.hypot(x - eye.x, z - eye.z) < 24) { sound.tone(190, 46, 0.26, 'square', 0.05 + big * 0.02); if (!CALM) shake = Math.max(shake, Math.min(1, big * 0.28)); }
    };
    const spit = (x: number, z: number, a: number, color: Color) => sparks.puff({ kind: 'spark', at: [x, BOLT.high, z], go: [-Math.sin(a) * 4, 2, -Math.cos(a) * 4], spread: 3, life: 0.25, size: 0.07, color, power: 8, weight: 8 }, 5);

    /** How each foe (or robot, in free for all) moves, worked out from where it has been. */
    const pace = new Map<number, { x: number; z: number; vx: number; vz: number; born: number }>();
    const was = models.map(() => ({ x: 0, z: 0, vx: 0, vz: 0, down: false, puffs: 0, fallen: 0 }));
    const eye = new Vector3();
    /** Stronger shots are bigger. */
    const big = (who: number): [number, number, number] => ((before?.k[who]?.[4] ?? 0) & 32 ? [2.3, 2.3, 1.5] : [1, 1, 1]);
    let old: RobotsView | null = null;
    let bossSeen = { x: 0, z: 0, stomp: 0, smoke: 0 };
    let heardPulse = 0;
    let left = 0;
    let waiting: RobotInput[] = [];
    let placed = false;
    const look = new Vector3();
    /** What changed from one moment to the next, for the light and the noise. */
    const notice = (v: RobotsView) => {
      if (old) {
        const alive = new Set(v.foes.map((f) => f[0]));
        for (const [id, kind, x, z] of old.foes) if (!alive.has(id) && v.won !== false) { boom(x, kind === 2 ? 2.2 : 0.8, z, kind === 2 ? 4 : kind ? 1.3 : 1, kind === 2 ? ['#a3262b', '#3c434c', '#a3262b', '#d9cdb4'] : kind ? ['#7440b8', '#59636e'] : ['#e8791f', '#59636e']); pace.delete(id); }
        const flying = new Set(v.shots.map((s) => s[0]));
        for (const [id, x, z, a, from] of old.shots) if (!flying.has(id) && from !== me) { const f = (from < 0 ? FOE_BOLT : BOLT.v) * 0.03; spit(x + Math.sin(a) * f, z + Math.cos(a) * f, a, from < 0 ? foeHot : shines[from]!); }
        for (const [x, z, kind] of old.gifts) if (!v.gifts.some((g) => g[0] === x && g[1] === z)) sparks.puff({ kind: 'spark', at: [x, 1, z], go: [0, 3, 0], spread: 3, life: 0.6, size: 0.08, color: css(GIFTS[kind].color), power: 7, weight: 4 }, 22);
      }
      for (const [id, x, z, who] of v.pulses) if (id > heardPulse) { heardPulse = id; if (who !== me) { wave(x, z, who); sound.tone(who < 0 ? 90 : 110, who < 0 ? 38 : 420, 0.36, 'sawtooth', 0.09); } }
      old = v;
    };

    stage.loop((dt, now) => {
      const s = time.sample();
      if (!s) return;
      const { a, b, k } = s;
      if (b !== old) notice(b);
      if (mine && !before!.over && matchAt + (now - clockAt) >= 0) {
        left += dt;
        while (left >= STEP) {
          left -= STEP;
          const input = read();
          last = { ...mine };
          act(walk(mine, input, arena), mine);
          pending.push({ n: ++n, input });
          waiting.push(input);
          if (waiting.length >= SEND_EVERY) { const sent: RobotsAct = { n, i: waiting }; net.act(sent); waiting = []; }
        }
        // Without a connection there is no use in keeping them all.
        if (pending.length > 90) pending = pending.slice(-90);
      }
      slip.multiplyScalar(Math.exp(-10 * dt));

      const top = Math.max(...b.k.map((o) => o[5]));
      for (const [i, m] of models.entries()) {
        const [p, q] = [a.k[i]!, b.k[i]!];
        const o = was[i]!;
        // Coming back in another place is not a walk there.
        const jump = Math.hypot(q[0] - p[0], q[1] - p[1]) > 5;
        let [x, z, turn, marks] = [jump ? q[0] : mix(p[0], q[0], k), jump ? q[1] : mix(p[1], q[1], k), mixAngle(p[2], q[2], k), q[4]];
        let [vx, vz] = jump ? [0, 0] : [(q[0] - p[0]) / (STEP * SEND_EVERY), (q[1] - p[1]) / (STEP * SEND_EVERY)];
        if (i === me && mine && last) {
          const f = left / STEP;
          [x, z, turn, vx, vz] = [mix(last.x, mine.x, f) + slip.x, mix(last.z, mine.z, f) + slip.z, mine.a, mine.vx, mine.vz];
          marks = (marks & 24) + (mine.down > 0 ? 1 : 0) + (mine.dash > 0 ? 2 : 0) + (now - firedAt < 60 ? 4 : 0);
        }
        const ease = 1 - Math.exp(-14 * dt);
        o.vx += (vx - o.vx) * ease; o.vz += (vz - o.vz) * ease; o.x = x; o.z = z;
        const down = (marks & 1) !== 0;
        if (!waves) pace.set(i, { x, z, vx: o.vx, vz: o.vz, born: 0 });
        if (down && !o.down) boom(x, 1, z, 1.7, [colorOf(i), '#59636e', colorOf(i), '#dfe5ea']);
        if (!down && o.down) sparks.puff({ kind: 'spark', at: [x, 0.3, z], go: [0, 6, 0], spread: 1.6, life: 0.7, size: 0.08, color: '#8fe9ff', power: 8, drag: 1 }, 26);
        o.down = down;
        m.pose({ x, z, a: turn, vx: o.vx, vz: o.vz, down, dash: (marks & 2) !== 0, fire: (marks & 4) !== 0 && (i === me || Math.sin(now / 27) > 0), hit: (marks & 8) !== 0, shield: (marks & 16) !== 0, joy: b.ended && !down && (waves ? b.won === true : q[5] === top), now, dt });
        o.puffs += dt * 30;
        const many = Math.floor(o.puffs); o.puffs -= many;
        if (many && marks & 2) sparks.puff({ kind: 'spark', at: [x - vx * 0.03, 0.8, z - vz * 0.03], go: [-vx * 0.12, 0.6, -vz * 0.12], spread: 0.8, life: 0.4, size: 0.12, color: shines[i]!, power: 7 }, many * 3);
        else if (many && down && Math.random() < 0.35) sparks.puff({ kind: 'smoke', at: [x, 1.1, z], go: [0.3, 1.5, 0], spread: 0.3, life: 1.3, size: 0.35, grow: 3, color: '#3b3f45', alpha: 0.5 }, 1);
        else if (many && Math.hypot(o.vx, o.vz) > 5 && Math.random() < 0.4) sparks.puff({ kind: 'smoke', at: [x, 0.25, z], go: [-o.vx * 0.1, 0.5, -o.vz * 0.1], spread: 0.3, life: 0.6, size: 0.26, grow: 2.6, color: dust, alpha: 0.28 }, 1);
      }

      const from = new Map(a.foes.map((f) => [f[0], f]));
      let boss = false;
      for (const f of b.foes) {
        const p = from.get(f[0]) ?? f;
        const [x, z, turn] = [mix(p[2], f[2], k), mix(p[3], f[3], k), mixAngle(p[4], f[4], k)];
        const o = pace.get(f[0]) ?? { x, z, vx: 0, vz: 0, born: now };
        const ease = 1 - Math.exp(-10 * dt);
        if (dt > 0) { o.vx += ((x - o.x) / dt - o.vx) * ease; o.vz += ((z - o.z) / dt - o.vz) * ease; }
        o.x = x; o.z = z; pace.set(f[0], o);
        const [grow, speed] = [Math.min(1, 0.15 + (now - o.born) / 700), Math.hypot(o.vx, o.vz)];
        if (f[6] & 8 && Math.random() < dt * 30) sparks.puff({ kind: 'spark', at: [x, 0.2, z], go: [0, 4, 0], spread: f[1] === 2 ? 3 : 1, life: 0.5, size: 0.07, color: '#ff8a5c', power: 7 }, f[1] === 2 ? 5 : 2);
        if (f[1] !== 2) { all.foe(f[1], f[0], x, z, turn, speed, f[5], f[6], now, grow); continue; }
        boss = true;
        const stomp = (f[6] & 2) !== 0;
        bossSeen.stomp = stomp ? bossSeen.stomp + dt : 0; bossSeen = { ...bossSeen, x, z, smoke: bossSeen.smoke + dt };
        all.boss.pose({ x, z, a: turn, speed, stomp, hit: (f[6] & 4) !== 0, angry: f[5] < 0.45, born: (f[6] & 8) !== 0, now, dt });
        if (f[5] < 0.45 && bossSeen.smoke > 0.07) { bossSeen.smoke = 0; sparks.puff({ kind: 'smoke', at: [x - Math.sin(turn) * 1.3, 5.2, z - Math.cos(turn) * 1.3], go: [0, 2.4, 0], spread: 0.6, life: 1.4, size: 0.7, grow: 3, color: '#2c2f34', alpha: 0.6 }, 1); }
      }
      all.boss.g.visible = all.boss.shade.visible = boss;
      all.warn(bossSeen.x, bossSeen.z, boss ? bossSeen.stomp / 0.95 : 0);

      const shots = new Map(a.shots.map((v) => [v[0], v]));
      for (const [id, x, z, turn, who] of b.shots) {
        if (who === me) continue;
        const p = shots.get(id);
        const back = (who < 0 ? FOE_BOLT : BOLT.v) * STEP * SEND_EVERY * (1 - k);
        const [px, pz] = p ? [mix(p[1], x, k), mix(p[2], z, k)] : [x - Math.sin(turn) * back, z - Math.cos(turn) * back];
        if (who < 0) all.orb.add(px, BOLT.high, pz, 0, turn, 0, 1 + Math.sin(now / 50 + id) * 0.12, undefined, undefined, foeHot); else all.bolt.add(px, BOLT.high, pz, 0, turn, 0, ...big(who), hot[who]!);
      }
      const targets = waves ? b.foes.filter((f) => !(f[6] & 8)).map((f) => ({ x: pace.get(f[0])!.x, z: pace.get(f[0])!.z, r: wideOf(f[1]) })) : was.flatMap((o, i) => (i === me || o.down ? [] : [{ x: o.x, z: o.z, r: 1.2 }]));
      bolts = bolts.filter((s2) => {
        s2.life -= dt; s2.x += Math.sin(s2.a) * BOLT.v * dt; s2.z += Math.cos(s2.a) * BOLT.v * dt;
        const hit = targets.some((t) => Math.hypot(t.x - s2.x, t.z - s2.z) < t.r);
        if (hit || keepIn({ x: s2.x, z: s2.z }, BOLT.r, arena)) { spit(s2.x, s2.z, s2.a, shines[me]!); if (hit) sound.tone(1150, 820, 0.05, 'triangle', 0.05); return false; }
        all.bolt.add(s2.x, BOLT.high, s2.z, 0, s2.a, 0, ...big(me), hot[me]!);
        return s2.life > 0;
      });
      all.gifts(b.gifts, now);
      all.done(dt);

      // From above and behind, always from the same side. It leans toward where the robot aims.
      const upright = camera.aspect < 1;
      const lost = me < 0 || (was[me]!.down && waves);
      const stay = me < 0 ? b.k.findIndex((o) => !(o[4] & 1)) : me;
      const who = was[Math.max(0, stay)]!;
      const reach = lost || TOUCH ? 0 : 2.6;
      look.set(who.x + Math.sin(aim) * reach, 0, who.z + Math.cos(aim) * reach);
      const free2 = ARENA - (upright ? 6 : 10);
      look.x = Math.max(-free2, Math.min(free2, look.x)); look.z = Math.max(-free2 - 1, Math.min(free2 + 3, look.z));
      if (placed) eye.lerp(look, 1 - Math.exp(-5 * dt)); else eye.copy(look);
      placed = true;
      shake = Math.max(0, shake - dt * 2.6); sting = Math.max(0, sting - dt * 2.4);
      if (hurt.current) hurt.current.style.opacity = String(Math.round(sting * 100) / 100);
      const [jx, jz] = [Math.sin(now * 0.061) * shake * shake * 0.4, Math.sin(now * 0.083) * shake * shake * 0.4];
      const [high, back] = upright ? [26, 16.5] : [boss ? 18.5 : 16.5, boss ? 15 : 13.5];
      // Before starting, the camera comes down from the horizon.
      const intro = CALM ? 0 : Math.max(0, Math.min(1, -(matchAt + (now - clockAt)) / 3500)) ** 2;
      camera.position.set(eye.x + jx + intro * 9, high - intro * 9, eye.z + back + jz + intro * 12);
      camera.lookAt(eye.x + jx, 0.6 + intro * 1.5, eye.z - 0.8 + jz);
      camera.fov = upright ? 56 : 50; camera.updateProjectionMatrix();
    }, () => setShow('ready'));
    return () => { stop(); keys.stop(); el.removeEventListener('pointermove', seen); el.removeEventListener('pointerdown', press); removeEventListener('pointerup', free); removeEventListener('blur', free); stage.dispose(); };
  }, [first, again]);

  return (
    <div className="arena robots" ref={host}>
      <div className="hurt" ref={hurt} />
      <Veil show={show} />
      <canvas className="radar" ref={radar} width={248} height={248} aria-hidden="true" />
      {hud && (
        <>
          <div className="race" role="status"><b data-hurry={hud.hurry || undefined}>{hud.title}</b>{hud.lines.map((l) => <span key={l}>{l}</span>)}</div>
          <ol className="team" aria-label={hud.waves ? 'Equipo' : 'Lugares'}>
            {hud.team.map((t) => <li key={t.nick} data-me={t.me || undefined} data-down={t.down || undefined}><i style={{ background: t.color }} /><span>{t.nick}</span><b>{t.points}</b><div className="meter" data-low={t.life <= 30 || undefined}><i style={{ width: `${t.life}%` }} /></div></li>)}
          </ol>
          {hud.boss !== null && <div className="boss"><span>Coloso</span><div className="meter" role="meter" aria-label="Vida del coloso" aria-valuenow={hud.boss} aria-valuemin={0} aria-valuemax={100}><i style={{ width: `${hud.boss}%` }} /></div></div>}
          {hud.big && <strong className="shoutout" key={hud.big}>{hud.big}</strong>}
          {hud.note && <p className="note" role="status">{hud.note}</p>}
          {hud.playing && (
            <div className="vital">
              <div><span>Vida</span><div className="meter" data-low={hud.life <= 30 || undefined}><i style={{ width: `${(hud.life / LIFE) * 100}%` }} /></div><b>{hud.life}</b></div>
              <div><span>Pulso</span><div className="meter pulse" data-full={hud.charge >= 100 || undefined}><i style={{ width: `${hud.charge}%` }} /></div><b>{hud.charge >= 100 ? (TOUCH ? '¡Ya!' : 'E') : ''}</b></div>
            </div>
          )}
        </>
      )}
      {TOUCH && first.me >= 0 && (
        <>
          <Stick on={(x, y) => { pads.current.x = x; pads.current.y = y; }} />
          <div className="pads right">
            <Hold label="Pulso" className={hud && hud.charge < 100 ? 'empty' : ''} on={(d) => { pads.current.pulse = d; }}>Pulso</Hold>
            <Hold label="Esquivar" on={(d) => { pads.current.dash = d; }}>Esquivar</Hold>
            <Hold label="Disparar" className="main" on={(d) => { pads.current.fire = d; }}>Disparar</Hold>
          </div>
        </>
      )}
    </div>
  );
}
