import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { cleanGroup, isGroup, GROUP_LENGTH, ROOM_CODE } from '../shared/friends.ts';
import type { Privacy } from '../shared/lobby.ts';
import type { Friends } from './friends.ts';
import { GAMES } from './games.ts';
import { QrCode } from './QrCode.tsx';
import { Avatar } from './LobbyPage.tsx';
import { VoiceBubble, VoiceEntry } from './VoiceControl.tsx';

type JoinButton = (id: string, nick: string, open: boolean) => ReactNode;
const gameOf = (id: string | null | undefined) => GAMES.find((g) => g.id === id);

function Busy({ on, text, children }: { on: boolean; text: string; children: ReactNode }) {
  return on ? <><span className="spinner" />{text}</> : children;
}

/** Room code from what was pasted: the code itself, or an invitation link that ends in it. */
export function roomCode(text: string): string | null {
  const code = (/(?:#sala=|\/join\/)([a-z0-9]{6})$/i.exec(text.trim())?.[1] ?? text.replace(/[\s-]/g, '')).toUpperCase();
  return ROOM_CODE.test(code) ? code : null;
}

/** The people of the group. `join` draws the button to enter someone's room. */
export function People({ friends, join }: { friends: Friends; join: JoinButton }) {
  const { people, lost } = friends;
  if (!people) return <p className="wait" role="status"><span className="spinner" />{lost ? 'Reconectando…' : 'Buscando a tu grupo…'}</p>;
  const alone = people.length === 1;
  return (
    <>
      {lost && <p className="wait" role="status"><span className="spinner" />Reconectando… La lista puede estar atrasada.</p>}
      <ul className="people">
        {[...people].sort((a, b) => Number(b.me) - Number(a.me) || Number(!!b.room) - Number(!!a.room) || a.nick.localeCompare(b.nick)).map((p) => {
          const room = p.room && gameOf(p.room.game);
          const game = gameOf(p.game);
          return (
            <li key={p.id}>
              {room || game ? <img src={(room || game)!.cover} alt="" /> : <Avatar nick={p.nick} skin={p.skin} />}
              <div>
                <strong>{p.nick}{p.me && ' (tú)'}</strong>
                <span>{room ? `Sala abierta en ${room.name}` : game ? `En ${game.name}` : 'En el menú'}</span>
              </div>
              <VoiceBubble person={p.id} />
              {room && !p.me && join(p.id, p.nick, p.room!.open)}
            </li>
          );
        })}
      </ul>
      {alone && !lost && <p className="note flat">Todavía no hay nadie más de tu grupo. Comparte el código para que entren.</p>}
      <VoiceEntry />
    </>
  );
}

function Connect({ friends, invited }: { friends: Friends; invited: string }) {
  const { nick, doing, error } = friends;
  const [code, setCode] = useState(invited || friends.group);
  const [bad, setBad] = useState(false);
  useEffect(() => { if (invited) setCode(invited); }, [invited]);
  const busy = doing !== null;
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (code && !isGroup(code)) { setBad(true); return; }
    if (await friends.connect(code)) location.hash = '#/amigos';
  };
  const problem = bad ? 'Ese código no es correcto. Revisa que esté completo.' : error;
  return (
    <form className="panel" onSubmit={submit}>
      <div className="field">
        <span>Tu apodo</span>
        <div className="row"><strong className="nick">{nick}</strong><button className="plain small" type="button" disabled={busy} onClick={friends.shuffle}>Otro apodo</button></div>
      </div>
      <label className="field">
        <span>Código de tu grupo</span>
        <input className="code" value={code} disabled={busy} maxLength={GROUP_LENGTH + 4} autoComplete="off" autoCapitalize="characters" spellCheck={false} placeholder="Vacío para crear uno" aria-invalid={problem !== '' || undefined} aria-describedby="connect-help"
          onChange={(e) => { setCode(cleanGroup(e.target.value)); setBad(false); friends.clearError(); }} />
      </label>
      <p id="connect-help" className="note flat">Al conectarte, tu grupo ve tu apodo y el juego que abras desde aquí. Nadie más te ve.</p>
      {problem && <p className="problem" role="alert">{problem}</p>}
      <button className="play" type="submit" disabled={busy} aria-busy={doing === 'connect'}>
        <Busy on={doing === 'connect'} text="Conectando…">{code ? 'Entrar al grupo' : 'Crear un grupo'}</Busy>
      </button>
    </form>
  );
}

/** Computers without a messages app do nothing with an sms: link. */
const HAS_SMS = matchMedia('(pointer: coarse)').matches || /Mac/.test(navigator.userAgent);

function Share({ group }: { group: string }) {
  const [copied, setCopied] = useState('');
  const copy = async (text: string, done: string) => {
    try { await navigator.clipboard.writeText(text); setCopied(done); } catch { setCopied('No se pudo copiar. Escribe el código a mano.'); }
  };
  const link = `${location.origin}${location.pathname}#/grupo/${group}`;
  const message = encodeURIComponent(`¡Vamos a jugar! Entra a mi grupo en manuGames: ${link}`);
  return (
    <div className="panel">
      <div className="field"><span>Código del grupo</span><strong className="code">{group}</strong></div>
      <QrCode text={link} label={`Código QR para entrar al grupo ${group}`} />
      <p className="note flat">Si están juntos, que lo escaneen con la cámara de su teléfono.</p>
      <div className="row">
        <a className="plain small" href={`https://wa.me/?text=${message}`} target="_blank" rel="noopener noreferrer">WhatsApp</a>
        {HAS_SMS && <a className="plain small" href={`sms:?&body=${message}`}>SMS</a>}
        <button className="plain small" type="button" onClick={() => copy(group, 'Código copiado.')}>Copiar código</button>
        <button className="plain small" type="button" onClick={() => copy(link, 'Enlace copiado.')}>Copiar enlace</button>
      </div>
      <p className="note flat" role="status">{copied || 'Compártelo solo con personas que conoces: quien lo tenga puede verte y entrar a tus salas abiertas.'}</p>
    </div>
  );
}

function MyRoom({ friends, last }: { friends: Friends; last: string | undefined }) {
  const { doing, error } = friends;
  // The games of this site open their own rooms here.
  const games = GAMES.filter((g) => g.room && !g.here);
  const me = friends.people?.find((p) => p.me);
  const [chosen, setChosen] = useState('');
  const [text, setText] = useState('');
  const [who, setWho] = useState<Privacy>(friends.privacy);
  const [bad, setBad] = useState(false);
  const game = chosen || games.find((g) => g.id === (me?.game ?? last))?.id || games[0]!.id;
  const busy = doing !== null || !friends.people;
  if (me?.room) {
    return (
      <div className="panel">
        <p><strong>Tu sala de {gameOf(me.room.game)?.name} está abierta</strong></p>
        <p className="note flat">{{ private: 'Solo entra quien tú invites desde la Comunidad', group: 'Tu grupo puede unirse', public: 'Tu grupo y cualquiera en la Comunidad pueden unirse' }[friends.privacy]}.{me.room.code && ` Código: ${me.room.code}.`} Se quita de la lista en {Math.max(1, Math.ceil(me.room.closesInMs / 60_000))} min.</p>
        {error && <p className="problem" role="alert">{error}</p>}
        <button className="plain" type="button" disabled={busy} aria-busy={doing === 'close'} onClick={friends.closeRoom}><Busy on={doing === 'close'} text="Cerrando…">Cerrar mi sala</Busy></button>
      </div>
    );
  }
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const code = roomCode(text);
    if (!code) { setBad(true); return; }
    if (await friends.openRoom(game, code, who)) setText('');
  };
  const problem = !bad ? error
    : isGroup(cleanGroup(text)) ? 'Ese es el código de un grupo. Aquí va el de la sala: abre el juego, crea una sala privada y copia su código de 6 letras y números.'
    : 'Pega el código de 6 letras y números que muestra el juego.';
  return (
    <form className="panel" onSubmit={submit}>
      <p className="note flat">Crea una sala dentro del juego, copia su código y pégalo aquí. A quienes elijas les aparecerá el botón Unirse.</p>
      <label className="field"><span>Juego</span>
        <select value={game} disabled={busy} onChange={(e) => setChosen(e.target.value)}>{games.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}</select>
      </label>
      <label className="field"><span>Código de la sala</span>
        <input className="code" value={text} disabled={busy} autoComplete="off" autoCapitalize="characters" spellCheck={false} aria-invalid={problem !== '' || undefined} onChange={(e) => { setText(e.target.value); setBad(false); friends.clearError(); }} />
      </label>
      <label className="field"><span>Quién puede unirse</span>
        <select value={who} disabled={busy} onChange={(e) => setWho(e.target.value as Privacy)}><option value="private">Solo a quien yo invite</option><option value="group">Mi grupo</option><option value="public">Cualquiera en la Comunidad</option></select>
      </label>
      {problem && <p className="problem" role="alert">{problem}</p>}
      <button className="play" type="submit" disabled={busy || !text.trim()} aria-busy={doing === 'open'}><Busy on={doing === 'open'} text="Abriendo…">Abrir mi partida</Busy></button>
    </form>
  );
}

