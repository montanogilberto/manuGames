import { lazy, Suspense, useEffect, useRef, useState, type ReactNode } from 'react';
import { SETTINGS, type ArcadeId, type RoomView } from '../../shared/arcade/protocol.ts';
import { EFFECTS } from '../../shared/arcade/effects.ts';
import { lookOf, stageOf } from '../../shared/arcade/progress.ts';
import { useCoins } from '../coins.ts';
import { Prize } from '../CoinCount.tsx';
import { GAMES } from '../games.ts';
import { Icon } from '../Icon.tsx';
import { Avatar } from '../LobbyPage.tsx';
import { QrCode } from '../QrCode.tsx';
import { CHOICES, choiceOf, choose, type Choice } from './gfx/quality.ts';
import { net, useNet } from './net.ts';
import { NewsList, ProgressPanel } from './Progress.tsx';
import { sound } from './sound.ts';

const SCREENS = {
  kartgmo: lazy(() => import('./Kart.tsx')),
  golgmo: lazy(() => import('./Gol.tsx')),
  basketgmo: lazy(() => import('./Basket.tsx')),
  avionesgmo: lazy(() => import('./Aviones.tsx')),
  pajarosgmo: lazy(() => import('./Pajaros.tsx')),
  bicigmo: lazy(() => import('./Bici.tsx')),
  motogmo: lazy(() => import('./Moto.tsx')),
  patinetagmo: lazy(() => import('./Patineta.tsx')),
  robogmo: lazy(() => import('./Robo.tsx')),
  bloquesgmo: lazy(() => import('./Bloques.tsx')),
  mesagmo: lazy(() => import('./Mesa.tsx')),
};
const NAMES: Record<ArcadeId, string> = { kartgmo: 'kartGMO', golgmo: 'golGMO', basketgmo: 'basketGMO', avionesgmo: 'avionesGMO', pajarosgmo: 'pajarosGMO', bicigmo: 'biciGMO', motogmo: 'motoGMO', patinetagmo: 'patinetaGMO', robogmo: 'roboGMO', bloquesgmo: 'bloquesGMO', mesagmo: 'mesaGMO' };
const touch = matchMedia('(pointer: coarse)').matches;
const HELP: Record<ArcadeId, () => string[]> = {
  kartgmo: () => touch
    ? ['El kart acelera solo. Da vuelta con los botones de la izquierda.', 'Mantén Derrapar en una curva y suelta para salir con turbo.', 'Pasa por las cajas y toca el objeto para usarlo: escudo, rayo, pastel volador, globo de agua, súper velocidad y más.']
    : ['Flechas o WASD para manejar.', 'Mantén Espacio en una curva para derrapar; al soltar sales con turbo.', 'Pasa por las cajas y usa el objeto con E o Mayús: escudo, rayo, pastel volador, globo de agua, súper velocidad y más.'],
  golgmo: () => touch
    ? ['Muévete con el dedo en la mitad izquierda de la pantalla.', 'Tirar apunta a la portería si la tienes enfrente. Mantenlo para cargar un tiro más fuerte.', 'Pasar busca a tu equipo; mantenlo para un pase alto.', 'Barrida le quita el balón al rival que tengas cerca.', 'Junta las burbujas de colores y toca Poder: súper tiro, súper pase, rayo o hielo.', 'Con árbitro, barrerte por detrás o sin el balón es falta, y dentro del área es penal. Con dos amarillas sales 15 segundos.', 'Con lluvia el balón patina, los charcos lo frenan y cuesta más girar.']
    : ['Flechas o WASD para moverte.', 'Espacio para tirar y E para pasar. Mantén la tecla para un tiro más fuerte o un pase alto.', 'Q para barrerte y quitar el balón.', 'Junta las burbujas de colores y usa el poder con F: súper tiro, súper pase, rayo o hielo.', 'Con árbitro, barrerte por detrás o sin el balón es falta, y dentro del área es penal. Con dos amarillas sales 15 segundos.', 'Con lluvia el balón patina, los charcos lo frenan y cuesta más girar.'],
  basketgmo: () => touch
    ? ['Muévete con el dedo en la mitad izquierda de la pantalla.', 'Mantén Tirar y suelta cuando la barra esté en verde. De lejos vale 3.', 'Sin el balón, Tirar salta a bloquear y Robar le quita el balón a quien tengas cerca.', 'Junta las burbujas de colores y toca Poder: súper tiro, súper salto, rayo o hielo.']
    : ['Flechas o WASD para moverte.', 'Mantén Espacio para tirar y suelta en verde; E para pasar. De lejos vale 3.', 'Sin el balón, Espacio salta a bloquear y Q le quita el balón a quien tengas cerca.', 'Junta las burbujas de colores y usa el poder con F: súper tiro, súper salto, rayo o hielo.'],
  avionesgmo: () => touch
    ? ['El avión avanza solo. Dirígelo con el dedo en la mitad izquierda.', 'Turbo gasta la carga, que se llena al cruzar aros.', 'Pintura le quita velocidad a quien le atines.']
    : ['Flechas o WASD: izquierda y derecha giran; arriba y abajo suben y bajan.', 'Espacio para el turbo, que se llena al cruzar aros.', 'E o Mayús lanza pintura: le quita velocidad a quien le atines.'],
  pajarosgmo: () => touch
    ? ['Planea con el dedo en la mitad izquierda. Bajar da velocidad.', 'Aletear te sube y te cansa; descansa planeando o busca las corrientes de aire.', 'Pesca al ras del mar y lleva los peces a tu nido. Toca a un rival para quitarle los suyos.']
    : ['Flechas o WASD para planear. Bajar da velocidad.', 'Espacio aletea: te sube y te cansa. Descansa planeando o busca las corrientes de aire.', 'Pesca al ras del mar y lleva los peces a tu nido. Toca a un rival para quitarle los suyos.'],
  bicigmo: () => touch
    ? ['Dirígela con los botones de la izquierda. Pedalea sola.', 'Correr gasta energía, que vuelve al soltar. Detrás de otra bici te cansas menos.', 'Frena antes de las curvas cerradas y salta en las rampas.']
    : ['Flechas o WASD para manejar.', 'Espacio para correr: gasta energía, que vuelve al soltar. Detrás de otra bici te cansas menos.', 'Frena antes de las curvas cerradas y salta en las rampas.'],
  motogmo: () => touch
    ? ['La moto acelera sola. Dirígela con los botones de la izquierda.', 'Turbo gasta la carga, que se llena con las piruetas.', 'En el aire, mantén Frenar para dar la vuelta. Cae derecho o te caes.']
    : ['Flechas o WASD para manejar.', 'Espacio para el turbo, que se llena con las piruetas.', 'En el aire, mantén abajo para dar la vuelta. Cae derecho o te caes.'],
  patinetagmo: () => touch
    ? ['Dirígela con el dedo en la mitad izquierda.', 'Saltar te sube a los tubos; Truco gira la tabla en el aire.', 'Junta trucos sin caerte para multiplicar los puntos.', 'Empujar tira a quien tengas cerca. Junta las burbujas de colores y toca Poder.']
    : ['Flechas o WASD para patinar.', 'Espacio para saltar y subirte a los tubos; E para girar la tabla en el aire.', 'Junta trucos sin caerte para multiplicar los puntos.', 'Q empuja a quien tengas cerca. Junta las burbujas de colores y usa el poder con F.'],
  robogmo: () => touch
    ? ['Muévete con el dedo en la mitad izquierda. Mantén Disparar: apunta solo al más cercano.', 'Esquivar te quita de en medio.', 'Pulso, cuando está cargado, empuja a todos los de cerca.', 'Los cristales dan súper disparo, armadura o hielo para las máquinas.']
    : ['WASD o flechas para moverte y el ratón para apuntar.', 'Clic o Espacio para disparar y Mayús para esquivar.', 'E lanza el pulso, cuando está cargado: empuja a todos los de cerca.', 'Los cristales dan súper disparo, armadura o hielo para las máquinas.'],
  bloquesgmo: () => ['Arrastra las piezas al tablero.', 'Las filas y columnas completas desaparecen. Varias a la vez valen mucho más.', 'Cada 5 líneas ganas un poder: bomba de color o piezas nuevas.', 'Todos reciben las mismas piezas. Gana quien haga más puntos.'],
  mesagmo: () => [],
};
const TABLE_HELP: Record<string, string[]> = {
  loteria: ['Toca en tu tabla las cartas que se vayan cantando.', 'Cuando completes, toca ¡Lotería! antes que los demás.'],
  memorama: ['En tu turno, voltea dos cartas.', 'Si son par, te las quedas y sigues jugando.'],
  damas: ['Toca una ficha y luego la casilla a donde va.', 'Capturar es obligatorio. Las damas se mueven toda la diagonal.'],
};

