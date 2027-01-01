import { useEffect, useRef, useState } from 'react';
import { Vector3 } from 'three';
import { FALL_S, FLIP_S, ground, HOLD_S, PARKS, SEND_EVERY, skate, STEP, type Did, type SkateAct, type SkateInput, type Skater, type SkateView } from '../../shared/arcade/skate.ts';
import type { Power } from '../../shared/arcade/powers.ts';
import { putGlow, paintOf } from './looks.ts';
import { net } from './net.ts';
import './patineta.css';
import { LOOKS, parkWorld, settingOf } from './parkWorld.ts';
import { powerNews, powerView } from './powerView.ts';
import { PowerPads } from './PowerPads.tsx';
import { CALM, createStage, label, mix, mixAngle, NoGraphics, Timeline, turnTo, watchKeys, type Stage } from './scene.ts';
import { COLORS, skaterModel } from './skateScene.ts';
import { sound } from './sound.ts';
import { Hold, Stick, TOUCH } from './touch.tsx';
import { Veil, type Show } from './Veil.tsx';

const TRICK: Record<Exclude<Did, '' | 'giro'>, string> = { tabla: 'Giro de tabla', tubo: 'Tubo', aire: 'Vuelo', estrella: 'Estrella' };
const nameOf = (s: Skater) => (s.did === 'giro' ? `${s.halves * 180}°` : s.did ? TRICK[s.did] : '');
const points = (n: number) => Math.round(n).toLocaleString('es-MX');
const clock = (ms: number) => { const s = Math.ceil(ms / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
interface Hud {
  cry: string; power: Power | '' | null;
  score: string; place: number; of: number; time: string; hurry: boolean; big: string; note: string;
  rows: { nick: string; score: string; color: string; me: boolean }[];
  combo: { kind: 'on' | 'kept' | 'fell'; text: string; times: number; line: string; /** Tenths left to go on. */ left: number } | null;
}

export default function Patineta() {
  const host = useRef<HTMLDivElement>(null);
  const pads = useRef({ x: 0, y: 0, jump: false, flip: false, power: false, attack: false });
  const [hud, setHud] = useState<Hud | null>(null);
  const [show, setShow] = useState<Show>('loading');
  /** Grows when everything has to be drawn again from zero. */
  const [again, setAgain] = useState(0);
  const [first] = useState(() => net.get().view as SkateView);

  useEffect(() => {
    const park = PARKS[first.park]!;
    const look = LOOKS[first.park]!;
    const cold = first.park === 'hielo';
    let stage: Stage;
    try { stage = createStage(host.current!, settingOf(first.park)); } catch (e) { if (e instanceof NoGraphics) { setShow('none'); return; } throw e; }
    stage.lost(() => { setShow('loading'); setAgain((v) => v + 1); });
    const { scene, camera, sparks } = stage;
    const world = parkWorld(stage, first.park);
    scene.add(world.g);
    const { me } = first;
    const paints = first.nicks.map((_, i) => paintOf(i));
    const colorOf = (i: number) => `#${(paints[i]?.main ?? COLORS[i % COLORS.length]!).toString(16).padStart(6, '0')}`;
    const models = first.nicks.map((nick, i) => {
      const m = skaterModel(i, paints[i]!);
      putGlow(m.g, i, 4, 1);
      if (i !== me) { const l = label(nick); l.position.y = 2.6; l.scale.multiplyScalar(0.72); m.g.add(l); }
      scene.add(m.g, m.shade);
      return m;
    });

    const extras = first.powers ? powerView(stage, first.nicks.length, 0.85) : null;
    let cry = { text: '', until: 0 };
    const time = new Timeline<SkateView>(STEP * SEND_EVERY * 1000);
    /** Our skater as we already see it, some steps ahead of the server. */
    let mine: Skater | null = null;
    let last: Skater | null = null;
    let pending: { n: number; input: SkateInput }[] = [];
    let n = 0;
    let clockAt = 0;
    let matchAt = first.t;
    /** What the server corrected, which is hidden little by little. */
    const slip = new Vector3();
    let shown = '';
    let before: SkateView | null = null;
    /** Names of the tricks of this combo, and how the last one ended. */
    let line: string[] = [];
    let ended: { kind: 'kept' | 'fell'; text: string; until: number } | null = null;
    /** What a step changed, for the sounds and the words. */
    const notice = (old: Skater, s: Skater) => {
      if (s.fall > 0 && old.fall <= 0) { line = []; ended = { kind: 'fell', text: '¡Te caíste!', until: performance.now() + 1300 }; sound.bad(); return; }
      if (old.times && !s.times) {
        const won = s.score - old.score;
        ended = { kind: 'kept', text: `+${points(won)}`, until: performance.now() + 1400 }; line = [];
        if (won >= 1500) sound.good(); else sound.tone(660, 880, 0.14);
      }
      if (s.row > old.row) {
        line = [...line, nameOf(s)].slice(-4); ended = null;
        sound.tone(420 + s.times * 55, 560 + s.times * 70, 0.12);
      } else if (s.air && !old.air) sound.tone(240, 430, 0.1, 'triangle', 0.1);
      else if (!s.air && old.air) sound.tone(130, 80, 0.09, 'square', 0.05);
    };
    const stop = net.onView((raw) => {
      const v = raw as SkateView;
      time.push(v);
      matchAt = v.t; clockAt = performance.now();
      if (v.mine) {
        const { ack, skater } = v.mine;
        n = Math.max(n, ack);
        pending = pending.filter((p) => p.n > ack);
        const next = { ...skater };
        for (const p of pending) skate(next, p.input, park);
        if (mine && last) {
          const [dx, dy, dz] = [mine.x - next.x, mine.y - next.y, mine.z - next.z];
          if (Math.hypot(dx, dy, dz) < 8) slip.set(slip.x + dx, slip.y + dy, slip.z + dz); else slip.set(0, 0, 0);
          last.x -= dx; last.y -= dy; last.z -= dz;
          if (!next.times && mine.times && !next.fall) line = [];
        } else last = { ...next };
        mine = next;
      }

      const at = v.me >= 0 ? v.me : v.score.indexOf(Math.max(...v.score));
      const count = Math.ceil(-v.t / 1000);
      const counted = before ? Math.ceil(-before.t / 1000) : count;
      if (count !== counted && count < 4 && count >= 0) sound.tone(count > 0 ? 440 : 880, undefined, count > 0 ? 0.18 : 0.5);
      const [secs, had] = [Math.ceil(v.leftMs / 1000), before ? Math.ceil(before.leftMs / 1000) : 99];
      if (secs !== had && secs <= 5 && secs > 0) sound.tone(520, undefined, 0.1);
      // A star is given by the server.
      if (before && mine) for (const [i, [x, z]] of park.stars.entries()) if (before.stars & (1 << i) && !(v.stars & (1 << i)) && Math.hypot(x - mine.x, z - mine.z) < 4) { line = [...line, TRICK.estrella].slice(-4); ended = null; sound.tune([880, 1175], 0.07); }
      const now = performance.now();
      if (before) {
        const news = powerNews(before.powers, v.powers, v.me);
        if (news) cry = { text: news, until: now + 1300 };
        if (v.shove && v.shove[0] !== before.shove?.[0]) {
          const [, who, whom] = v.shove;
          const [x, y, z, a] = v.k[who]!;
          sparks.puff({ kind: 'spark', at: [x + Math.sin(a), y + 1, z + Math.cos(a)], go: [Math.sin(a) * 4, 1, Math.cos(a) * 4], spread: 3, life: 0.45, size: 0.09, color: '#ffe14d', power: 7 }, 20);
          sound.tone(whom >= 0 ? 300 : 520, whom >= 0 ? 90 : 700, 0.2, 'triangle', who === v.me || whom === v.me ? 0.2 : 0.05);
          if (who === v.me && whom >= 0) cry = { text: '¡Empujón! +100', until: now + 1200 }; else if (whom === v.me && whom >= 0) cry = { text: '¡Te empujaron!', until: now + 1200 };
        }
      }
      before = v;
      if (ended && now > ended.until) ended = null;
      const [chain, times] = mine && v.me >= 0 ? [mine.chain, mine.times] : v.chain[at]!;
      const next: Hud = {
        cry: now < cry.until ? cry.text : '', power: v.powers ? v.powers.mine : null,
        score: points(v.score[at]!), place: 1 + v.score.filter((s) => s > v.score[at]!).length, of: v.k.length, time: clock(v.leftMs), hurry: v.leftMs <= 10_000,
        big: count > 3 ? '¡Prepárate!' : count > 0 ? String(count) : v.t < 900 ? '¡A patinar!' : v.over ? '¡Tiempo!' : '',
        note: v.me < 0 ? 'Estás mirando esta partida' : v.leftMs <= 10_000 && !v.over ? '¡Últimos segundos!' : '',
        rows: v.score.map((s, i) => ({ nick: v.nicks[i]!, score: points(s), color: colorOf(i), me: i === v.me, s })).sort((a, b) => b.s - a.s).map(({ s: _, ...row }) => row),
        combo: v.over ? null : times ? { kind: 'on', text: points(Math.round(chain / 10) * 10), times, line: line.join(' + '), left: Math.round(((mine && v.me >= 0 ? mine.hold : HOLD_S) / HOLD_S) * 10) } : ended ? { ...ended, times: 0, line: '', left: 0 } : null,
      };
      const text = JSON.stringify(next);
      if (text !== shown) { shown = text; setHud(next); }
    });

    const keys = watchKeys();
    const held = { power: false, attack: false };
    /** These two are decided by the server, so they go apart from the steps. */
    const talk = () => {
      const p = pads.current;
      const [power, attack] = [keys.any('KeyF') || p.power, keys.any('KeyQ') || p.attack];
      if (me >= 0 && power && !held.power) net.act({ power: true } satisfies SkateAct);
      if (me >= 0 && attack && !held.attack) net.act({ attack: true } satisfies SkateAct);
      held.power = power; held.attack = attack;
    };
    let steer = 0;
    const read = (): SkateInput => {
      const p = pads.current;
      const side = (keys.any('ArrowRight', 'KeyD') ? 1 : 0) - (keys.any('ArrowLeft', 'KeyA') ? 1 : 0) || (Math.abs(p.x) > 0.18 ? (p.x - Math.sign(p.x) * 0.18) / 0.82 : 0);
      // Keys are all or nothing; the board turns gradually.
      steer += Math.max(-0.14, Math.min(0.14, side - steer));
      const brake = keys.any('ArrowDown', 'KeyS') || p.y > 0.75;
      // With the finger it pushes by itself.
      const push = TOUCH || keys.any('ArrowUp', 'KeyW');
      return [Math.round(steer * 100) / 100, brake ? -1 : push ? 1 : 0, keys.any('Space') || p.jump ? 1 : 0, keys.any('KeyE', 'ShiftLeft', 'ShiftRight', 'Enter') || p.flip ? 1 : 0];
    };

    const was = models.map(() => ({ marks: 0, puffs: 0, times: 0, score: 0, vy: 0, y: 0 }));
    let starsWere = first.stars;
    let shake = 0;
    /** Sparks, dust and light of one skater. Only for the eyes: the server knows nothing of this. */
    const effects = (i: number, x: number, y: number, z: number, way: number, speed: number, marks: number, turning: number, times: number, dt: number) => {
      const old = was[i]!;
      const [fx, fz] = [Math.sin(way), Math.cos(way)];
      const trail = `#${(paints[i]?.trail ?? COLORS[i % COLORS.length]!).toString(16).padStart(6, '0')}`;
      const close = Math.hypot(x - camera.position.x, z - camera.position.z) < 32;
      // At the bottom of a bowl there is no dust: the particles do not go under the floor of the park.
      const dusty = y > -0.15;
      if (old.marks & 1 && !(marks & 1)) {
        if (marks & 4) sparks.puff({ kind: 'spark', at: [x, y, z], go: [fx * 3, 2, fz * 3], spread: 3, life: 0.45, size: 0.06, color: '#ffd27a', power: 9, weight: 10 }, 14);
        else if (dusty) sparks.puff({ kind: 'smoke', at: [x, y + 0.25, z], go: [fx * speed * 0.2, 0.7, fz * speed * 0.2], spread: 1.5, life: 0.7, size: 0.35, grow: 3, color: look.dust, alpha: 0.5, drag: 2 }, close ? 12 : 4);
        if (i === view && old.vy < -5 && !CALM) shake = Math.min(1, -old.vy / 12);
      }
      if (marks & 2 && !(old.marks & 2)) {
        sparks.puff({ kind: 'smoke', at: [x, Math.max(0.3, y + 0.3), z], go: [fx * 2, 1, fz * 2], spread: 2, life: 0.9, size: 0.5, grow: 3, color: look.dust, alpha: 0.6, drag: 1.6 }, 14);
        sparks.puff({ kind: 'spark', at: [x, y + 1.3, z], go: [0, 2.5, 0], spread: 2.6, life: 0.8, size: 0.09, color: '#ffe26a', power: 7, weight: 5 }, 10);
        if (i === view && !CALM) shake = 1;
      }
      old.puffs += dt * (close ? 60 : 14);
      const many = Math.floor(old.puffs);
      old.puffs -= many;
      if (many && marks & 4) {
        sparks.puff({ kind: 'spark', at: [x - fx * 0.3, y + 0.03, z - fz * 0.3], go: [-fx * speed * 0.35, 1.7, -fz * speed * 0.35], spread: 1.7, life: 0.5, size: 0.045, color: '#ffb347', power: 12, weight: 11 }, many * 2);
        if (close && Math.random() < 0.3) sparks.puff({ kind: 'smoke', at: [x, y + 0.1, z], go: [0, 0.6, 0], spread: 0.3, life: 0.6, size: 0.18, grow: 3, color: '#c9ccd0', alpha: 0.25 });
      } else if (many && !(marks & 3) && speed > 5 && Math.abs(turning) > 0.55 && dusty) sparks.puff({ kind: 'smoke', at: [x - fx * 0.4, y + 0.14, z - fz * 0.4], go: [fz * Math.sign(turning) * 1.4, 0.9, -fx * Math.sign(turning) * 1.4], spread: 0.7, life: 0.6, size: cold ? 0.3 : 0.2, grow: 3, color: look.dust, alpha: cold ? 0.55 : 0.25, drag: 1.5 }, 1);
      // A good combo leaves light behind.
      if (many && times >= 3 && !(marks & 2)) sparks.puff({ kind: 'spark', at: [x - fx * 0.5, y + 0.25, z - fz * 0.5], go: [0, 0.3, 0], spread: 0.35, life: 0.55, size: 0.05 + times * 0.006, color: trail, power: 5 + times * 0.5, drag: 1 }, 1);
      old.marks = marks;
    };
    let left = 0;
    let waiting: SkateInput[] = [];
    let view = me >= 0 ? me : 0;
    let placed = false;
    let [heading, eased, scrape, flying] = [0, 0, 0, 0];
    const want = new Vector3();
    stage.loop((dt, now) => {
      talk();
      const s = time.sample();
      if (!s) return;
      const { a, b, k } = s;
      if (mine && !before!.over && matchAt + (now - clockAt) >= 0) {
        left += dt;
        while (left >= STEP) {
          left -= STEP;
          const input = read();
          last = { ...mine };
          skate(mine, input, park);
          notice(last, mine);
          pending.push({ n: ++n, input });
          waiting.push(input);
          if (waiting.length >= SEND_EVERY) { const act: SkateAct = { n, i: waiting }; net.act(act); waiting = []; }
        }
        // Without a connection there is no use in keeping them all.
        if (pending.length > 90) pending = pending.slice(-90);
      }
      slip.multiplyScalar(Math.exp(-9 * dt));
      const top = Math.max(...b.score);
      for (const [i, m] of models.entries()) {
        const [p, q] = [a.k[i]!, b.k[i]!];
        const old = was[i]!;
        let [x, y, z, way, yaw, speed, marks, turn] = [mix(p[0], q[0], k), mix(p[1], q[1], k), mix(p[2], q[2], k), mixAngle(p[3], q[3], k), mixAngle(p[3] + p[4], q[3] + q[4], k), mix(p[7], q[7], k), q[6], q[4]];
        // The turn of the board goes from 0 to 1 and starts over.
        let part = q[5] >= p[5] ? mix(p[5], q[5], Math.min(1, k)) : p[5] > 0 && q[5] === 0 && !(q[6] & 2) ? mix(p[5], 1, Math.min(1, k)) % 1 : q[5];
        let turning = Math.max(-1, Math.min(1, -turnTo(p[3], q[3]) * 7));
        let times = q[6] & 2 ? 0 : b.chain[i]![1];
        if (i === me && mine && last) {
          const f = left / STEP;
          [x, y, z] = [mix(last.x, mine.x, f) + slip.x, mix(last.y, mine.y, f) + slip.y, mix(last.z, mine.z, f) + slip.z];
          way = mixAngle(last.a, mine.a, f); yaw = mixAngle(last.a + last.turned + last.back * Math.PI, mine.a + mine.turned + mine.back * Math.PI, f);
          speed = mine.v; turn = mine.turned + mine.back * Math.PI; turning = steer; times = mine.times;
          marks = (mine.air ? 1 : 0) + (mine.fall > 0 ? 2 : 0) + (mine.rail ? 4 : 0) + (pending.at(-1)?.input[1] === 1 && !mine.air && !mine.rail && !before!.over ? 8 : 0);
          part = mine.fall > 0 ? 1 - mine.fall / FALL_S : mine.trick > 0 ? 1 - mine.trick / FLIP_S : 0;
        }
        const vy = Math.max(-12, Math.min(12, (y - old.y) / Math.max(dt, 0.004)));
        old.y = y; if (marks & 1) old.vy += (vy - old.vy) * Math.min(1, dt * 20);
        m.settle(park, x, y, z, yaw, (marks & 5) !== 0, dt);
        const joy = b.over ? b.score[i] === top : false;
        m.pose({ steer: turning, speed, vy: old.vy, air: (marks & 1) !== 0, rail: (marks & 4) !== 0, pushing: (marks & 8) !== 0, fall: marks & 2 ? Math.max(0.01, part) : 0, flip: marks & 2 ? 0 : part, way: Math.cos(turn) >= 0 ? 1 : -1, happy: joy, now, dt });
        effects(i, x, y, z, way, speed, marks, turning, times, dt);
        if (b.score[i]! - old.score >= 1500) sparks.puff({ kind: 'paper', at: [x, y + 1.6, z], go: [0, 5, 0], spread: 3.2, life: 1.8, size: 0.16, color: colorOf(i), weight: 7, drag: 0.6 }, 22);
        old.score = b.score[i]!;
        if (!(marks & 1)) old.vy = 0;
        if (i === view) {
          if (marks & 4 && (scrape += dt) > 0.05) { scrape = 0; sound.tone(300 + Math.random() * 160, 180, 0.06, 'sawtooth', 0.022); }
          // Coming back from the edge, the camera turns calmly.
          flying = marks & 1 ? Math.min(1, flying + dt * 4) : Math.max(0, flying - dt * 1.6);
          heading = placed ? mixAngle(heading, way, 1 - Math.exp(-(5.5 - flying * 3) * dt)) : way;
          eased = placed ? eased + (y - eased) * (1 - Math.exp(-6 * dt)) : y;
          want.set(x, y, z);
        }
      }
      for (const [i, c] of world.stars.entries()) {
        const on = (b.stars & (1 << i)) !== 0;
        if (starsWere & (1 << i) && !on) {
          const { x, y, z } = c.g.position;
          sparks.puff({ kind: 'spark', at: [x, y + 1.1, z], go: [0, 2.5, 0], spread: 4.5, life: 0.7, size: 0.08, color: look.star, power: 8, weight: 6 }, 26);
        }
        c.g.visible = on;
      }
      starsWere = b.stars;
      extras?.frame(b.powers, (i) => models[i]?.g.position, now, dt, (x, z) => ground(park, x, z));
      world.move(now);

      if (me < 0) view = b.score.indexOf(top);
      placed = true;
      const speed = view === me && mine ? mine.v : b.k[view]![7];
      const upright = camera.aspect < 1;
      const back = (upright ? 7.6 : 6) + speed * 0.06;
      shake = Math.max(0, shake - dt * 2.8);
      const [jx, jy] = [Math.sin(now * 0.061) * shake * shake * 0.18, Math.sin(now * 0.083) * shake * shake * 0.2];
      const [cx, cz] = [want.x - Math.sin(heading) * back, want.z - Math.cos(heading) * back];
      // Never under the concrete, which goes up at the edges.
      camera.position.set(cx + jx, Math.max(eased + (upright ? 3.9 : 2.9), ground(park, cx, cz) + 1.5) + jy, cz);
      camera.lookAt(want.x + Math.sin(heading) * 3, mix(eased, want.y, 0.5) + 1.1, want.z + Math.cos(heading) * 3);
      const fov = (upright ? 72 : 60) + speed * 0.7;
      camera.fov += (fov - camera.fov) * Math.min(1, dt * 5);
      camera.updateProjectionMatrix();
      stage.post.speed = CALM ? 0 : Math.max(0, Math.min(0.7, (speed - 10) / 5));
    }, () => setShow('ready'));
    return () => { stop(); keys.stop(); stage.dispose(); };
  }, [first, again]);

  const combo = hud?.combo;
  const buttons = <PowerPads power={hud?.power ?? null} attack="Empujar" onPower={(d) => { pads.current.power = d; }} onAttack={(d) => { pads.current.attack = d; }} />;
  return (
    <div className="arena park" ref={host}>
      <Veil show={show} />
      {hud && (
        <>
          <div className="race" role="status"><b>{hud.score}</b><span>{hud.place}° de {hud.of}</span><span data-hurry={hud.hurry || undefined}>{hud.time}</span>{hud.note && <em>{hud.note}</em>}</div>
          <ol className="places" aria-label="Lugares">{hud.rows.map((r) => <li key={r.nick} data-me={r.me || undefined}><i style={{ background: r.color }} /><span>{r.nick}</span><b>{r.score}</b></li>)}</ol>
          {hud.big && <strong className="shoutout" key={hud.big}>{hud.big}</strong>}
          {hud.cry && !hud.big && <strong className="shoutout cry" key={hud.cry}>{hud.cry}</strong>}
          {!TOUCH && first.me >= 0 && buttons}
          {combo && (
            <div className="combo" data-kind={combo.kind}>
              <small>{combo.line}</small>
              <b key={combo.kind === 'on' ? 'on' : combo.text}>{combo.text}{combo.times > 0 && <em> × {combo.times}</em>}</b>
              {combo.kind === 'on' && <i style={{ width: `${combo.left * 4}%` }} />}
            </div>
          )}
        </>
      )}
      {TOUCH && first.me >= 0 && (
        <>
          <Stick on={(x, y) => { pads.current.x = x; pads.current.y = y; }} />
          <div className="pads right four">{buttons}<Hold label="Truco" on={(d) => { pads.current.flip = d; }}>Truco</Hold><Hold label="Saltar" className="main" on={(d) => { pads.current.jump = d; }}>Saltar</Hold></div>
        </>
      )}
    </div>
  );
}
