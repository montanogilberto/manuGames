import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { BALL_R, FIELD, SEND_EVERY, STEP, TALL, type GolAct, type GolView } from '../../shared/arcade/gol.ts';
import { ballView } from './ballView.ts';
import { Spring } from './gfx/limbs.ts';
import { createSpace } from './gfx/space.ts';
import { net } from './net.ts';
import { footballer, type Footballer } from './footballer.ts';
import { CALM, createStage, label, mix, mixAngle, NoGraphics, Timeline, watchKeys, type Stage } from './scene.ts';
import { sound } from './sound.ts';
import { ballMesh, ballShade, FLOOD, SETTING, stadium } from './stadium.ts';
import { Hold, Stick, TOUCH } from './touch.tsx';
import { Veil, type Show } from './Veil.tsx';

const SHIRTS = [0x12a566, 0xd93a34];
const KEEPERS = [0xf2c230, 0x3f7de0];
const SKIN = [0x8d5a3b, 0xc68a5e, 0xe0ac84, 0xa56c47];
/** The stick is sent this often, and at once when a button is pressed. */
const SEND_MS = 50;

interface Hud { score: [number, number]; time: string; hurry: boolean; big: string; note: string }

export default function Gol() {
  const host = useRef<HTMLDivElement>(null);
  const input = useRef({ x: 0, z: 0, shoot: false, pass: false });
  const [hud, setHud] = useState<Hud | null>(null);
  const [playing, setPlaying] = useState(false);
  const [show, setShow] = useState<Show>('loading');
  /** Grows when everything has to be drawn again from zero. */
  const [again, setAgain] = useState(0);

  useEffect(() => {
    let stage: Stage;
    try { stage = createStage(host.current!, SETTING); } catch (e) { if (e instanceof NoGraphics) { setShow('none'); return; } throw e; }
    stage.lost(() => { setShow('loading'); setAgain((v) => v + 1); });
    const { scene, camera, sun, sparks } = stage;
    sun.color.set(FLOOD.color); sun.intensity = FLOOD.power; sun.position.copy(FLOOD.from);
    const place = stadium(stage);
    scene.add(place.g);
    const ball = ballMesh(BALL_R);
    const shade = ballShade();
    scene.add(ball, shade);
    const roll = ballView(ball);
    const space = createSpace('stadium');
    /** The "uuuh" of the people when it was close, from 0 to 1. */
    let chance = 0;
    let bumped: number[] = [];
    const glow = new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false });
    glow.color.setRGB(2.2, 2.2, 1.2);
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.85, 1.05, 40), glow);
    ring.rotation.x = -Math.PI / 2; ring.position.y = 0.03; ring.visible = false; ring.renderOrder = 3;
    scene.add(ring);

    /** Paper from the stands, and light over the goal. */
    const celebrate = (v: GolView) => {
      const s = v.ball[0] > 0 ? 1 : -1;
      space.hit('net', v.ball[0], v.ball[2], v.ball[1], 1, { near: 20 });
      const team = SHIRTS[s > 0 ? 0 : 1]!;
      const many = stage.quality.tier === 'low' ? 0.3 : stage.quality.tier === 'medium' ? 0.6 : 1;
      for (const color of ['#ffffff', '#ffd23c', team, team]) for (let i = 0; i < 6; i++) sparks.puff({ kind: 'paper', at: [s * (6 + i * 3), 9 + i * 0.6, -FIELD.z + i * 3], go: [0, 1.5, 3], spread: 5, life: 4.5, size: 0.24, color, power: 1.3, weight: 5, drag: 0.75 }, Math.round(20 * many));
      for (const side of [-1, 1]) {
        const at: [number, number, number] = [s * (FIELD.x + 1), 0.4, side * (FIELD.goal + 1.6)];
        sparks.puff({ kind: 'spark', at, go: [-s * 1.5, 15, 0], spread: 3.2, life: 1.3, size: 0.12, color: '#ffc862', power: 12, weight: 13 }, Math.round(70 * many));
        sparks.puff({ kind: 'smoke', at, go: [0, 3.4, 0], spread: 1.3, life: 2.6, size: 0.9, grow: 4, color: team, alpha: 0.55, drag: 0.75 }, Math.round(22 * many));
      }
    };
    let last: readonly [number, number, number] = [0, 0, 0];
    /** The ball changed its way without a kick: it hit the ground, a post, the bar or a board. What it was is known by where. */
    const blow = (a: GolView, b: GolView, free: boolean) => {
      const sent = STEP * SEND_EVERY;
      const now = [(b.ball[0] - a.ball[0]) / sent, (b.ball[1] - a.ball[1]) / sent, (b.ball[2] - a.ball[2]) / sent] as const;
      const [dx, dz, dy] = [now[0] - last[0], now[1] - last[1], now[2] - last[2]];
      const hard = Math.hypot(dx, dz, dy);
      const [x, z, y] = b.ball;
      last = now;
      if (!free || hard < 3.5 || hard > 90) return;
      const line = Math.abs(Math.abs(x) - FIELD.x) < 0.9;
      const power = Math.min(1, hard / 26);
      if (line && (Math.abs(Math.abs(z) - FIELD.goal) < 0.7 && y < TALL + 0.4 || Math.abs(z) < FIELD.goal + 0.3 && Math.abs(y - TALL) < 0.6)) { space.hit('metal', x, y, z, 0.4 + power * 0.6, { near: 26 }); sparks.puff({ kind: 'spark', at: [x, y, z], spread: 2, life: 0.25, size: 0.05, color: '#ffffff', power: 4 }, 6); chance = 1; }
      else if (line || Math.abs(z) > FIELD.z - 0.9) space.hit('wood', x, y, z, power, { near: 20 });
      else if (dy > 3 && y < 1.2) space.hit('grass', x, 0, z, power * 0.8, { near: 16 });
      else return;
      roll.hit(hard);
    };
    const time = new Timeline<GolView>(STEP * SEND_EVERY * 1000);
    let men: Footballer[] = [];
    let shown = '';
    let before: GolView | null = null;
    const stop = net.onView((raw) => {
      const v = raw as GolView;
      time.push(v);
      if (!men.length) {
        men = v.p.map((_, i) => {
          const keeper = i >= v.nicks.length;
          const man = footballer(keeper ? KEEPERS[v.team[i]!]! : SHIRTS[v.team[i]!]!, SKIN[i % SKIN.length]!, keeper, i);
          if (!keeper && i !== v.me) { const l = label(v.nicks[i]!); l.position.y = 2.75; man.g.add(l); }
          scene.add(man.g);
          return man;
        });
        setPlaying(v.me >= 0);
      }
      if (before) {
        if (v.kicks > before.kicks) {
          const [kx, kz, ky] = v.ball;
          const power = Math.min(1, Math.hypot(kx - before.ball[0], kz - before.ball[1]) / (STEP * SEND_EVERY) / 26);
          space.hit('rubber', kx, ky, kz, 0.45 + power * 0.55, { near: 24 }); space.hit('grass', kx, 0, kz, 0.3 + power * 0.3, { near: 18 });
          roll.hit(8 + power * 14);
          // Whoever had the ball, or was nearest to it, is the one who kicked.
          const [bx, bz] = before.ball;
          const near = (i: number) => Math.hypot(before!.p[i]![0] - bx, before!.p[i]![1] - bz);
          const who = before.own >= 0 ? before.own : v.p.reduce((best, _, i) => (near(i) < near(best) ? i : best), 0);
          men[who]?.kick();
          sparks.puff({ kind: 'paper', at: [bx, 0.15, bz], go: [0, 2.6, 0], spread: 1.8, life: 0.6, size: 0.07, color: '#4f8a35', weight: 9 }, 9);
          sparks.puff({ kind: 'smoke', at: [bx, 0.2, bz], go: [0, 0.6, 0], spread: 0.7, life: 0.6, size: 0.4, grow: 2.5, color: '#b7ab86', alpha: 0.3, drag: 1.5 }, 4);
        }
        blow(before, v, v.kicks === before.kicks && v.own < 0 && before.own < 0);
        // Somebody took it from a rival.
        if (v.own >= 0 && before.own >= 0 && v.team[v.own] !== v.team[before.own]) { men[v.own]?.lunge(); const [px, pz] = v.p[before.own]!; space.hit('grass', px, 0, pz, 0.7, { near: 18 }); }
        if (v.phase === 'goal' && before.phase !== 'goal') celebrate(v);
        if (v.phase === 'goal' && before.phase !== 'goal') { if (v.me < 0 || v.score[v.team[v.me]!]! > before.score[v.team[v.me]!]!) sound.win(); else sound.bad(); }
        if (v.phase !== before.phase && (v.phase === 'play' || v.phase === 'over')) sound.tone(2100, 2000, v.phase === 'over' ? 0.7 : 0.3, 'square', 0.05);
      }
      before = v;
      const s = v.leftMs / 1000;
      const mine = v.me >= 0 ? v.team[v.me]! : null;
      const next: Hud = {
        score: v.score, time: `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`, hurry: s <= 15,
        big: v.phase === 'goal' ? '¡GOOOL!' : v.phase === 'ready' ? '¡Prepárense!' : '',
        note: v.phase === 'goal' && v.scorer >= 0 ? (v.scorer === v.me ? '¡Fue tuyo!' : v.nicks[v.scorer]!) : v.golden ? 'Gol de oro: el que anote gana' : mine === null ? 'Estás mirando esta partida' : `Eres del equipo ${mine === 0 ? 'verde. Atacas a la derecha →' : 'rojo. ← Atacas a la izquierda'}`,
      };
      const text = JSON.stringify(next);
      if (text !== shown) { shown = text; setHud(next); }
    });

    const keys = watchKeys();
    let sent = '';
    let sentAt = 0;
    const held = { shoot: false, pass: false };
    const talk = (now: number) => {
      const { me } = time.last ?? { me: -1 };
      if (me < 0) return;
      const stick = input.current;
      const kx = (keys.any('ArrowRight', 'KeyD') ? 1 : 0) - (keys.any('ArrowLeft', 'KeyA') ? 1 : 0);
      const kz = (keys.any('ArrowDown', 'KeyS') ? 1 : 0) - (keys.any('ArrowUp', 'KeyW') ? 1 : 0);
      const shoot = keys.any('Space', 'KeyX') || stick.shoot;
      const pass = keys.any('KeyE', 'KeyC', 'ShiftLeft', 'ShiftRight') || stick.pass;
      const a: GolAct = { x: Math.round((kx || stick.x) * 50) / 50, z: Math.round((kz || stick.z) * 50) / 50, ...(shoot && !held.shoot && { shoot: true }), ...(pass && !held.pass && { pass: true }) };
      const press = a.shoot || a.pass;
      const text = JSON.stringify(a);
      if (text !== sent && (press || now - sentAt >= SEND_MS) && net.act(a)) { sent = press ? '' : text; sentAt = now; }
      held.shoot = shoot; held.pass = pass;
    };

    const eye = new THREE.Vector3(0, 17, 25);
    const look = new THREE.Vector3();
    // The camera has weight: it takes a moment to start and to stop.
    const [slide, zoom, shake] = [new Spring(0.62, 0.92), new Spring(0.8, 1), new Spring(3.2, 0.3)];
    const old = new THREE.Vector3();
    const [shot, far, aim] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
    let [opening, near] = [1, 0];
    stage.loop((dt, now) => {
      talk(now);
      const s = time.sample();
      if (!s) return;
      const { a, b, k } = s;
      // After a goal everyone goes back to their place at once.
      const jump = a.phase !== b.phase && b.phase === 'ready';
      const f = jump ? 1 : k;
      const sent = STEP * SEND_EVERY;
      old.copy(ball.position);
      ball.position.set(mix(a.ball[0], b.ball[0], f), mix(a.ball[2], b.ball[2], f), mix(a.ball[1], b.ball[1], f));
      place.shadows.begin();
      for (const [i, man] of men.entries()) {
        const [p, q] = [a.p[i]!, b.p[i]!];
        man.g.position.set(mix(p[0], q[0], f), 0, mix(p[1], q[1], f));
        man.g.rotation.y = mixAngle(p[2], q[2], Math.min(1, f));
        const v = b.phase === 'ready' ? 0 : mix(p[3], q[3], Math.min(1, f));
        const keeper = i >= b.nicks.length;
        const away = Math.hypot(b.ball[0] - q[0], b.ball[1] - q[1]);
        const scored = b.phase === 'goal' && b.scorer >= 0 ? b.team[b.scorer] : -1;
        const still = jump || b.phase === 'ready' ? 0 : 1 / sent;
        man.move({ vx: (q[0] - p[0]) * still, vz: (q[1] - p[1]) * still, lookX: ball.position.x, lookZ: ball.position.z, speed: v, cheer: scored === b.team[i] && !keeper, sad: scored >= 0 && scored !== b.team[i], guard: keeper && b.phase === 'play' ? THREE.MathUtils.smoothstep(16 - away, 0, 9) * (1 - Math.min(1, v / 6) * 0.6) : 0, now, dt });
        place.shadows.add(man.g.position.x, 0, man.g.position.z, 1.75, 0.34);
        // Each step leaves its print, and running takes up some grass.
        const { landed, feet } = man.steps;
        if (landed >= 0 && v > 0.6) {
          const { x, z } = feet[landed as 0 | 1];
          place.prints.put(x, 0, z, man.g.rotation.y, 0.17, 0.4, 0.14 + Math.min(0.16, v * 0.02), 0x0d1a06);
          if (i === b.me && v > 3) space.hit('grass', x, 0, z, 0.12 + v * 0.012, { near: 14 });
        }
        if (landed >= 0 && v > 6 && Math.random() < 0.6) sparks.puff({ kind: 'paper', at: [feet[landed as 0 | 1].x, 0.06, feet[landed as 0 | 1].z], go: [0, 1.7, 0], spread: 0.9, life: 0.45, size: 0.055, color: '#4f8a35', weight: 8 }, 2);
      }
      place.shadows.add(ball.position.x, ball.position.y - BALL_R, ball.position.z, BALL_R * 2, BALL_R * 0.95);
      place.shadows.end(); place.prints.flush();
      // Two bodies that meet push each other, once.
      if (b.phase === 'play') for (let i = 0; i < men.length; i++) for (let j = i + 1; j < men.length; j++) {
        const [m, n] = [men[i]!.g.position, men[j]!.g.position];
        const [dx, dz] = [n.x - m.x, n.z - m.z];
        const id = i * 16 + j;
        const away = Math.hypot(dx, dz);
        if (away > 1.5) { if (bumped.length) bumped = bumped.filter((o) => o !== id); continue; }
        if (away > 1.15 || away < 0.01 || bumped.includes(id)) continue;
        bumped.push(id);
        const [p, q, r, s] = [a.p[i]!, b.p[i]!, a.p[j]!, b.p[j]!];
        const closing = Math.min(9, Math.max(0, ((q[0] - p[0] - s[0] + r[0]) * dx + (q[1] - p[1] - s[1] + r[1]) * dz) / away / sent));
        if (closing < 1) continue;
        const push = (closing * 0.28) / away;
        men[i]!.bump(-dx * push, -dz * push); men[j]!.bump(dx * push, dz * push);
        space.hit('rubber', m.x, 1, m.z, closing * 0.05, { near: 12 });
      }
      if (!jump) roll.move(ball.position.x - old.x, ball.position.z - old.z, b.spin, dt);
      shade.position.x = ball.position.x; shade.position.z = ball.position.z;
      shade.scale.setScalar(1 + Math.max(0, ball.position.y - BALL_R) * 0.35);
      const quick = jump ? 0 : old.distanceTo(ball.position) / Math.max(dt, 0.001);
      // A strong shot leaves a trail.
      if (quick > 15 && b.phase === 'play') sparks.puff({ kind: 'spark', at: ball.position.toArray(), life: 0.28, size: 0.3, color: '#cfe8ff', power: 1.6, spread: 0.4 }, 2);
      for (const goal of place.goals) goal.move(dt, ball.position.x, ball.position.y, ball.position.z);
      if (!CALM) place.move(now);
      const mine = men[b.me];
      ring.visible = !!mine;
      if (mine) { ring.position.x = mine.g.position.x; ring.position.z = mine.g.position.z; }
      ring.scale.setScalar(1 + Math.sin(now / 260) * 0.05);
      // Each half of the stadium looks at its own team; it warms up when the ball nears a goal.
      const scored = b.phase === 'goal' ? (b.ball[0] > 0 ? 0 : 1) : -1;
      const heat = Math.max(0, Math.abs(ball.position.x) / FIELD.x - 0.45) * 0.55;
      // A shot toward a goal lifts the people from their seats before anybody knows where it ends.
      const toward = Math.sign(ball.position.x) === Math.sign(ball.position.x - old.x) && Math.abs(ball.position.x) > FIELD.x * 0.45 && Math.abs(ball.position.z) < FIELD.goal + 2.5;
      chance = b.phase === 'play' ? Math.max(chance - dt * 0.7, quick > 14 && toward ? 0.8 : 0) : 0;
      space.bed('crowd', scored >= 0 ? 1 : b.phase === 'over' ? 0.7 : 0.3 + heat * 0.7 + chance * 0.45);
      const want = [0, 1].map((t) => (scored === t ? 1 : scored >= 0 ? 0.02 : 0.12 + ((ball.position.x > 0) === (t === 0) ? heat + chance * 0.4 : 0)));
      place.joy.x += (want[0]! - place.joy.x) * Math.min(1, dt * 3); place.joy.y += (want[1]! - place.joy.y) * Math.min(1, dt * 3);
      // On a narrow screen the camera goes closer and follows the ball more.
      const wide = Math.min(1, camera.aspect / 1.7);
      if (b.phase === 'goal' && a.phase !== 'goal' && !CALM && Math.abs(shake.speed) < 1) shake.hit(5);
      // It closes in a little when a goal is near, and opens for a long ball.
      camera.fov = 42 + (1 - wide) * 22 + (CALM ? 0 : zoom.to(b.phase === 'play' ? Math.min(2, quick * 0.09) - heat * 9 : 0, dt) + shake.to(0, dt) * 2);
      camera.updateProjectionMatrix();
      const focus = mine ? mix(ball.position.x, mine.g.position.x, 0.35) : ball.position.x;
      const limit = mix(17, 7, wide);
      const x = Math.max(-limit, Math.min(limit, focus * mix(1, 0.75, wide)));
      const cx = slide.to(x, dt);
      const ease = 1 - Math.exp(-3.5 * dt);
      eye.lerp(far.set(cx, mix(17, 20, wide), mix(21, 24, wide)), ease); eye.x = cx;
      // It looks a little ahead of itself, toward where the ball goes.
      look.lerp(far.set(cx + (x - cx) * 0.4, 0, 1.5 + ball.position.z * 0.12), ease);
      camera.position.copy(eye);
      shot.copy(look);
      // It opens with the whole stadium, and goes down to the grass after a goal. Never while the ball is in play.
      const first = b.phase === 'ready' && !b.score[0] && !b.score[1];
      opening = CALM ? 0 : first ? Math.max(0, opening - dt / 2.6) : Math.max(0, opening - dt * 2);
      const intro = THREE.MathUtils.smoothstep(opening, 0, 1);
      near += ((b.phase === 'goal' && !CALM ? 1 : 0) - near) * Math.min(1, dt * (b.phase === 'goal' ? 2.4 : 7));
      if (intro > 0) { camera.position.lerp(far.set(Math.sin(opening * 1.4) * 15, 5, 22), intro); shot.lerp(aim.set(0, 7.5, -16), intro); }
      if (near > 0.01) { const s = ball.position.x > 0 ? 1 : -1; camera.position.lerp(far.set(s * 7, 3.2, 12.5), near); shot.lerp(aim.set(s * 17, 3.2, -4), near); }
      camera.lookAt(shot); camera.updateMatrixWorld();
      space.frame(camera, dt);
    }, () => setShow('ready'));
    return () => { stop(); keys.stop(); space.dispose(); place.prints.dispose(); stage.dispose(); };
  }, [again]);

  return (
    <div className="arena" ref={host}>
      <Veil show={show} />
      {hud && (
        <>
          <div className="scoreboard" role="status"><b data-team="0">{hud.score[0]}</b><span data-hurry={hud.hurry || undefined}>{hud.time}</span><b data-team="1">{hud.score[1]}</b></div>
          <p className="hint">{hud.note}</p>
          {hud.big && <strong className="shoutout" key={hud.big}>{hud.big}</strong>}
        </>
      )}
      {TOUCH && playing && (
        <>
          <Stick on={(x, z) => { input.current.x = x; input.current.z = z; }} />
          <div className="pads right">
            <Hold label="Pasar" on={(d) => { input.current.pass = d; }}>Pasar</Hold>
            <Hold label="Tirar" className="main" on={(d) => { input.current.shoot = d; }}>Tirar</Hold>
          </div>
        </>
      )}
    </div>
  );
}