function Busy({ on, text, children }: { on: boolean; text: string; children: ReactNode }) { return on ? <><span className="spinner" />{text}</> : children; }

/** Games open in their own tab when the menu keeps the person connected; then it is enough to close it. */
function exit() {
  net.leave();
  // The message needs a moment to go out.
  setTimeout(() => { window.close(); setTimeout(() => { location.href = '/'; }, 100); }, 60);
}

function TopBar({ game, children }: { game: ArcadeId; children?: ReactNode }) {
  const [quiet, setQuiet] = useState(sound.quiet());
  const [leaving, setLeaving] = useState(false);
  return (
    <header className="bar">
      <button className="plain small" type="button" disabled={leaving} aria-busy={leaving} onClick={() => { setLeaving(true); exit(); }}><Busy on={leaving} text="Saliendo…"><Icon name="back" />Salir</Busy></button>
      <strong>{NAMES[game]}</strong>
      {children}
      <button className="plain small" type="button" aria-pressed={!quiet} onClick={() => setQuiet(sound.toggle())}>{quiet ? 'Sin sonido' : 'Con sonido'}</button>
    </header>
  );
}

/** People of the group who have the menu open: one touch, and the invitation reaches them there. */
function Mates() {
  const mates = useNet((s) => s.mates);
  const doing = useNet((s) => s.doing);
  const inviting = useNet((s) => s.inviting);
  if (!mates) return <p className="note flat">Para invitar a tus amigos con un toque, conéctate en Amigos antes de abrir el juego.</p>;
  if (mates.length === 0) return <p className="note flat">Ahora no hay nadie más de tu grupo conectado.</p>;
  return (
    <ul className="people">{mates.map((p) => {
      const busy = doing === 'invite' && inviting === p.id;
      return (
        <li key={p.id}>
          <Avatar nick={p.nick} skin={p.skin} state={p.game ? 'playing' : 'online'} />
          <div><strong>{p.nick}</strong><span>{p.game ? `En ${GAMES.find((g) => g.id === p.game)?.name ?? 'un juego'}` : 'En el menú'}</span></div>
          <button className="play small" type="button" disabled={doing !== null || p.invited} aria-busy={busy} aria-label={`Invitar a ${p.nick}`} onClick={() => net.invite(p.id)}><Busy on={busy} text="Invitando…">{p.invited ? 'Invitado' : 'Invitar'}</Busy></button>
        </li>
      );
    })}</ul>
  );
}