export function FriendsPage({ friends, invited, last, join }: { friends: Friends; invited: string; last: string | undefined; join: JoinButton }) {
  const { on, doing, group } = friends;
  if (!on) {
    return (
      <>
        <h1>Amigos</h1>
        <section><h2>{invited ? 'Te invitaron a un grupo' : 'Conéctate con tu grupo'}</h2><Connect friends={friends} invited={invited} /></section>
      </>
    );
  }
  const move = async () => { if (await friends.connect(invited)) location.hash = '#/amigos'; };
  return (
    <>
      <h1>Amigos</h1>
      {invited && invited !== group && friends.people && (
        <div className="panel">
          <p><strong>Te invitaron a otro grupo: {invited}</strong></p>
          <p className="note flat">Si entras, sales del grupo {group}.</p>
          {friends.error && <p className="problem" role="alert">{friends.error}</p>}
          <div className="row">
            <button className="play" type="button" disabled={doing !== null} aria-busy={doing === 'connect'} onClick={move}><Busy on={doing === 'connect'} text="Conectando…">Cambiar de grupo</Busy></button>
            <a className="plain" href="#/amigos">Quedarme aquí</a>
          </div>
        </div>
      )}
      <section><h2>Conectados</h2><People friends={friends} join={join} /></section>
      <div className="columns">
        <section><h2>Mi sala</h2><MyRoom friends={friends} last={last} /></section>
        <section><h2>Invitar</h2><Share group={group} />
          <button className="plain" type="button" disabled={doing !== null} aria-busy={doing === 'leave'} onClick={friends.leave}><Busy on={doing === 'leave'} text="Saliendo…">Desconectarme</Busy></button>
        </section>
      </div>
    </>
  );
}
