import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { drive, SEND_EVERY, STEP, trackOf, type Input, type Item, type Kart as KartState, type KartAct, type KartView } from '../../shared/arcade/kart.ts';
import { boxModel, COLORS, kartModel, LOOKS, topModel, trapModel, world, type KartModel } from './kartScene.ts';
import { net } from './net.ts';
import { createStage, label, mix, mixAngle, Timeline, turnTo, watchKeys } from './scene.ts';
import { sound } from './sound.ts';
import { Hold, TOUCH } from './touch.tsx';

const ITEM: Record<Item, [string, string]> = { turbo: ['🔥', 'Turbo'], aguacate: ['🥑', 'Aguacate'], trompo: ['🌀', 'Trompo'] };
interface Hud { place: number; of: number; lap: number; laps: number; time: string; item: Item | ''; big: string; note: string }
const clock = (ms: number) => `${Math.floor(ms / 60_000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}`;

export default function Kart() {
  const host = useRef<HTMLDivElement>(null);
  const dots = useRef<SVGGElement>(null);
  const pads = useRef({ left: false, right: false, brake: false, use: false });
  const [hud, setHud] = useState<Hud | null>(null);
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
    const stage = createStage(host.current!, { sky: look.sky, far: 600, shadows: false });
    const { scene, camera } = stage;
    scene.fog = new THREE.Fog(look.sky, ...look.fog);
    scene.add(world(track));
    const { me } = first;
    const models: KartModel[] = first.nicks.map((nick, i) => {
      const m = kartModel(COLORS[i % COLORS.length]!);
      if (i !== me) { const l = label(nick); l.position.y = 3; m.g.add(l); }
      scene.add(m.g);
      return m;
    });
    const boxes = track.boxes.map((b) => { const m = boxModel(); m.position.set(b.x, 0, b.z); scene.add(m); return m; });
    /** Things that appear and disappear, by their number. */
    const things = (make: () => THREE.Group) => {
      const all = new Map<number, THREE.Group>();
      return (now: [number, number, number][], each: (g: THREE.Group, x: number, z: number) => void) => {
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

    let left = 0;
    let waiting: Input[] = [];
    let view = me >= 0 ? me : 0;
    const eye = new THREE.Vector3();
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
        m.body.position.y = Math.sin(now / 45 + i) * 0.015;
        for (const w of m.wheels) w.rotation.x += speed * dt * 2.4;
        for (const f of m.flames) { f.visible = (marks & 1) === 1; f.scale.z = 0.8 + Math.random() * 0.6; }
        dots.current?.children[i]?.setAttribute('transform', `translate(${-x} ${-z})`);
        if (i === view) motor.set(b.over ? 0 : Math.min(1.3, speed / 32));
      }
      boxes.forEach((m, i) => { m.visible = (b.boxes & (1 << i)) !== 0; m.children[0]!.rotation.y = now / 700 + i; });
      traps(b.traps, () => { /* they do not move */ });
      tops(b.tops, (g, x, z) => { g.position.x += (x - g.position.x) * Math.min(1, dt * 16); g.position.z += (z - g.position.z) * Math.min(1, dt * 16); g.rotation.y += dt * 22; });

      if (me < 0) view = b.order[0]!;
      const { x, z } = models[view]!.g.position;
      heading = placed ? mixAngle(heading, models[view]!.g.rotation.y, 1 - Math.exp(-7 * dt)) : models[view]!.g.rotation.y;
      placed = true;
      const speed = view === me && mine ? Math.hypot(mine.vx, mine.vz) : b.k[view]![3];
      const tall = camera.aspect < 1;
      const back = (tall ? 9 : 7.2) + speed * 0.03;
      eye.set(x - Math.sin(heading) * back, tall ? 5.4 : 4, z - Math.cos(heading) * back);
      camera.position.copy(eye);
      camera.lookAt(x + Math.sin(heading) * 7, 1.2, z + Math.cos(heading) * 7);
      const fov = (tall ? 74 : 62) + Math.max(0, speed - 20) * 0.7;
      camera.fov += (fov - camera.fov) * Math.min(1, dt * 5);
      camera.updateProjectionMatrix();
    });
    return () => { stop(); keys.stop(); motor.stop(); stage.dispose(); };
  }, [first]);

  return (
    <div className="arena" ref={host}>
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
