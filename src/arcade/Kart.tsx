import { useEffect, useMemo, useRef, useState } from 'react';
import type { Group } from 'three';
import { drive, SEND_EVERY, STEP, trackOf, type Input, type Item, type Kart as KartState, type KartAct, type KartView } from '../../shared/arcade/kart.ts';
import { boxModel, COLORS, kartModel, kartParts, skids, topModel, trapModel, type KartModel } from './kartScene.ts';
import { LOOKS, settingOf, world } from './kartWorld.ts';
import { net } from './net.ts';
import { CALM, createStage, label, mix, mixAngle, NoGraphics, Timeline, turnTo, watchKeys, type Stage } from './scene.ts';
import { sound } from './sound.ts';
import { Hold, TOUCH } from './touch.tsx';
import { Veil, type Show } from './Veil.tsx';

const ITEM: Record<Item, [string, string]> = { turbo: ['🔥', 'Turbo'], aguacate: ['🥑', 'Aguacate'], trompo: ['🌀', 'Trompo'] };
interface Hud { place: number; of: number; lap: number; laps: number; time: string; item: Item | ''; big: string; note: string }
const clock = (ms: number) => `${Math.floor(ms / 60_000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}`;

export default function Kart() {
  const host = useRef<HTMLDivElement>(null);
  const dots = useRef<SVGGElement>(null);
  const pads = useRef({ left: false, right: false, brake: false, use: false });
  const [hud, setHud] = useState<Hud | null>(null);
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
    const look = LOOKS[first.track]!;
    let stage: Stage;
    try { stage = createStage(host.current!, settingOf(first.track)); } catch (e) { if (e instanceof NoGraphics) { setShow('none'); return; } throw e; }
    stage.lost(() => { setShow('loading'); setAgain((v) => v + 1); });
    const { scene, camera, sparks } = stage;
    scene.add(world(stage, track));
    const marksOnRoad = skids(stage.quality.tier === 'low' ? 160 : 500, stage.time);
    scene.add(marksOnRoad.mesh);
    const parts = kartParts();
    // The parts that no kart may be using at the end.
    stage.owned.push(parts.fire, parts.flame, parts.visor, parts.metal, parts.dark);
    const { me } = first;
    const models: KartModel[] = first.nicks.map((nick, i) => {
      const m = kartModel(COLORS[i % COLORS.length]!, parts);
      if (i !== me) { const l = label(nick); l.position.y = 3; m.g.add(l); }
      scene.add(m.g);
      return m;
    });
    const oneBox = boxModel(stage.time);
    const boxes = track.boxes.map((b) => { const m = oneBox.clone(); m.position.set(b.x, 0, b.z); scene.add(m); return m; });
    /** Things that appear and disappear, by their number. */
    const things = (make: () => Group) => {
      const all = new Map<number, Group>();
      return (now: [number, number, number][], each: (g: Group, x: number, z: number) => void) => {
        for (const [id, g] of all) if (!now.some((n) => n[0] === id)) { scene.remove(g); all.delete(id); }
        for (const [id, x, z] of now) { let g = all.get(id); if (!g) { g = make(); g.position.set(x, 0, z); scene.add(g); all.set(id, g); } each(g, x, z); }
      };
    };
    const traps = things(trapModel);
    const tops = things(topModel);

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
        for (const p of pending) drive(next, p.input, track);
        if (mine) {
          const far = Math.hypot(mine.x - next.x, mine.z - next.z);
          if (far < 12) { slip.x += mine.x - next.x; slip.z += mine.z - next.z; slip.a += turnTo(next.a, mine.a); } else { slip.x = slip.z = slip.a = 0; }
          if (last) { last.x += next.x - mine.x; last.z += next.z - mine.z; last.a += next.a - mine.a; }
        } else last = { ...next };
        mine = next;
      } else mine = null;

      const at = v.me >= 0 ? v.me : v.order[0]!;
      const [, , , , marks, run] = v.k[at]!;
      const old = before?.k[at];
      if (old && v.me >= 0) {
        if (marks & 1 && !(old[4] & 1)) sound.tone(200, 900, 0.35, 'sawtooth', 0.06);
        if (marks & 2 && !(old[4] & 2)) sound.tone(700, 150, 0.6, 'square', 0.06);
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
        place: v.order.indexOf(at) + 1, of: v.k.length, lap, laps: v.laps, time: clock(Math.max(0, done ?? v.t)), item: v.mine?.kart.item ?? '',
        big: count > 3 ? '¡Prepárate!' : count > 0 ? String(count) : v.t < 900 ? '¡Arranca!' : done !== null ? '¡Meta!' : wrong ? '¡Da la vuelta!' : '',
        note: v.me < 0 ? 'Estás mirando esta partida' : done !== null && !v.over ? 'Esperando a los demás…' : lap === v.laps && lap > 1 ? 'Última vuelta' : '',
      };
      const text = JSON.stringify(next);
      if (text !== shown) { shown = text; setHud(next); }
    });

    const keys = watchKeys();
    const motor = sound.motor();
    let steer = 0;
    const read = (): Input => {
      const p = pads.current;
      const side = (keys.any('ArrowRight', 'KeyD') || p.right ? 1 : 0) - (keys.any('ArrowLeft', 'KeyA') || p.left ? 1 : 0);
      // Keys are all or nothing; the wheel turns gradually.
      steer += Math.max(-0.12, Math.min(0.12, side - steer));
      const brake = keys.any('Space', 'ArrowDown', 'KeyS') || p.brake;
      const gas = TOUCH ? !keys.any('ArrowDown', 'KeyS') : keys.any('ArrowUp', 'KeyW');
      return [Math.round(steer * 100) / 100, gas ? 1 : 0, brake ? 1 : 0, keys.any('KeyE', 'ShiftLeft', 'ShiftRight', 'Enter') || p.use ? 1 : 0];
    };

    /** What each kart was doing in the last frame, to notice changes. */
    const was = models.map(() => ({ marks: 0, puffs: 0 }));
    let boxesWere = first.boxes;
    let shake = 0;
    /** Smoke, dust, sparks and marks of one kart. Only for the eyes: the server knows nothing of this. */
    const effects = (i: number, x: number, z: number, angle: number, speed: number, marks: number, lat: number, charge: number, dt: number) => {
      const old = was[i]!;
      const [fx, fz] = [Math.sin(angle), Math.cos(angle)];
      const offRoad = Math.abs(lat) > track.half;
      const slide = (marks & 6) !== 0 && speed > 6;
      if (marks & 2 && !(old.marks & 2)) {
        sparks.puff({ kind: 'spark', at: [x, 0.8, z], go: [0, 6, 0], spread: 9, life: 0.7, size: 0.14, color: '#ffb347', power: 9, weight: 16, drag: 0.5 }, 26);
        sparks.puff({ kind: 'smoke', at: [x, 0.7, z], go: [0, 2.4, 0], spread: 3.4, life: 1.1, size: 1, grow: 3, color: '#6b6660', alpha: 0.6, drag: 1.5 }, 12);
        if (i === view && !CALM) shake = 1;
      }
      if (marks & 1 && !(old.marks & 1)) sparks.puff({ kind: 'spark', at: [x - fx * 1.8, 0.7, z - fz * 1.8], go: [-fx * 7, 1.5, -fz * 7], spread: 3, life: 0.5, size: 0.1, color: '#ff9a2e', power: 10, weight: 6 }, 16);
      old.marks = marks;
      // The same amount whatever the speed of the screen; far karts make less.
      old.puffs += dt * (Math.hypot(x - camera.position.x, z - camera.position.z) < 45 ? 34 : 7);
      const times = Math.floor(old.puffs);
      old.puffs -= times;
      for (const s of [-1, 1]) {
        const [wx, wz] = [x - fx * 0.95 - fz * s * 0.9, z - fz * 0.95 + fx * s * 0.9];
        const tire = `${i}${s}`;
        if (slide && !offRoad) marksOnRoad.draw(tire, wx, wz, marks & 2 ? 0.7 : 0.5); else marksOnRoad.lift(tire);
        if (!times) continue;
        if (offRoad && speed > 4) sparks.puff({ kind: 'smoke', at: [wx, 0.25, wz], go: [-fx * speed * 0.12, 1.5, -fz * speed * 0.12], spread: 0.9, life: 1, size: 0.55, grow: 3.4, color: look.dust, alpha: 0.5, drag: 1.2 }, times);
        else if (slide) sparks.puff({ kind: 'smoke', at: [wx, 0.25, wz], go: [fx * speed * 0.18, 0.9, fz * speed * 0.18], spread: 0.6, life: 1.1, size: 0.5, grow: 4, color: '#d5d8dc', alpha: 0.34, drag: 1.2 }, times);
        // The color says how much turbo the drift has earned.
        if (charge > 0.7) sparks.puff({ kind: 'spark', at: [wx, 0.12, wz], go: [-fx * 3 + fz * s * 1.6, 2.6, -fz * 3 - fx * s * 1.6], spread: 1.5, life: 0.4, size: 0.075, color: charge > 1.5 ? '#ff7a18' : '#3aa6ff', power: 11, weight: 12 }, times);
      }
    };

    let left = 0;
    let waiting: Input[] = [];
    let view = me >= 0 ? me : 0;
        let placed = false;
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
          pending.push({ n: ++n, input });
          waiting.push(input);
          if (waiting.length >= SEND_EVERY) { const act: KartAct = { n, i: waiting }; net.act(act); waiting = []; }
        }
        // Without a connection there is no use in keeping them all.
        if (pending.length > 90) pending = pending.slice(-90);
      }
      const fade = Math.exp(-9 * dt);
      slip.x *= fade; slip.z *= fade; slip.a *= fade;
      for (const [i, m] of models.entries()) {
        const [p, q] = [a.k[i]!, b.k[i]!];
        let [x, z, angle, speed, marks] = [mix(p[0], q[0], k), mix(p[1], q[1], k), mixAngle(p[2], q[2], k), mix(p[3], q[3], k), q[4]];
        let lean = turnTo(p[2], q[2]) * 1.2;
        if (i === me && mine && last) {
          const f = left / STEP;
          [x, z, angle] = [mix(last.x, mine.x, f) + slip.x, mix(last.z, mine.z, f) + slip.z, mixAngle(last.a, mine.a, f) + slip.a];
          speed = Math.hypot(mine.vx, mine.vz);
          marks = (mine.boost > 0 ? 1 : 0) + (mine.spin > 0 ? 2 : 0) + (mine.drift ? 4 : 0);
          lean = -steer * 0.1 - (mine.drift ? Math.sign(mine.drift) * 0.3 : 0);
        }
        m.g.position.set(x, 0, z); m.g.rotation.y = angle;
        turned[i] = marks & 2 ? turned[i]! + dt * 13 : turned[i]! * Math.exp(-10 * dt) % (Math.PI * 2);
        m.body.rotation.y += (lean + turned[i]! - m.body.rotation.y) * Math.min(1, dt * 14);
        m.body.position.y = Math.sin(now / 45 + i) * 0.008;
        // It leans out of the turn.
        const turn = i === me && mine ? steer : Math.max(-1, Math.min(1, -turnTo(p[2], q[2]) * 9));
        m.body.rotation.z += (turn * Math.min(1, speed / 25) * 0.07 - m.body.rotation.z) * Math.min(1, dt * 8);
        m.pose(turn, speed, dt);
        for (const f of m.flames) { f.visible = (marks & 1) === 1; f.scale.set(1, 1, 1 + Math.random() * 0.5); }
        const near = ((Math.round(q[5]) % track.n) + track.n) % track.n;
        const lat = i === me && mine ? mine.lat : (x - track.x[near]!) * -Math.cos(track.a[near]!) + (z - track.z[near]!) * Math.sin(track.a[near]!);
        effects(i, x, z, angle, speed, marks, lat, i === me && mine ? Math.abs(mine.drift) : 0, dt);
        dots.current?.children[i]?.setAttribute('transform', `translate(${-x} ${-z})`);
        if (i === view) motor.set(b.over ? 0 : Math.min(1.3, speed / 32));
      }
      parts.fire.uniforms.uTime!.value = stage.time.value;
      for (const [i, { x, z }] of track.boxes.entries()) if (boxesWere & (1 << i) && !(b.boxes & (1 << i))) {
        sparks.puff({ kind: 'spark', at: [x, 1.3, z], go: [0, 3, 0], spread: 6, life: 0.6, size: 0.1, color: '#ffc93c', power: 9, weight: 9 }, 20);
        sparks.puff({ kind: 'paper', at: [x, 1.3, z], go: [0, 4, 0], spread: 5, life: 1, size: 0.3, color: '#ffb01f', weight: 9 }, 10);
      }
      boxesWere = b.boxes;
      boxes.forEach((m, i) => { m.visible = (b.boxes & (1 << i)) !== 0; const [c] = m.children; c!.rotation.set(0.35, now / 700 + i, 0); c!.position.y = 1.35 + Math.sin(now / 420 + i) * 0.13; });
      traps(b.traps, () => { /* they do not move */ });
      tops(b.tops, (g, x, z) => { g.position.x += (x - g.position.x) * Math.min(1, dt * 16); g.position.z += (z - g.position.z) * Math.min(1, dt * 16); g.rotation.y += dt * 22; });

      if (me < 0) view = b.order[0]!;
      const { x, z } = models[view]!.g.position;
      heading = placed ? mixAngle(heading, models[view]!.g.rotation.y, 1 - Math.exp(-7 * dt)) : models[view]!.g.rotation.y;
      placed = true;
      const speed = view === me && mine ? Math.hypot(mine.vx, mine.vz) : b.k[view]![3];
      const tall = camera.aspect < 1;
      const back = (tall ? 9 : 7.2) + speed * 0.03;
      shake = Math.max(0, shake - dt * 2.2);
      const [jx, jy] = [Math.sin(now * 0.061) * shake * shake * 0.35, Math.sin(now * 0.083) * shake * shake * 0.3];
      camera.position.set(x - Math.sin(heading) * back + jx, (tall ? 5 : 3.5) + jy, z - Math.cos(heading) * back);
      camera.lookAt(x + Math.sin(heading) * 7, 1.2, z + Math.cos(heading) * 7);
      const fov = (tall ? 74 : 62) + Math.max(0, speed - 20) * 0.7;
      camera.fov += (fov - camera.fov) * Math.min(1, dt * 5);
      camera.updateProjectionMatrix();
      stage.post.speed = CALM ? 0 : Math.max(0, Math.min(1, (speed - 30) / 11));
    }, () => setShow('ready'));
    return () => { stop(); keys.stop(); motor.stop(); stage.dispose(); };
  }, [first, again]);

  return (
    <div className="arena" ref={host}>
      <Veil show={show} />
      {hud && (
        <>
          <div className="race" role="status"><b>{hud.place}°<small> de {hud.of}</small></b><span>Vuelta {hud.lap} de {hud.laps}</span><span>{hud.time}</span>{hud.note && <em>{hud.note}</em>}</div>
          {hud.big && <strong className="shoutout" key={hud.big}>{hud.big}</strong>}
          {first.me >= 0 && (hud.item
            ? <Hold className="item full" label={`Usar ${ITEM[hud.item][1]}`} on={(d) => { pads.current.use = d; }}><span aria-hidden="true">{ITEM[hud.item][0]}</span>{ITEM[hud.item][1]}{!TOUCH && <small>Tecla E</small>}</Hold>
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