function Invite({ room }: { room: RoomView }) {
  const some = useNet((s) => (s.mates?.length ?? 0) > 0);
  const host = room.players.find((p) => p.me)?.host ?? false;
  const doing = useNet((s) => s.doing);
  const [copied, setCopied] = useState('');
  const link = `${location.origin}/jugar/#${room.game}/${room.code}`;
  const copy = async () => { try { await navigator.clipboard.writeText(link); setCopied('Enlace copiado.'); } catch { setCopied('No se pudo copiar. Comparte el código a mano.'); } };
  return (
    <section>
      <h2>Invita a alguien</h2>
      {host && <Mates />}
      <div className="panel">
        <div className="field"><span>Código de la sala</span><strong className="code">{room.code}</strong></div>
        <div className="row">
          <a className="plain small" href={`https://wa.me/?text=${encodeURIComponent(`¡Vamos a jugar ${NAMES[room.game]}! Entra a mi sala: ${link}`)}`} target="_blank" rel="noopener noreferrer">WhatsApp</a>
          <button className="plain small" type="button" onClick={() => void copy()}>Copiar enlace</button>
        </div>
        <details key={String(some)} open={!some}><summary>Código QR</summary><QrCode text={link} label={`Código QR para entrar a la sala ${room.code}`} /></details>
        <p className="note flat" role="status">{copied || 'Compártelo solo con personas que conoces.'}</p>
        <button className="plain small" type="button" disabled={doing !== null} aria-busy={doing === 'create'} onClick={() => net.renew()}><Busy on={doing === 'create'} text="Creando…">Nueva sala</Busy></button>
        <p className="note flat">Sales de esta sala y abres otra con un código nuevo.</p>
      </div>
    </section>
  );
}

