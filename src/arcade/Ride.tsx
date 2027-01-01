import { useEffect, useMemo, useRef, useState } from 'react';
import { mod, SEND_EVERY, spot, STEP, trackOf } from '../../shared/arcade/kart.ts';
import { RAMP, ride, SPECS, type Machine, type Ride as RideState, type RideAct, type RideInput, type RideView } from '../../shared/arcade/ride.ts';
import { COLORS } from './kartScene.ts';
import { LOOKS, world } from './kartWorld.ts';
import { putGlow, paintOf, type Paint } from './looks.ts';
import { net } from './net.ts';
import { GLOW, ramps, refill, rider, rideParts, rideSetting, shore, TITLES, type Rider } from './rideScene.ts';
import { CALM, createStage, label, mix, mixAngle, NoGraphics, Timeline, turnTo, watchKeys, type Stage } from './scene.ts';
import { sound } from './sound.ts';
import { Hold, TOUCH } from './touch.tsx';
import { Veil, type Show } from './Veil.tsx';
import './ride.css';

const WORDS: Record<Machine, { reserve: string; fast: string; behind: string }> = {
  bici: { reserve: 'Energía', fast: 'Correr', behind: 'Vas detrás: descansas' },
  moto: { reserve: 'Turbo', fast: 'Turbo', behind: 'Vas detrás: se carga más' },
};
/** Behind the rider, up, and how far ahead it looks. */
const VIEW: Record<Machine, { back: number; high: number; fov: number }> = { bici: { back: 4.7, high: 2.35, fov: 62 }, moto: { back: 5.6, high: 2.7, fov: 64 } };
interface Hud { place: number; of: number; lap: number; laps: number; time: string; big: string; note: string; behind: boolean; flips: number }
const clock = (ms: number) => `${Math.floor(ms / 60_000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}`;
const css = (color: number) => `#${color.toString(16).padStart(6, '0')}`;
const wears = (seat: number): Paint => paintOf(seat) ?? { main: COLORS[seat % COLORS.length]!, second: 0xf4f4f0, trail: 0 };

