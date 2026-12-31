import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { BALL_R, FIELD, SEND_EVERY, STEP, type GolAct, type GolView } from '../../shared/arcade/gol.ts';
import { net } from './net.ts';
import { createStage, label, mix, mixAngle, paint, part, Timeline, watchKeys } from './scene.ts';
import { sound } from './sound.ts';
import { Hold, Stick, TOUCH } from './touch.tsx';

const SHIRTS = [0x12a566, 0xd93a34];
const KEEPERS = [0xf2c230, 0x3f7de0];
const SKIN = [0x8d5a3b, 0xc68a5e, 0xe0ac84, 0xa56c47];
/** The stick is sent this often, and at once when a button is pressed. */
const SEND_MS = 50;

function pitch(): THREE.Group {
  const g = new THREE.Group();
  const canvas = document.createElement('canvas');
  const [w, h] = [(FIELD.x + 3) * 2, (FIELD.z + 2) * 2];
  const k = 24;
  [canvas.width, canvas.height] = [w * k, h * k];
  const c = canvas.getContext('2d')!;
  for (let i = 0; i < 16; i++) { c.fillStyle = i % 2 ? '#3f9a45' : '#48a84e'; c.fillRect((i * canvas.width) / 16, 0, canvas.width / 16 + 1, canvas.height); }
  c.translate(canvas.width / 2, canvas.height / 2); c.scale(k, k);
  c.strokeStyle = '#f4fff4'; c.lineWidth = 0.16;
  c.strokeRect(-FIELD.x, -FIELD.z, FIELD.x * 2, FIELD.z * 2);
  c.beginPath(); c.moveTo(0, -FIELD.z); c.lineTo(0, FIELD.z); c.stroke();
  c.beginPath(); c.arc(0, 0, 3.4, 0, 7); c.stroke();
  for (const s of [-1, 1]) c.strokeRect(s > 0 ? FIELD.x - 5 : -FIELD.x, -6, 5, 12);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 8;
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshStandardMaterial({ map, roughness: 1 }));
  ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true;
  const around = new THREE.Mesh(new THREE.PlaneGeometry(160, 120), paint(0x2f6e4a));
  around.rotation.x = -Math.PI / 2; around.position.y = -0.03;
  g.add(ground, around);
  const board = paint(0xf4f5f7);
  const colors = [0x0f7b4c, 0xf0b429, 0xd93a34, 0x2e6bd0].map((c) => paint(c));
  for (const s of [-1, 1]) {
    // The near side stays low, so that it does not cover the field.
    const tall = s < 0 ? 1 : 0.45;
    for (let i = 0; i < 14; i++) g.add(part(new THREE.BoxGeometry(3, tall, 0.2), colors[i % 4]!, -FIELD.x + 1.5 + i * 3, tall / 2, s * (FIELD.z + 0.25)));
    for (const z of [-1, 1]) g.add(part(new THREE.BoxGeometry(0.2, 1, FIELD.z - FIELD.goal), board, s * (FIELD.x + 0.25), 0.5, (z * (FIELD.z + FIELD.goal)) / 2));
    const post = new THREE.CylinderGeometry(0.12, 0.12, 2.4);
    for (const z of [-1, 1]) g.add(part(post, board, s * FIELD.x, 1.2, z * FIELD.goal));
    const bar = part(new THREE.CylinderGeometry(0.12, 0.12, FIELD.goal * 2), board, s * FIELD.x, 2.4, 0);
    bar.rotation.x = Math.PI / 2;
    const net3 = new THREE.Mesh(new THREE.BoxGeometry(FIELD.deep, 2.4, FIELD.goal * 2, 6, 6, 16), new THREE.MeshBasicMaterial({ color: 0xffffff, wireframe: true, transparent: true, opacity: 0.35 }));
    net3.position.set(s * (FIELD.x + FIELD.deep / 2), 1.2, 0);
    g.add(bar, net3);
  }
  // The stands, with people made of one shape.
  const steps = paint(0x5b6470);
  for (let r = 0; r < 5; r++) g.add(part(new THREE.BoxGeometry(50, 1 + r, 1.6), steps, 0, (1 + r) / 2, -FIELD.z - 3 - r * 1.6));
  const crowd = new THREE.InstancedMesh(new THREE.CapsuleGeometry(0.32, 0.5, 3, 8), new THREE.MeshStandardMaterial({ roughness: 1 }), 260);
  const spot = new THREE.Matrix4();
  for (let i = 0; i < 260; i++) { const r = i % 5; spot.setPosition(-24 + Math.random() * 48, 1.6 + r, -FIELD.z - 3 - r * 1.6); crowd.setMatrixAt(i, spot); crowd.setColorAt(i, new THREE.Color([0x12a566, 0xd93a34, 0xf4f5f7, 0xf0b429, 0x2e6bd0][Math.floor(Math.random() * 5)]!)); }
  crowd.name = 'crowd';
  g.add(crowd);
  return g;
}