function Lobby({ room, warming }: { room: RoomView; warming: boolean }) {
  const doing = useNet((s) => s.doing);
  const error = useNet((s) => s.error);
  const host = room.players.find((p) => p.me)?.host ?? false;
  const settings = Object.entries(SETTINGS[room.game]).filter(([, s]) => !s.when || room.options[s.when[0]] === s.when[1]);
  const watching = room.players.length - room.max;
  const help = room.game === 'mesagmo' ? TABLE_HELP[room.options.play!]! : HELP[room.game]();
  return (
    <main className="waiting">
      <div className="setup">
        <section>
          <h2>Partida</h2>
          <div className="panel wide">
            {settings.map(([name, s]) => (
              <div className="field" key={name} role="group" aria-label={s.label}>
                <span>{s.label}</span>
                <div className="chips">{Object.entries(s.values).map(([value, text]) => (
                  <button type="button" key={value} aria-pressed={room.options[name] === value} disabled={!host || doing !== null} onClick={() => { /* The server does not answer when nothing changes. */ if (room.options[name] !== value) net.setOptions({ ...room.options, [name]: value }); }}>{text}</button>
                ))}</div>
              </div>
            ))}
            {error && <p className="problem" role="alert">{error}</p>}
            {warming && <p className="wait" role="status"><span className="spinner" />Preparando los gráficos. Si esperas, la partida abre más rápido.</p>}
            {room.missing && <p className="note flat">Falta alguien más. Invita a alguien o deja que juegue la computadora.</p>}
            {host
              ? <button className="play" type="button" disabled={doing !== null || room.missing !== null} aria-busy={doing === 'start'} onClick={() => net.start()}><Busy on={doing === 'start'} text="Empezando…"><Icon name="play" filled />Empezar</Busy></button>
              : <p className="wait" role="status"><span className="spinner" />Esperando a que {room.players.find((p) => p.host)?.nick} empiece…</p>}
          </div>
        </section>
        <section>
          <h2>Jugadores</h2>
          <ul className="people">{room.players.map((p, i) => (
            <li key={p.nick}><Avatar nick={p.nick} state={p.here ? 'online' : 'away'} /><div><strong>{p.nick}{p.me && ' (tú)'}</strong><span>{!p.here ? 'Se cortó su conexión' : i >= room.max ? 'Va a mirar' : p.host ? 'Creó la sala' : 'Listo'}{p.level !== null && ` · Nivel ${p.level}`}{p.effects.length > 0 && <> · <span title="Sus skins">{p.effects.map((e) => EFFECTS[e].icon).join(' ')}</span></>}</span></div></li>
          ))}</ul>
          {watching > 0 && <p className="note flat">Aquí juegan {room.max} a la vez; los demás miran.</p>}
        </section>
        <section><h2>Cómo se juega</h2><ul className="help">{help.map((h) => <li key={h}>{h}</li>)}</ul></section>
        <ProgressPanel game={room.game} host={host} />
      </div>
      <Invite key={room.code} room={room} />
    </main>
  );
}

function Results({ room }: { room: RoomView }) {
  const doing = useNet((s) => s.doing);
  const error = useNet((s) => s.error);
  const host = room.players.find((p) => p.me)?.host ?? false;
  const won = useNet((s) => s.won);
  const saving = useCoins((s) => s.doing !== null);
  /** Stage that the button starts. */
  const next = room.stage === null ? undefined : room.passed ? room.stage + 1 : room.stage;
  const mine = room.results!.find((r) => r.me);
  const winners = room.results!.filter((r) => r.place === 1);
  const draw = winners.length > 1 && winners.length === room.results!.length;
  // Against the waves everyone wins or loses together, and all have the same place.
  const together = room.game === 'robogmo' && (room.stage === null ? room.options : stageOf(room.game, room.stage).options).mode === 'oleadas';
  const title = room.passed ? '¡Etapa superada!' : together ? (mine ?? room.results![0]!).place === 1 ? '¡Arena defendida!' : 'Cayó la arena' : draw ? '¡Empate!' : mine?.place === 1 ? '¡Ganaste!' : room.results!.length === 1 ? '¡Buena partida!' : winners.length === 1 ? `Ganó ${winners[0]!.nick}` : 'Terminó la partida';
  useEffect(() => { if (mine?.place === 1) sound.win(); else sound.good(); }, [mine?.place]);
  return (
    <div className="results" role="dialog" aria-label="Resultados">
      <div className="panel">
        <h1>{title}</h1>
        <ol>{room.results!.map((r) => <li key={r.nick} data-me={r.me || undefined}><b>{r.place}</b><span>{r.nick}{r.me && ' (tú)'}</span><em>{r.note}</em></li>)}</ol>
        {won > 0 && <Prize won={won} />}
        <NewsList room={room} />
        {error && <p className="problem" role="alert">{error}</p>}
        {host ? (
          <div className="row">
            <button className="play" type="button" disabled={doing !== null || saving || (next === undefined && room.missing !== null)} aria-busy={doing === 'start'} onClick={() => net.start(next)}><Busy on={doing === 'start'} text="Empezando…">{next === undefined ? 'Otra partida' : room.passed ? `Seguir: ${stageOf(room.game, next).name}` : 'Intentar otra vez'}</Busy></button>
            <button className="plain" type="button" disabled={doing !== null} aria-busy={doing === 'lobby'} onClick={() => net.lobby()}><Busy on={doing === 'lobby'} text="Abriendo…">Volver a la sala</Busy></button>
          </div>
        ) : <p className="wait" role="status"><span className="spinner" />Esperando a que {room.players.find((p) => p.host)?.nick} siga…</p>}
      </div>
    </div>
  );
}

