import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { BALL_R, CHARGE, CLOSE, COURT, FEINT, GREEN, greenHalf, HOOP, LEAP_FROM, SEND_EVERY, STEP, toHoop, type BasketAct, type BasketView, type Call } from '../../shared/arcade/basket.ts';
import { LEAP, type Power } from '../../shared/arcade/powers.ts';
import './basket.css';
import { ballMesh, ballShade, pier, player, SETTING, SHIRTS, type Player } from './basketScene.ts';
import { putGlow, paintOf } from './looks.ts';
import { net } from './net.ts';
import { powerNews, powerView } from './powerView.ts';
import { PowerPads } from './PowerPads.tsx';
import { CALM, createStage, label, mix, mixAngle, NoGraphics, Timeline, watchKeys, type Stage } from './scene.ts';
import { sound } from './sound.ts';
import { Hold, Stick, TOUCH } from './touch.tsx';
import { Veil, type Show } from './Veil.tsx';

const SKIN = [0x8d5a3b, 0xc68a5e, 0xe0ac84, 0xa56c47];
const CALLS: Record<Call, string> = { two: '¡Canasta!', three: '¡Triple!', dunk: '¡Clavada!', block: '¡Bloqueo!', steal: '¡Robo!', clock: '¡Balón perdido!' };
/** The stick is sent this often, and at once when a button changes. */
const SEND_MS = 50;
/** What is shouted stays this long, because the game does not stop. */
const CALL_MS = 1300;

interface Hud { score: [number, number]; time: string; hurry: boolean; clock: number; big: string; who: string; n: number; note: string; cry: string; power: Power | '' | null }