function footballer(shirt: number, skin: number) {
  const g = new THREE.Group();
  const [cloth, body, dark] = [paint(shirt), paint(skin), paint(0x1c2026)];
  g.add(part(new THREE.CapsuleGeometry(0.42, 0.5, 4, 12), cloth, 0, 1.25, 0), part(new THREE.SphereGeometry(0.34, 16, 12), body, 0, 2.08, 0), part(new THREE.SphereGeometry(0.36, 16, 8, 0, 7, 0, 1.35), dark, 0, 2.13, -0.04));
  const legs = [-1, 1].map((s) => {
    const leg = new THREE.Group();
    leg.position.set(s * 0.2, 0.85, 0);
    leg.add(part(new THREE.CylinderGeometry(0.15, 0.12, 0.8), body, 0, -0.4, 0), part(new THREE.BoxGeometry(0.22, 0.16, 0.42), dark, 0, -0.77, 0.08));
    g.add(leg);
    return leg;
  });
  const arms = [-1, 1].map((s) => { const arm = new THREE.Group(); arm.position.set(s * 0.5, 1.65, 0); arm.add(part(new THREE.CylinderGeometry(0.1, 0.09, 0.7), body, 0, -0.3, 0)); g.add(arm); return arm; });
  return { g, legs, arms, run: 0 };
}

interface Hud { score: [number, number]; time: string; hurry: boolean; big: string; note: string }