/** The games that are drawn in 3D. */
const SOLID: readonly ArcadeId[] = ['kartgmo', 'golgmo', 'basketgmo', 'avionesgmo', 'pajarosgmo', 'bicigmo', 'motogmo', 'patinetagmo', 'robogmo'];
function Graphics({ value, on }: { value: Choice; on: (choice: Choice) => void }) {
  return (
    <label className="graphics"><span>Gráficos</span>
      <select value={value} aria-label="Gráficos" onChange={(e) => { const c = e.target.value as Choice; choose(c); on(c); e.target.blur(); }}>{Object.entries(CHOICES).map(([id, text]) => <option key={id} value={id}>{text}</option>)}</select>
    </label>
  );
}

export function ArcadeApp({ game }: { game: ArcadeId }) {
  const room = useNet((s) => s.room);
  const link = useNet((s) => s.link);
  const error = useNet((s) => s.error);
  const lost = useNet((s) => s.lost);
  const ready = useNet((s) => s.view !== null);
  const [graphics, setGraphics] = useState(choiceOf);
  // The tables and boards take the color of the look from here; the 3D games ask looks.ts.
  const look = useCoins((s) => s.purse?.games[game]?.on ?? 'clasico');
  useEffect(() => {
    const { style } = document.documentElement;
    if (look === 'clasico') style.removeProperty('--look'); else style.setProperty('--look', `#${lookOf(look).main.toString(16).padStart(6, '0')}`);
  }, [look]);
  useEffect(() => { document.title = `${NAMES[game]} · manuGames`; }, [game]);
  // The 3D is got ready while people wait, once they stop changing the settings.
  const place = room?.phase === 'lobby' && SOLID.includes(game) ? room.options.track ?? room.options.map ?? room.options.park ?? room.options.arena ?? room.options.weather ?? 'field' : null;
  const [warming, setWarming] = useState(false);
  const turn = useRef(0);
  useEffect(() => {
    if (!place) return;
    let off = false;
    setWarming(true);
    const mine = ++turn.current;
    const wait = setTimeout(() => {
      void import('./warm.ts').then(({ warm }) => warm(game, { track: place, map: place, park: place, arena: place, weather: place }, () => off)).finally(() => { if (!off) setWarming(false); });
    }, 900);
    // If the match starts first, what is half done ends anyway, and then the match opens.
    return () => { off = true; clearTimeout(wait); void import('./warm.ts').then(({ warmed }) => warmed()).finally(() => { if (turn.current === mine) setWarming(false); }); };
  }, [game, place, graphics]);
  if (lost) return <><TopBar game={game} /><main className="center"><p className="problem" role="alert">{error}</p><button className="play" type="button" onClick={() => net.again()}>Crear una sala nueva</button></main></>;
  if (!room) return <><TopBar game={game} /><main className="center"><p className="wait" role="status"><span className="spinner" />Preparando tu sala…</p>{error && <p className="problem" role="alert">{error}</p>}</main></>;
  // Until then the page says that it is loading.
  const busy = warming && SOLID.includes(game);
  const Screen = SCREENS[game];
  const waiting = <main className="center"><p className="wait" role="status"><span className="spinner" />Cargando la partida…</p></main>;
  return (
    <>
      <TopBar game={game}>{room.phase !== 'lobby' && <span className="roomcode">Sala {room.code}</span>}{SOLID.includes(game) && <Graphics value={graphics} on={setGraphics} />}</TopBar>
      {link === 'cut' && <p className="cut" role="status"><span className="spinner" />Se cortó la conexión. Reconectando…</p>}
      {room.phase === 'lobby' ? <Lobby room={room} warming={warming} /> : <Suspense fallback={waiting}>{ready && !busy ? <Screen key={`${room.n}${graphics}`} /> : waiting}</Suspense>}
      {room.phase === 'over' && <Results room={room} />}
    </>
  );
}