export default function Basket() {
  const host = useRef<HTMLDivElement>(null);
  const meter = useRef<HTMLDivElement>(null);
  const verdict = useRef<HTMLSpanElement>(null);
  const input = useRef({ x: 0, z: 0, shoot: false, pass: false, power: false, attack: false });
  /** Says at once that a button changed: waiting for the next image would spoil the moment of letting go. */
  const soon = useRef<() => void>(() => { /* not yet */ });
  const [hud, setHud] = useState<Hud | null>(null);
  const [playing, setPlaying] = useState(false);
  const [show, setShow] = useState<Show>('loading');
  /** Grows when everything has to be drawn again from zero. */
  const [again, setAgain] = useState(0);

  useEffect(() => {
    let stage: Stage;
    try { stage = createStage(host.current!, SETTING); } catch (e) { if (e instanceof NoGraphics) { setShow('none'); return; } throw e; }
    stage.lost(() => { setShow('loading'); setAgain((v) => v + 1); });
    const { scene, camera, sparks } = stage;
    const many = stage.quality.tier === 'low' ? 0.35 : stage.quality.tier === 'medium' ? 0.65 : 1;
    const place = pier(stage);
    const ball = ballMesh();
    const shade = ballShade();
    const glow = new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false });
    glow.color.setRGB(2.4, 2.2, 1.1);
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.62, 0.76, 40), glow);
    ring.rotation.x = -Math.PI / 2; ring.position.y = 0.03; ring.visible = false; ring.renderOrder = 3;
    scene.add(place.g, ball, shade, ring);

    const time = new Timeline<BasketView>(STEP * SEND_EVERY * 1000);
    let men: Player[] = [];
    let extras: ReturnType<typeof powerView> | null = null;
    let cry = { text: '', until: 0 };
    let shown = '';
    let before: BasketView | null = null;
    /** Until when each half of the people celebrates, and the camera comes closer. */
    const party = [0, 0];
    let [punch, calledAt, trail] = [0, -1e9, 0xffb347];

    /** The ball went in: the net moves, water and light come out of it, and paper falls. */
    const celebrate = (team: number, what: Call) => {
      const x = (team === 0 ? 1 : -1) * HOOP.x;
      const big = what !== 'two';
      place.hoops[team === 0 ? 1 : 0].hit(what === 'dunk' ? 1.6 : 1);
      const color = SHIRTS[team]!;
      sparks.puff({ kind: 'spark', at: [x, HOOP.y - 0.35, 0], go: [0, 0.6, 0], spread: big ? 4.6 : 3, life: 0.6, size: 0.07, color: big ? '#ffc862' : '#fff1d0', power: big ? 9 : 4, weight: 7 }, Math.round((big ? 70 : 34) * many));
      sparks.puff({ kind: 'smoke', at: [x, HOOP.y - 0.5, 0], go: [0, -0.8, 0], spread: 0.6, life: 0.7, size: 0.35, grow: 3, color: '#fff2dc', alpha: 0.28, drag: 1.5 }, 5);
      if (!big) return;
      for (const tint of [color, '#ffd23c', '#ffffff']) for (const z of [-2.4, 2.4]) sparks.puff({ kind: 'paper', at: [x * 0.93, 5.2, z], go: [0, 2, 0], spread: 3, life: 2.8, size: 0.16, color: tint, power: 1.2, weight: 5, drag: 0.75 }, Math.round(16 * many));
      for (const z of [-3.4, 3.4]) sparks.puff({ kind: 'spark', at: [Math.sign(x) * 15, 0.2, z], go: [0, 11, 0], spread: 1.8, life: 1, size: 0.1, color: '#ffb45a', power: 11, weight: 12 }, Math.round(36 * many));
    };
    const stop = net.onView((raw) => {
      const v = raw as BasketView;
      time.push(v);
      if (!men.length) {
        men = v.p.map((_, i) => {
          const man = player(SHIRTS[v.team[i]!]!, SKIN[i % SKIN.length]!, i, paintOf(i));
          putGlow(man.g, i, 3.4, 1.1);
          if (i !== v.me) { const l = label(v.nicks[i]!); l.position.y = 2.7; l.scale.multiplyScalar(0.62); man.g.add(l); }
          scene.add(man.g);
          return man;
        });
        if (v.powers) extras = powerView(stage, v.nicks.length, 0.72);
        setPlaying(v.me >= 0);
      }
      const now = performance.now();
      const mine = v.me >= 0 ? v.team[v.me]! : null;
      if (before) {
        const [bx, bz, by] = v.ball;
        const news = powerNews(before.powers, v.powers, v.me);
        if (news) cry = { text: news, until: now + 1300 };
        if (v.slap && v.slap[0] !== before.slap?.[0]) {
          const [px, pz, pa] = v.p[v.slap[1]]!;
          men[v.slap[1]]?.release('pass'); sound.tone(700, 260, 0.12, 'triangle', v.slap[1] === v.me ? 0.16 : 0.05);
          sparks.puff({ kind: 'spark', at: [px + Math.sin(pa) * 0.7, 1.2, pz + Math.cos(pa) * 0.7], spread: 2, life: 0.35, size: 0.07, color: '#ffe14d', power: 6 }, 12);
        }
        if (v.thrown > before.thrown && before.own >= 0) {
          const move = before.p[before.own]![5];
          men[before.own]?.release(move === 1 || move === 2 ? 'shot' : 'pass');
          trail = paintOf(before.own)?.trail ?? 0xffb347;
          sound.tone(move ? 420 : 300, move ? 620 : 210, 0.09, 'sine', 0.12);
        }
        if (v.rim > before.rim) { sound.tone(540, 470, 0.16, 'triangle', 0.16); sound.tone(1240, 1100, 0.1, 'sine', 0.05); sparks.puff({ kind: 'spark', at: [bx, by, bz], spread: 1.6, life: 0.25, size: 0.05, color: '#ffd9a0', power: 5, weight: 5 }, 6); }
        if (v.call && v.call[0] !== before.call?.[0]) {
          const [, what, who] = v.call;
          calledAt = now;
          const team = v.score[0] > before.score[0] ? 0 : v.score[1] > before.score[1] ? 1 : null;
          if (team !== null) {
            celebrate(team, what);
            party[team] = now + (what === 'two' ? 1500 : 2600);
            if (what === 'dunk') { punch = 1; sound.tone(150, 45, 0.35, 'sawtooth', 0.14); }
            // The net.
            for (let i = 0; i < 4; i++) sound.tone(1700 + i * 300, 700, 0.09, 'triangle', 0.03, i * 0.018);
            if (mine === null || team === mine) { if (what === 'two') sound.good(); else sound.win(); } else sound.bad();
          } else if (what === 'clock') sound.tone(330, 320, 0.5, 'square', 0.05);
          else {
            sound.tone(240, 120, 0.12, 'square', 0.07);
            sparks.puff({ kind: 'spark', at: [bx, by, bz], spread: 2.6, life: 0.35, size: 0.06, color: '#ffffff', power: 5 }, Math.round(16 * many));
            if (who === v.me) sound.tone(620, 930, 0.14, 'triangle', 0.14, 0.05);
          }
        }
        if (v.phase !== before.phase && (v.phase === 'play' || v.phase === 'end')) sound.tone(v.phase === 'end' ? 340 : 2100, v.phase === 'end' ? 320 : 2000, v.phase === 'end' ? 0.9 : 0.3, 'square', 0.05);
      }
      before = v;
      const s = v.leftMs / 1000;
      const [n, what, who] = v.call && now - calledAt < CALL_MS ? v.call : [0, null, -1];
      const next: Hud = {
        cry: now < cry.until ? cry.text : '', power: v.powers ? v.powers.mine : null,
        score: v.score, time: `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`, hurry: s <= 15, clock: v.phase === 'play' && v.own >= 0 && v.clock <= 8 ? v.clock : -1, n,
        big: what ? CALLS[what] : v.phase === 'ready' ? (v.golden ? '¡Canasta de oro!' : '¡Prepárense!') : v.phase === 'end' ? '¡Final!' : '', who: what && who >= 0 ? (who === v.me ? '¡Fuiste tú!' : v.nicks[who]!) : '',
        note: v.golden ? 'Canasta de oro: quien anote gana' : v.phase !== 'ready' ? '' : mine === null ? 'Estás mirando esta partida' : `Eres del equipo ${mine === 0 ? 'verde. Atacas a la derecha →' : 'rojo. ← Atacas a la izquierda'}`,
      };
      const text = JSON.stringify(next);
      if (text !== shown) { shown = text; setHud(next); }
    });

    const keys = watchKeys();
    let sent = '';
    let sentAt = 0;
    const held = { shoot: false, pass: false, power: false, attack: false };
    /** The bar runs here, from the moment the button goes down, so that it does not wait for the server; the server measures the same time. */
    let bar: { at: number; half: number; feet: boolean } | null = null;
    let judged: { at: number; filled: number; half: number; result: 'good' | 'bad'; text: string } | null = null;
    const judge = (now: number, filled: number, half: number) => {
      const good = Math.abs(filled - GREEN) <= half;
      judged = { at: now, filled, half, result: good ? 'good' : 'bad', text: good ? '¡Perfecto!' : filled < GREEN ? 'Muy pronto' : 'Muy tarde' };
      if (good) sound.tone(880, 1320, 0.12, 'triangle', 0.1);
      bar = null;
    };
    const talk = (now: number) => {
      const v = time.last;
      if (!v || v.me < 0) return;
      const stick = input.current;
      const kx = (keys.any('ArrowRight', 'KeyD') ? 1 : 0) - (keys.any('ArrowLeft', 'KeyA') ? 1 : 0);
      const kz = (keys.any('ArrowDown', 'KeyS') ? 1 : 0) - (keys.any('ArrowUp', 'KeyW') ? 1 : 0);
      const shoot = keys.any('Space', 'KeyX') || stick.shoot;
      const pass = keys.any('KeyE', 'KeyC', 'ShiftLeft', 'ShiftRight') || stick.pass;
      const power = keys.any('KeyF') || stick.power;
      const attack = keys.any('KeyQ') || stick.attack;
      const a: BasketAct = { ...(power && !held.power && { power: true }), ...(attack && !held.attack && { attack: true }), x: Math.round((kx || stick.x) * 50) / 50, z: Math.round((kz || stick.z) * 50) / 50, shoot, ...(pass && !held.pass && { pass: true }) };
      const press = a.pass || a.power || a.attack;
      const changed = shoot !== held.shoot || press;
      const [x, z, , , h] = v.p[v.me]!;
      const far = toHoop(v.team[v.me]!, x, z);
      const has = v.phase === 'play' && v.own === v.me;
      if (shoot && !held.shoot && has && far > ((v.powers?.on[v.me] ?? 0) & LEAP ? LEAP_FROM : CLOSE) && h === 0) bar = { at: now, half: greenHalf(far), feet: false };
      // It began on catching the ball with the button already down.
      if (shoot && !bar && has && v.charge >= 0 && v.charge < 0.5 && held.shoot && !(judged && now - judged.at < 500)) bar = { at: now - v.charge * CHARGE * 1000, half: greenHalf(far), feet: true };
      if (bar) {
        const filled = (now - bar.at) / 1000 / CHARGE;
        if (v.charge >= 0) bar.feet = true;
        if (!shoot) { if (filled < FEINT) bar = null; else judge(now, filled, bar.half); }
        else if (filled > 1.15) judge(now, 1, bar.half);
        // The ball was lost, or the server did not agree.
        else if (v.charge < 0 && (bar.feet || now - bar.at > 450)) bar = null;
      }
      const text = JSON.stringify(a);
      if (text !== sent && (changed || now - sentAt >= SEND_MS) && net.act(a)) { sent = press ? '' : text; sentAt = now; Object.assign(held, { shoot, pass, power, attack }); } else if (!changed) Object.assign(held, { pass, power, attack });
    };
    const hurry = () => talk(performance.now());
    soon.current = hurry;
    // After `watchKeys`, which was there first.
    addEventListener('keydown', hurry); addEventListener('keyup', hurry);
    const spot = new THREE.Vector3();
    /** Next to the person, where they are already looking. */
    const drawBar = (now: number) => {
      const [box, word] = [meter.current, verdict.current];
      if (!box || !word) return;
      const v = time.last;
      const me = v ? men[v.me] : undefined;
      if (judged && now - judged.at > 750) judged = null;
      const live = bar ?? judged;
      box.style.visibility = live && me ? 'visible' : 'hidden'; word.style.visibility = judged && me ? 'visible' : 'hidden';
      if (!live || !me) return;
      const { clientWidth: w, clientHeight: hh } = host.current!;
      spot.set(me.g.position.x, me.g.position.y + 1.5, me.g.position.z).project(camera);
      const [x, y] = [(spot.x * 0.5 + 0.5) * w, (0.5 - spot.y * 0.5) * hh];
      const px = Math.max(8, Math.min(w - 30, x + (x > w - 90 ? -62 : 40)));
      box.style.transform = `translate(${px}px, ${y - 60}px)`;
      const filled = Math.min(1, bar ? (now - bar.at) / 1000 / CHARGE : judged!.filled);
      const [zone, level, line] = box.children as unknown as [HTMLElement, HTMLElement, HTMLElement];
      zone.style.bottom = `${(GREEN - live.half) * 100}%`; zone.style.height = `${live.half * 200}%`;
      level.style.transform = `scaleY(${filled})`; line.style.bottom = `${filled * 100}%`;
      if (judged && !bar) { box.dataset.result = word.dataset.result = judged.result; if (word.textContent !== judged.text) word.textContent = judged.text; word.style.transform = `translate(${Math.max(6, Math.min(w - 120, px - 40))}px, ${y - 96}px)`; } else delete box.dataset.result;
    };

    const eye = new THREE.Vector3(0, 8, 21);
    const look = new THREE.Vector3(0, 1.5, 0);
    const [old, spin, shot, far, aim, free] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
    let [opening, carried, holder, begun] = [1, 0, -1, false];
    stage.loop((dt, now) => {
      talk(performance.now());
      const s = time.sample();
      if (!s) return;
      const { a, b, k } = s;
      // For the overtime everyone goes back to their place at once.
      const jump = a.phase !== b.phase && b.phase === 'ready';
      const f = jump ? 1 : k;
      const f1 = Math.min(1, f);
      const over = b.phase === 'end' || b.phase === 'over';
      const winner = over && b.score[0] !== b.score[1] ? (b.score[0] > b.score[1] ? 0 : 1) : -1;
      for (const [i, man] of men.entries()) {
        const [p, q] = [a.p[i]!, b.p[i]!];
        const h = Math.max(0, mix(p[4], q[4], f1));
        man.g.position.set(mix(p[0], q[0], f), h, mix(p[1], q[1], f));
        man.g.rotation.y = mixAngle(p[2], q[2], f1);
        const v = b.phase === 'ready' ? 0 : mix(p[3], q[3], f1);
        const has = b.own === i;
        const near = Math.hypot(b.ball[0] - q[0], b.ball[1] - q[1]);
        const team = b.team[i]!;
        const defends = b.own >= 0 && b.team[b.own] !== team;
        man.move({ speed: v, h, move: q[5], has, guard: b.phase === 'play' && defends ? THREE.MathUtils.smoothstep(6 - near, 0, 3) * (1 - Math.min(1, v / 5) * 0.6) : 0, cheer: !has && (winner === team || (b.phase === 'play' && now < party[team]! - 900 && b.own < 0)), sad: winner >= 0 && winner !== team, now, dt, ballX: b.ball[0], ballZ: b.ball[1] });
        // Dust of the shoes on stopping, and on landing.
        const landed = p[4] > 0.05 && q[4] <= 0.05;
        if (h < 0.05 && ((v > 5 && Math.random() < dt * 5) || (landed && Math.random() < 0.5))) sparks.puff({ kind: 'smoke', at: [man.g.position.x, 0.12, man.g.position.z], go: [0, 0.5, 0], spread: landed ? 0.9 : 0.4, life: 0.55, size: 0.26, grow: 2.6, color: '#e8cfa4', alpha: 0.22, drag: 1.5 }, landed ? 4 : 1);
      }
      extras?.frame(b.powers, (i) => men[i]?.g.position, now, dt);
      place.move(dt, now);

      old.copy(ball.position);
      free.set(mix(a.ball[0], b.ball[0], f), Math.max(BALL_R, mix(a.ball[2], b.ball[2], f)), mix(a.ball[1], b.ball[1], f));
      const man = men[b.own];
      if (holder !== b.own) { if (b.own >= 0) carried = 0; holder = b.own; }
      carried = man ? Math.min(1, carried + dt * 9) : Math.max(0, carried - dt * 14);
      if (man && b.phase !== 'ready') {
        // The hand and the ball are drawn together here: the server only knows who has it.
        const [sin, cos] = [Math.sin(man.g.rotation.y), Math.cos(man.g.rotation.y)];
        const { x, y, z, bounced } = man.hold;
        spot.set(man.g.position.x + x * cos + z * sin, man.g.position.y + y, man.g.position.z - x * sin + z * cos);
        if (carried >= 1) ball.position.copy(spot); else ball.position.lerp(spot, Math.min(1, carried * carried + 0.25));
        if (bounced && b.p[b.own]![5] === 0 && b.phase === 'play') { sound.tone(118, 62, 0.09, 'sine', b.own === b.me ? 0.24 : 0.13); if (stage.quality.tier !== 'low') sparks.puff({ kind: 'smoke', at: [ball.position.x, 0.12, ball.position.z], go: [0, 0.3, 0], spread: 0.35, life: 0.4, size: 0.16, grow: 2.2, color: '#e8cfa4', alpha: 0.18 }, 1); }
      } else if (carried > 0 && !jump) ball.position.lerp(free, 1 - carried * 0.6); else ball.position.copy(free);
      // A loose ball that touches the ground.
      if (!man && a.ball[2] < b.ball[2] - 0.02 && a.ball[2] < 0.42 && old.y > ball.position.y && b.phase === 'play') sound.tone(110, 60, 0.1, 'sine', 0.16);
      const gone = jump ? 0 : old.distanceTo(ball.position);
      spin.set(ball.position.z - old.z, 0, old.x - ball.position.x);
      if (gone > 0.001 && spin.lengthSq() > 1e-8) ball.rotateOnWorldAxis(spin.normalize(), man ? gone * 1.2 : -dt * 9);
      shade.position.x = ball.position.x; shade.position.z = ball.position.z; shade.scale.setScalar(1 + Math.max(0, ball.position.y - BALL_R) * 0.22);
      const quick = gone / Math.max(dt, 0.001);
      if (!man && quick > 5 && b.phase === 'play') sparks.puff({ kind: 'spark', at: ball.position.toArray(), life: 0.3, size: 0.16, color: trail, power: 2.2, spread: 0.15 }, 1);

      const mine = men[b.me];
      ring.visible = !!mine;
      if (mine) { ring.position.x = mine.g.position.x; ring.position.z = mine.g.position.z; }
      ring.scale.setScalar(1 + Math.sin(now / 260) * 0.05);
      for (const t of [0, 1] as const) { const want = winner === t || now < party[t]! ? 1 : 0.14; const key = t === 0 ? 'x' : 'y'; place.joy[key] += (want - place.joy[key]) * Math.min(1, dt * 3); }

      // On a narrow screen the camera goes closer, follows the ball more, and looks a little toward the ring that is attacked.
      const wide = Math.min(1, camera.aspect / 1.75);
      punch = Math.max(0, punch - dt * 1.6);
      camera.fov = 36 + (1 - wide) * 26 - (CALM ? 0 : Math.sin(punch * Math.PI) * 3);
      camera.updateProjectionMatrix();
      const attack = b.own >= 0 ? (b.team[b.own] === 0 ? 1 : -1) : 0;
      const focus = (mine ? mix(ball.position.x, mine.g.position.x, mix(0.55, 0.3, wide)) : ball.position.x) + attack * mix(1.8, 1, wide);
      const limit = mix(COURT.x - 3, 5.6, wide);
      const x = Math.max(-limit, Math.min(limit, focus * mix(1, 0.8, wide)));
      const ease = begun ? 1 - Math.exp(-3.2 * dt) : 1;
      begun = true;
      eye.lerp(far.set(x, mix(7.6, 8.4, wide), mix(17, 21.5, wide)), ease);
      look.lerp(far.set(x, mix(1.7, 2.5, wide), (mine ? mine.g.position.z : ball.position.z) * 0.1 - 0.4), ease);
      camera.position.copy(eye); shot.copy(look);
      // It opens low over the water, with the sun behind the court. Never while the ball is in play.
      const first = b.phase === 'ready' && !b.golden;
      opening = CALM ? 0 : first ? Math.max(0, opening - dt / 2.7) : Math.max(0, opening - dt * 2);
      const intro = THREE.MathUtils.smoothstep(opening, 0, 1);
      if (intro > 0) { camera.position.lerp(far.set(17 + opening * 8, 0.6, 27), intro); shot.lerp(aim.set(-4, 2.6, -6), intro); }
      camera.lookAt(shot);
      camera.updateMatrixWorld();
      drawBar(performance.now());
    }, () => setShow('ready'));
    return () => { stop(); keys.stop(); removeEventListener('keydown', hurry); removeEventListener('keyup', hurry); soon.current = () => { /* closed */ }; stage.dispose(); };
  }, [again]);

  const pads = <PowerPads power={hud?.power ?? null} attack="Robar" onPower={(d) => { input.current.power = d; soon.current(); }} onAttack={(d) => { input.current.attack = d; soon.current(); }} />;
  return (
    <div className="arena" ref={host}>
      <Veil show={show} />
      <div className="meter" ref={meter} aria-hidden="true"><u /><b /><i /></div>
      <span className="verdict" ref={verdict} aria-hidden="true" />
      {hud && (
        <>
          <div className="scoreboard" role="status"><b data-team="0">{hud.score[0]}</b><span data-hurry={hud.hurry || undefined}>{hud.time}</span>{hud.clock >= 0 && <em className="shotclock" data-hurry={hud.clock <= 4 || undefined} aria-label="Segundos para tirar">{hud.clock}</em>}<b data-team="1">{hud.score[1]}</b></div>
          {hud.note && <p className="hint">{hud.note}</p>}
          {hud.big && <strong className="shoutout called" key={`${hud.n}${hud.big}`}>{hud.big}{hud.who && <small>{hud.who}</small>}</strong>}
          {hud.cry && !hud.big && <strong className="shoutout cry" key={hud.cry}>{hud.cry}</strong>}
          {!TOUCH && playing && pads}
        </>
      )}
      {TOUCH && playing && (
        <>
          <Stick on={(x, z) => { input.current.x = x; input.current.z = z; }} />
          <div className="pads right four">
            {pads}
            <Hold label="Pasar" on={(d) => { input.current.pass = d; soon.current(); }}>Pasar</Hold>
            <Hold label="Tirar" className="main" on={(d) => { input.current.shoot = d; soon.current(); }}>Tirar</Hold>
          </div>
        </>
      )}
    </div>
  );
}