export default function Gol() {
  const host = useRef<HTMLDivElement>(null);
  const input = useRef({ x: 0, z: 0, shoot: false, pass: false });
  const [hud, setHud] = useState<Hud | null>(null);
  const [playing, setPlaying] = useState(false);

  useEffect(() => {
    const stage = createStage(host.current!, { sky: 0x9fd4f2, far: 160, shadows: true });
    const { scene, camera, sun } = stage;
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    Object.assign(sun.shadow.camera, { left: -26, right: 26, top: 20, bottom: -20, far: 90 });
    const field = pitch();
    scene.add(field);
    const crowd = field.getObjectByName('crowd')!;
    const canvas = document.createElement('canvas');
    [canvas.width, canvas.height] = [128, 64];
    const c = canvas.getContext('2d')!;
    c.fillStyle = '#fff'; c.fillRect(0, 0, 128, 64); c.fillStyle = '#20242b';
    for (let y = 0; y < 3; y++) for (let x = 0; x < 6; x++) { c.beginPath(); c.arc(x * 21.3 + (y % 2) * 10.6 + 5, 12 + y * 20, 5.5, 0, 7); c.fill(); }
    const ball = part(new THREE.SphereGeometry(BALL_R, 20, 14), new THREE.MeshStandardMaterial({ map: new THREE.CanvasTexture(canvas), roughness: 0.5 }));
    scene.add(ball);
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.85, 1.08, 32), new THREE.MeshBasicMaterial({ color: 0xffffff }));
    ring.rotation.x = -Math.PI / 2; ring.position.y = 0.03; ring.visible = false;
    scene.add(ring);

    const time = new Timeline<GolView>(STEP * SEND_EVERY * 1000);
    let men: ReturnType<typeof footballer>[] = [];
    let shown = '';
    let before: GolView | null = null;
    const stop = net.onView((raw) => {
      const v = raw as GolView;
      time.push(v);
      if (!men.length) {
        men = v.p.map((_, i) => {
          const keeper = i >= v.nicks.length;
          const man = footballer(keeper ? KEEPERS[v.team[i]!]! : SHIRTS[v.team[i]!]!, SKIN[i % SKIN.length]!);
          if (!keeper && i !== v.me) { const l = label(v.nicks[i]!); l.position.y = 3.05; man.g.add(l); }
          scene.add(man.g);
          return man;
        });
        setPlaying(v.me >= 0);
      }
      if (before) {
        if (v.kicks > before.kicks) sound.tone(170, 70, 0.12, 'sine', 0.4);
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
    const old = new THREE.Vector3();
    stage.loop((dt, now) => {
      talk(now);
      const s = time.sample();
      if (!s) return;
      const { a, b, k } = s;
      // After a goal everyone goes back to their place at once.
      const jump = a.phase !== b.phase && b.phase === 'ready';
      const f = jump ? 1 : k;
      for (const [i, man] of men.entries()) {
        const [p, q] = [a.p[i]!, b.p[i]!];
        man.g.position.set(mix(p[0], q[0], f), 0, mix(p[1], q[1], f));
        man.g.rotation.y = mixAngle(p[2], q[2], Math.min(1, f));
        man.run += q[3] * dt * 1.7;
        const swing = Math.sin(man.run) * Math.min(0.9, q[3] / 8);
        man.legs[0]!.rotation.x = swing; man.legs[1]!.rotation.x = -swing;
        const cheer = b.phase === 'goal' && b.scorer === i;
        man.arms[0]!.rotation.x = cheer ? Math.PI : -swing; man.arms[1]!.rotation.x = cheer ? Math.PI : swing;
        man.g.position.y = cheer ? Math.abs(Math.sin(now / 130)) * 0.6 : 0;
      }
      old.copy(ball.position);
      ball.position.set(mix(a.ball[0], b.ball[0], f), mix(a.ball[2], b.ball[2], f), mix(a.ball[1], b.ball[1], f));
      ball.rotateOnWorldAxis(new THREE.Vector3(ball.position.z - old.z, 0, old.x - ball.position.x).normalize(), jump ? 0 : Math.hypot(ball.position.x - old.x, ball.position.z - old.z) / BALL_R);
      const mine = men[b.me];
      ring.visible = !!mine;
      if (mine) { ring.position.x = mine.g.position.x; ring.position.z = mine.g.position.z; }
      crowd.position.y = b.phase === 'goal' ? Math.abs(Math.sin(now / 160)) * 0.4 : 0;
      // On a narrow screen the camera goes closer and follows the ball more.
      const wide = Math.min(1, camera.aspect / 1.7);
      camera.fov = 42 + (1 - wide) * 22;
      camera.updateProjectionMatrix();
      const focus = mine ? mix(ball.position.x, mine.g.position.x, 0.35) : ball.position.x;
      const limit = mix(17, 7, wide);
      const x = Math.max(-limit, Math.min(limit, focus * mix(1, 0.75, wide)));
      eye.lerp(new THREE.Vector3(x, mix(17, 20, wide), mix(21, 24, wide)), 1 - Math.exp(-3.5 * dt));
      look.lerp(new THREE.Vector3(x, 0, 1.5 + ball.position.z * 0.12), 1 - Math.exp(-3.5 * dt));
      camera.position.copy(eye); camera.lookAt(look);
    });
    return () => { stop(); keys.stop(); stage.dispose(); };
  }, []);

  return (
    <div className="arena" ref={host}>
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