/** The screen of biciGMO and motoGMO. Like that of kartGMO, our rider answers at once and the server corrects it. */
export function RideScreen({ machine }: { machine: Machine }) {
  const host = useRef<HTMLDivElement>(null);
  const dots = useRef<SVGGElement>(null);
  const tank = useRef<HTMLDivElement>(null);
  const pads = useRef({ left: false, right: false, brake: false, fast: false });
  const [hud, setHud] = useState<Hud | null>(null);
  const [show, setShow] = useState<Show>('loading');
  /** Grows when everything has to be drawn again from zero. */
  const [again, setAgain] = useState(0);
  const [first] = useState(() => net.get().view as RideView);
  const map = useMemo(() => {
    const t = trackOf(first.track);
    const [x0, x1, z0, z1] = [Math.min(...t.x), Math.max(...t.x), Math.min(...t.z), Math.max(...t.z)];
    // Seen from above, with the start going up: X and Z are both turned around.
    return { box: `${-x1 - 14} ${-z1 - 14} ${x1 - x0 + 28} ${z1 - z0 + 28}`, line: t.x.map((x, i) => `${(-x).toFixed(1)},${(-t.z[i]!).toFixed(1)}`).join(' '), ramps: t.ramps.map((r) => spot(t, r.i + 2, r.lat)) };
  }, [first]);

  useEffect(() => {
    const track = trackOf(first.track);
    const look = LOOKS[track.land];
    const spec = SPECS[machine];
    const moto = machine === 'moto';
    const { setting, pillars } = rideSetting(machine, first.track);
    let stage: Stage;
    try { stage = createStage(host.current!, setting); } catch (e) { if (e instanceof NoGraphics) { setShow('none'); return; } throw e; }
    stage.lost(() => { setShow('loading'); setAgain((v) => v + 1); });
    const { scene, camera, sparks } = stage;
    scene.add(world(stage, track, TITLES[machine]), ...ramps(track, machine));
    const sea = shore(stage, track);
    scene.add(sea.g);
    const parts = rideParts(machine);
    const { me } = first;
    const looks = first.nicks.map((_, i) => wears(i));
    /** The names over the others, and their size from afar. */
    const names: { l: ReturnType<typeof label>; w: number; h: number }[] = [];
    const models: Rider[] = first.nicks.map((nick, i) => {
      const m = rider(machine, looks[i]!, parts, i);
      putGlow(m.g, i, 4.2, 0.9);
      if (i !== me) { const l = label(nick); l.position.y = 2.5; l.scale.multiplyScalar(0.75); m.g.add(l); names[i] = { l, w: l.scale.x, h: l.scale.y }; }
      scene.add(m.g);
      return m;
    });
    const boxes = track.boxes.map((b) => { const c = refill(stage, machine); c.g.position.set(b.x, 0, b.z); scene.add(c.g); return c; });
    const glow = css(GLOW[machine]);
    const trail = looks.map((l) => (l.trail ? css(l.trail) : glow));

    const time = new Timeline<RideView>(STEP * SEND_EVERY * 1000);
    /** Our rider as we already see it, some steps ahead of the server. */
    let mine: RideState | null = null;
    let last: RideState | null = null;
    let pending: { n: number; input: RideInput }[] = [];
    let n = 0;
    let clockAt = 0;
    let raceAt = first.t;
    /** What the server corrected, which is hidden little by little. */
    const slip = { x: 0, z: 0, a: 0, y: 0 };
    let shown = '';
    let before: RideView | null = null;
    let news = { text: '', until: 0 };
    const stop = net.onView((raw) => {
      const v = raw as RideView;
      const now = performance.now();
      time.push(v);
      raceAt = v.t; clockAt = now;
      if (v.mine && v.mine.done === null) {
        const { ack, ride: sent } = v.mine;
        n = Math.max(n, ack);
        pending = pending.filter((p) => p.n > ack);
        const next = { ...sent };
        for (const p of pending) ride(next, p.input, track, spec);
        if (mine) {
          const far = Math.hypot(mine.x - next.x, mine.z - next.z);
          if (far < 12) { slip.x += mine.x - next.x; slip.z += mine.z - next.z; slip.a += turnTo(next.a, mine.a); slip.y += mine.y - next.y; } else { slip.x = slip.z = slip.a = slip.y = 0; }
          if (last) { last.x += next.x - mine.x; last.z += next.z - mine.z; last.a += next.a - mine.a; last.y += next.y - mine.y; }
        } else last = { ...next };
        mine = next;
      } else mine = null;

      const at = v.me >= 0 ? v.me : v.order[0]!;
      const [, , , speed, marks, run] = v.k[at]!;
      const old = before?.k[at];
      const [own, was] = [v.mine?.ride, before?.mine?.ride];
      if (old && own && was) {
        if (marks & 1 && !(old[4] & 1)) sound.tone(200, 900, 0.35, 'sawtooth', 0.05);
        if (marks & 4 && !(old[4] & 4)) sound.tone(300, 620, 0.3, 'triangle', 0.09);
        if (own.falls > was.falls) { news = { text: '¡Te caíste!', until: now + 1300 }; sound.tone(500, 90, 0.5, 'square', 0.06); }
        if (own.flips > was.flips) { news = { text: own.flips - was.flips > 1 ? '¡Doble pirueta!' : '¡Pirueta!', until: now + 1300 }; sound.tune([660, 880, 1100, 1320], 0.07); } else if (own.energy > was.energy + 0.2) sound.tune([660, 990], 0.07);
      }
      const count = Math.ceil(-v.t / 1000);
      const counted = before ? Math.ceil(-before.t / 1000) : count;
      if (count !== counted && count >= 0 && count < 4) sound.tone(count > 0 ? 440 : 880, undefined, count > 0 ? 0.18 : 0.5);
      const lap = Math.max(1, Math.min(v.laps, Math.floor(run / track.n) + 1));
      const done = v.mine?.done ?? null;
      const wrong = own && v.t > 0 && done === null && speed > 4 && Math.abs(turnTo(own.a, track.a[own.at]!)) > 2;
      if (old && lap > 1 && Math.floor(old[5] / track.n) + 1 < lap) sound.good();
      before = v;
      const next: Hud = {
        place: v.order.indexOf(at) + 1, of: v.k.length, lap, laps: v.laps, time: clock(Math.max(0, done ?? v.t)), behind: (marks & 16) !== 0 && done === null, flips: own?.flips ?? 0,
        big: count > 3 ? '¡Prepárate!' : count > 0 ? String(count) : v.t < 900 ? '¡Arranca!' : done !== null ? '¡Meta!' : now < news.until ? news.text : wrong ? '¡Da la vuelta!' : '',
        note: v.me < 0 ? 'Estás mirando esta partida' : done !== null && !v.over ? 'Esperando a los demás…' : lap === v.laps && lap > 1 ? 'Última vuelta' : '',
      };
      const text = JSON.stringify(next);
      if (text !== shown) { shown = text; setHud(next); }
    });

    const keys = watchKeys();
    const motor = moto ? sound.motor() : null;
    let steer = 0;
    const read = (): RideInput => {
      const p = pads.current;
      const to = (keys.any('ArrowRight', 'KeyD') || p.right ? 1 : 0) - (keys.any('ArrowLeft', 'KeyA') || p.left ? 1 : 0);
      // Keys are all or nothing; the bars turn gradually.
      steer += Math.max(-0.11, Math.min(0.11, to - steer));
      const brake = keys.any('ArrowDown', 'KeyS') || p.brake;
      const gas = (TOUCH && !brake) || keys.any('ArrowUp', 'KeyW');
      return [Math.round(steer * 100) / 100, gas ? 1 : 0, brake ? 1 : 0, keys.any('Space', 'ShiftLeft', 'ShiftRight') || p.fast ? 1 : 0];
    };

    /** What each rider was doing in the last frame, to notice changes. */
    const were = models.map(() => ({ marks: 0, puffs: 0 }));
    let boxesWere = first.boxes;
    let shake = 0;
    let surf = 0;
    /** Dust, spray, sparks and smoke of one rider. Only for the eyes: the server knows nothing of this. */
    const effects = (i: number, x: number, y: number, z: number, angle: number, speed: number, marks: number, lat: number, steering: number, dt: number) => {
      const old = were[i]!;
      const [fx, fz] = [Math.sin(angle), Math.cos(angle)];
      const offRoad = Math.abs(lat) > track.half;
      const air = (marks & 4) !== 0;
      const [bx, bz] = [x - fx * 0.7, z - fz * 0.7];
      if (marks & 2 && !(old.marks & 2)) {
        sparks.puff({ kind: 'smoke', at: [x, 0.5, z], go: [fx * 2, 1.8, fz * 2], spread: 2.6, life: 1.2, size: 0.8, grow: 3.4, color: look.dust, alpha: 0.6, drag: 1.4 }, 16);
        sparks.puff({ kind: 'spark', at: [x, 0.3, z], go: [fx * speed * 0.4, 3, fz * speed * 0.4], spread: 4, life: 0.6, size: 0.08, color: '#ffb347', power: 9, weight: 14, drag: 0.5 }, moto ? 26 : 12);
        if (i === view && !CALM) shake = 1;
      }
      if (old.marks & 4 && !air) { // Landing.
        sparks.puff({ kind: 'smoke', at: [x, 0.15, z], go: [fx * speed * 0.2, 0.9, fz * speed * 0.2], spread: 2.2, life: 0.8, size: 0.5, grow: 3.2, color: look.dust, alpha: 0.5, drag: 1.6 }, moto ? 14 : 8);
        if (i === view && !CALM) shake = Math.max(shake, moto ? 0.5 : 0.35);
      }
      if (marks & 1 && !(old.marks & 1)) sparks.puff({ kind: 'spark', at: [bx, 0.5, bz], go: [-fx * 5, 1.6, -fz * 5], spread: 2.6, life: 0.5, size: 0.08, color: trail[i]!, power: 8, weight: 5 }, 16);
      old.marks = marks;
      // The same amount whatever the speed of the screen; far riders make less.
      old.puffs += dt * (Math.hypot(x - camera.position.x, z - camera.position.z) < 40 ? 32 : 6);
      const times = Math.floor(old.puffs);
      old.puffs -= times;
      if (!times) return;
      if (!air && speed > 3) {
        // The back wheel throws what is under it: a lot out of the road, a little on it.
        if (offRoad) {
          sparks.puff({ kind: 'smoke', at: [bx, 0.2, bz], go: [-fx * speed * 0.1, 1.4, -fz * speed * 0.1], spread: 0.8, life: 1, size: 0.45, grow: 3.6, color: look.dust, alpha: 0.5, drag: 1.2 }, times);
          sparks.puff({ kind: 'paper', at: [bx, 0.15, bz], go: [-fx * speed * 0.22, 3, -fz * speed * 0.22], spread: 1.1, life: 0.7, size: 0.07, color: look.dust, weight: 12 }, times);
        } else if (Math.abs(steering) > 0.6 && speed > (moto ? 14 : 12)) sparks.puff({ kind: 'smoke', at: [bx, 0.12, bz], go: [fz * steering * 1.6, 0.7, -fx * steering * 1.6], spread: 0.5, life: 0.8, size: 0.32, grow: 3.4, color: look.dust, alpha: 0.32, drag: 1.4 }, times);
      }
      if (moto) {
        const [ex, ez] = [x - fx * 0.85 - fz * -0.16, z - fz * 0.85 + fx * -0.16];
        if (marks & 1) sparks.puff({ kind: 'spark', at: [ex, y + 0.85, ez], go: [fx * (speed - 7), 0.4, fz * (speed - 7)], spread: 0.7, life: 0.2, size: 0.15, color: Math.random() < 0.4 ? '#7fd0ff' : trail[i]!, power: 11 }, times * 3);
        else if (times && Math.random() < 0.5) sparks.puff({ kind: 'smoke', at: [ex, y + 0.86, ez], go: [fx * speed * 0.55, 0.5, fz * speed * 0.55], spread: 0.25, life: 0.6, size: 0.14, grow: 4, color: '#9aa0a8', alpha: 0.22, drag: 1.5 });
      } else if (marks & 1) for (const s of [-1, 1]) sparks.puff({ kind: 'spark', at: [x + fz * s * 0.45, y + 0.5 + Math.random() * 0.9, z - fx * s * 0.45], go: [fx * speed * 0.35, 0, fz * speed * 0.35], spread: 0.25, life: 0.28, size: 0.035, color: trail[i]!, power: 5 }, 1);
      // The air that opens in front: whoever rides here gets tired less.
      if (marks & 16) sparks.puff({ kind: 'spark', at: [x + fx * 2.4 + fz * (Math.random() - 0.5) * 2, 0.4 + Math.random() * 1.5, z + fz * 2.4 - fx * (Math.random() - 0.5) * 2], go: [fx * speed * 0.2, 0, fz * speed * 0.2], life: 0.3, size: 0.025, color: '#dff4ff', power: 2.4 }, times);
    };
    /** The waves break against the shore near the camera. */
    const spray = (dt: number) => {
      if (!track.water || camera.position.x > 45) return;
      surf += dt * 2.6;
      while (surf > 1) {
        surf--;
        const at = [-19.5 - Math.random() * 3, -0.75, camera.position.z + (Math.random() - 0.3) * 90] as [number, number, number];
        sparks.puff({ kind: 'smoke', at: [at[0], 0.1, at[2]], go: [1.4, 2.2, 0], spread: 1.1, life: 1.5, size: 0.9, grow: 3, color: '#f4fbff', alpha: 0.5, weight: 1.6, drag: 0.6 }, 5);
        sparks.puff({ kind: 'spark', at: [at[0], 0.1, at[2]], go: [1.5, 4.4, 0], spread: 1.7, life: 0.9, size: 0.05, color: '#e8f8ff', power: 2, weight: 9 }, 7);
      }
    };

    let left = 0;
    let waiting: RideInput[] = [];
    let view = me >= 0 ? me : 0;
    let placed = false;
    let heading = 0;
    let lift = 0;
    let level = -1;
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
          ride(mine, input, track, spec);
          pending.push({ n: ++n, input });
          waiting.push(input);
          if (waiting.length >= SEND_EVERY) { const act: RideAct = { n, i: waiting }; net.act(act); waiting = []; }
        }
        // Without a connection there is no use in keeping them all.
        if (pending.length > 90) pending = pending.slice(-90);
      }
      const fade = Math.exp(-9 * dt);
      slip.x *= fade; slip.z *= fade; slip.a *= fade; slip.y *= fade;
      for (const [i, m] of models.entries()) {
        const [p, q] = [a.k[i]!, b.k[i]!];
        let [x, z, angle, speed, marks, y, flip] = [mix(p[0], q[0], k), mix(p[1], q[1], k), mixAngle(p[2], q[2], k), mix(p[3], q[3], k), q[4], Math.max(0, mix(p[6], q[6], k)), mixAngle(p[7], q[7], k)];
        let climb = (q[6] - p[6]) / (STEP * SEND_EVERY);
        let turn = Math.max(-1, Math.min(1, -turnTo(p[2], q[2]) * 13));
        const near = mod(Math.round(q[5]), track.n);
        let lat = (x - track.x[near]!) * -Math.cos(track.a[near]!) + (z - track.z[near]!) * Math.sin(track.a[near]!);
        if (i === me && mine && last) {
          const f = left / STEP;
          [x, z, angle, y, flip] = [mix(last.x, mine.x, f) + slip.x, mix(last.z, mine.z, f) + slip.z, mixAngle(last.a, mine.a, f) + slip.a, Math.max(0, mix(last.y, mine.y, f) + slip.y), mixAngle(last.flip, mine.flip, f)];
          speed = Math.hypot(mine.vx, mine.vz);
          marks = (mine.fast ? 1 : 0) + (mine.fall > 0 ? 2 : 0) + (mine.air ? 4 : 0) + (q[4] & 16);
          climb = mine.vy; turn = steer; lat = mine.lat;
        }
        const air = (marks & 4) !== 0;
        m.g.position.set(x, 0, z); m.g.rotation.y = angle;
        m.pose({ steer: turn, speed, y, flip, air, fast: (marks & 1) !== 0, fall: (marks & 2) !== 0, slope: air ? Math.atan2(climb, Math.max(4, speed)) : y > 0.02 ? Math.atan2(spec.ramp, RAMP.long) : 0, cheer: (q[4] & 8) !== 0, now, dt });
        effects(i, x, y, z, angle, speed, marks, lat, turn, dt);
        dots.current?.children[i]?.setAttribute('transform', `translate(${-x} ${-z})`);
        if (i === view) motor?.set(b.over ? 0 : Math.min(1.35, speed / 34 + (air ? 0.25 : 0)));
      }
      for (const [i, { x, z }] of track.boxes.entries()) if (boxesWere & (1 << i) && !(b.boxes & (1 << i))) sparks.puff({ kind: 'spark', at: [x, 1.1, z], go: [0, 3, 0], spread: 5, life: 0.6, size: 0.09, color: glow, power: 9, weight: 9 }, 24);
      boxesWere = b.boxes;
      boxes.forEach((c, i) => { c.g.visible = (b.boxes & (1 << i)) !== 0; c.move(now + i * 400); });
      sea.move(); spray(dt);

      if (me < 0) view = b.order[0]!;
      const target = models[view]!;
      const { x, z } = target.g.position;
      // The pillars of light of the nearest boxes that can be taken.
      const close = track.boxes.map((o, i) => ({ o, i, far: Math.hypot(o.x - x, o.z - z) })).filter(({ i }) => b.boxes & (1 << i)).sort((p, q) => p.far - q.far);
      pillars.forEach((v, i) => { const c = close[i]; if (c) v.set(c.o.x, c.o.z, 0.5 * Math.max(0, Math.min(1, (150 - c.far) / 40)), 0); else v.set(0, 0, 0, 0); });
      heading = placed ? mixAngle(heading, target.g.rotation.y, 1 - Math.exp(-6 * dt)) : target.g.rotation.y;
      lift += (target.lean.position.y * 0.75 - lift) * (placed ? 1 - Math.exp(-8 * dt) : 1);
      placed = true;
      const speed = view === me && mine ? Math.hypot(mine.vx, mine.vz) : b.k[view]![3];
      const tall = camera.aspect < 1;
      const { back, high, fov: base } = VIEW[machine];
      const rate = Math.min(1.2, speed / spec.fast);
      const far = back * (tall ? 1.25 : 1) + rate * 0.9;
      shake = Math.max(0, shake - dt * 2.2);
      const [jx, jy] = [Math.sin(now * 0.061) * shake * shake * 0.3, Math.sin(now * 0.083) * shake * shake * 0.26];
      camera.position.set(x - Math.sin(heading) * far + jx, high * (tall ? 1.35 : 1) + lift + jy, z - Math.cos(heading) * far);
      camera.lookAt(x + Math.sin(heading) * 6, 1.1 + lift * 0.9, z + Math.cos(heading) * 6);
      const fov = base + (tall ? 12 : 0) + Math.max(0, rate - 0.6) * 24;
      camera.fov += (fov - camera.fov) * Math.min(1, dt * 5);
      camera.updateProjectionMatrix();
      // Close to the camera a name does not grow any more, and one that is almost on it is left out.
      names.forEach(({ l, w, h }, i) => { const o = models[i]!.g.position; const away = Math.hypot(o.x - camera.position.x, o.z - camera.position.z); l.visible = away > 4; const k = Math.min(1, away / 13); l.scale.set(w * k, h * k, 1); });
      stage.post.speed = CALM ? 0 : Math.max(0, Math.min(1, (speed - spec.max * 1.03) / (spec.fast - spec.max)));

      const energy = mine ?? b.mine?.ride;
      if (tank.current && energy) {
        const now100 = Math.round(energy.energy * 100);
        if (now100 !== level) { level = now100; tank.current.style.setProperty('--full', String(energy.energy)); tank.current.setAttribute('aria-valuenow', String(now100)); }
        tank.current.toggleAttribute('data-fast', energy.fast);
        tank.current.toggleAttribute('data-low', energy.energy < 0.12);
      }
    }, () => setShow('ready'));
    return () => { stop(); keys.stop(); motor?.stop(); stage.dispose(); };
  }, [first, again, machine]);

  const words = WORDS[machine];
  return (
    <div className="arena" ref={host}>
      <Veil show={show} />
      {hud && (
        <>
          <div className="race" role="status"><b>{hud.place}°<small> de {hud.of}</small></b><span>Vuelta {hud.lap} de {hud.laps}</span><span>{hud.time}</span>{machine === 'moto' && first.me >= 0 && <span>Piruetas: {hud.flips}</span>}{hud.note && <em>{hud.note}</em>}</div>
          {hud.big && <strong className="shoutout" key={hud.big}>{hud.big}</strong>}
        </>
      )}
      {first.me >= 0 && (
        <div className="tank" data-machine={machine} data-touch={TOUCH || undefined}>
          <span>{hud?.behind ? words.behind : words.reserve}{!TOUCH && !hud?.behind && <small> · Espacio</small>}</span>
          <div ref={tank} role="meter" aria-label={words.reserve} aria-valuemin={0} aria-valuemax={100} aria-valuenow={60}><i /></div>
        </div>
      )}
      <svg className="map" viewBox={map.box} aria-hidden="true"><polygon points={map.line} />{map.ramps.map((r) => <rect className="ramp" key={r.x} x={-r.x - 5} y={-r.z - 5} width="10" height="10" />)}<g ref={dots}>{first.nicks.map((nick, i) => <circle key={nick} r={i === first.me ? 9 : 7} fill={css(wears(i).main)} data-me={i === first.me || undefined} />)}</g></svg>
      {TOUCH && first.me >= 0 && (
        <>
          <div className="pads left"><Hold label="Izquierda" on={(d) => { pads.current.left = d; }}>◀</Hold><Hold label="Derecha" on={(d) => { pads.current.right = d; }}>▶</Hold></div>
          <div className="pads right"><Hold label="Frenar" on={(d) => { pads.current.brake = d; }}>Frenar</Hold><Hold label={words.fast} className="main" on={(d) => { pads.current.fast = d; }}>{words.fast}</Hold></div>
        </>
      )}
    </div>
  );
}
