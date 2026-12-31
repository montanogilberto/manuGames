import { useEffect, useRef, useState } from 'react';
import { PHRASES, type Channel, type LobbyPerson, type PhraseId, type Privacy } from '../shared/lobby.ts';
import { PLAIN, SKINS, type SkinId } from '../shared/skins.ts';
import type { Friends } from './friends.ts';
import { GAMES } from './games.ts';
import { Icon } from './Icon.tsx';
import { lobby, useLobby } from './lobby.ts';
import { VoiceBubble, VoiceEntry } from './VoiceControl.tsx';

type Filter = 'all' | 'mates' | 'matches';
const FILTERS: Record<Filter, string> = { all: 'Todos', mates: 'Mi grupo', matches: 'Partidas abiertas' };
const PRIVACY: Record<Privacy, string> = { private: 'Solo a quien yo invite', group: 'Mi grupo', public: 'Cualquiera en la Comunidad' };
const STATE: Record<LobbyPerson['state'], string> = { online: 'En línea', playing: 'Jugando', away: 'Ausente' };
const gameOf = (id: string | null | undefined) => GAMES.find((g) => g.id === id);

const FACES: Record<string, string> = {
  Jaguar: '🐆', Halcón: '🦅', Lobo: '🐺', Tigre: '🐯', Zorro: '🦊', Delfín: '🐬', Búho: '🦉', Colibrí: '🐦', Axolote: '🦎', Quetzal: '🦜', Coyote: '🐕', Puma: '🐈',
  Tucán: '🦜', Mapache: '🦝', Tortuga: '🐢', Iguana: '🦎', Cangrejo: '🦀', Pulpo: '🐙', Venado: '🦌', Armadillo: '🦔',
};
/** Avatar made from the nickname: its animal, on a color of its own or dressed with a skin. */
export function Avatar({ nick, skin = PLAIN, state }: { nick: string; skin?: SkinId; state?: LobbyPerson['state'] }) {
  const hue = [...nick].reduce((sum, c) => (sum * 31 + c.charCodeAt(0)) % 360, 7);
  const { paint, extra } = SKINS[skin] ?? SKINS[PLAIN];
  return (
    <span className="avatar" data-state={state} style={{ background: paint || `hsl(${hue} 45% 34%)` }} aria-hidden="true">
      {FACES[nick.split(' ')[0]!] ?? nick[0]}{extra && <i>{extra}</i>}
    </span>
  );
}

function PersonCard({ person: p, join, canInvite }: { person: LobbyPerson; join: (host: string) => void; canInvite: boolean }) {
  const { doing, target } = useLobby();
  const game = gameOf(p.match?.game ?? p.game);
  const full = p.match !== null && !p.match.open && p.match.players >= p.match.max;
  const mine = doing !== null && target === p.id;
  return (
    <li>
      <Avatar nick={p.nick} skin={p.skin} state={p.state} />
      <div>
        <strong>{p.nick}{p.me ? ' (tú)' : p.mate ? ' · tu grupo' : ''}</strong>
        <span>{STATE[p.state]}{game && ` · ${game.name}`}{p.place && ` · ${p.place}`}</span>
        {p.match && <span>Partida: {p.match.players} de {p.match.max} lugares</span>}
      </div>
      {p.mate && <VoiceBubble person={p.id} />}
      {!p.me && p.match && (
        <button className="play small" type="button" disabled={!p.match.open || doing !== null} aria-busy={mine && doing === 'join'} aria-label={`Unirse a ${p.nick}`} onClick={() => join(p.id)}>
          {mine && doing === 'join' ? <><span className="spinner" />Entrando…</> : full ? 'Llena' : p.match.open ? 'Unirse' : 'En curso'}
        </button>
      )}
      {!p.me && !p.match && canInvite && (
        <button className="plain small" type="button" disabled={doing !== null} aria-busy={mine && doing === 'invite'} aria-label={`Invitar a ${p.nick}`} onClick={() => lobby.invite(p.id)}>
          {mine && doing === 'invite' ? <><span className="spinner" />Invitando…</> : 'Invitar'}
        </button>
      )}
    </li>
  );
}

function Chat() {
  const { lines, doing, link } = useLobby();
  const [channel, setChannel] = useState<Channel>('all');
  const log = useRef<HTMLUListElement>(null);
  const shown = lines.filter((l) => l.channel === channel);
  useEffect(() => { log.current?.scrollTo(0, log.current.scrollHeight); }, [shown.length, channel]);
  return (
    <div className="panel chat">
      <div className="chips" role="group" aria-label="Con quién hablas">
        <button type="button" aria-pressed={channel === 'all'} onClick={() => setChannel('all')}>Todos</button>
        <button type="button" aria-pressed={channel === 'group'} onClick={() => setChannel('group')}>Mi grupo</button>
      </div>
      <ul className="log" ref={log} role="log" aria-label="Conversación" tabIndex={0}>
        {shown.length === 0 && <li className="note flat">Nadie ha dicho nada todavía. Saluda con una frase.</li>}
        {shown.map((l) => (
          <li key={l.n} data-me={l.me || undefined}>
            <Avatar nick={l.nick} skin={l.skin} />
            <div><span>{l.me ? 'Tú' : l.nick} · {new Date(l.at).toLocaleTimeString('es-MX', { hour: 'numeric', minute: '2-digit' })}</span><strong>{PHRASES[l.phrase]}</strong></div>
          </li>
        ))}
      </ul>
      <div className="phrases" role="group" aria-label="Frases" aria-busy={doing === 'say'}>
        {(Object.keys(PHRASES) as PhraseId[]).map((id) => <button type="button" key={id} disabled={doing !== null || link !== 'on'} onClick={() => lobby.say(channel, id)}>{PHRASES[id]}</button>)}
      </div>
      <p className="note flat wait" role="status">{doing === 'say' ? <><span className="spinner" />Enviando…</> : 'Solo se habla con frases, para cuidar a todos.'}</p>
    </div>
  );
}

/** Connects first when needed. Shared by every way into the room. */
function useEnter(friends: Friends) {
  const { link, doing } = useLobby();
  const entering = friends.doing === 'connect' || doing === 'enter' || (friends.on && link !== 'on');
  const enter = async () => { if (friends.on || await friends.connect(friends.group)) lobby.enter(); };
  return { entering, enter };
}

/** The chat by itself, for the menu. Nobody appears in it until they touch the button. */
export function MenuChat({ friends }: { friends: Friends }) {
  const { link, inside, count } = useLobby();
  const { entering, enter } = useEnter(friends);
  if (inside) {
    return (
      <>
        {link !== 'on' && <p className="wait" role="status"><span className="spinner" />Reconectando…</p>}
        <Chat />
      </>
    );
  }
  return (
    <div className="panel chat">
      <div className="row"><Avatar nick={friends.nick} skin={friends.skin} /><strong className="nick">{friends.nick}</strong></div>
      <p>Saluda y ponte de acuerdo para jugar.</p>
      <p className="note flat">Al entrar, todos en la Comunidad ven tu apodo y el juego que abras desde aquí.</p>
      {link === 'on' && <p className="status up">{count === 1 ? '1 persona en la Comunidad' : `${count} personas en la Comunidad`}</p>}
      {friends.error && <p className="problem" role="alert">{friends.error}</p>}
      <button className="play" type="button" disabled={entering} aria-busy={entering} onClick={() => void enter()}>{entering ? <><span className="spinner" />Conectando…</> : 'Entrar al chat'}</button>
    </div>
  );
}

/** The social room of the platform: who is here, what they play, joining them and talking. */
export function LobbyPage({ friends, join }: { friends: Friends; join: (host: string) => void }) {
  const { link, inside, count, people, privacy, doing } = useLobby();
  const [filter, setFilter] = useState<Filter>('all');
  const { entering, enter } = useEnter(friends);

  if (!inside) {
    return (
      <>
        <h1>Comunidad</h1>
        <div className="panel">
          <div className="row"><Avatar nick={friends.nick} skin={friends.skin} /><strong className="nick">{friends.nick}</strong></div>
          <p>Encuentra con quién jugar: mira quién está conectado, en qué juego anda y únete a su partida.</p>
          <p className="note flat">Al entrar, todos en la Comunidad ven tu apodo y el juego que abras desde aquí. A tus partidas solo entra quien tú decidas.</p>
          {link === 'on' && <p className="status up">{count === 1 ? '1 persona en la Comunidad' : `${count} personas en la Comunidad`}</p>}
          {friends.error && <p className="problem" role="alert">{friends.error}</p>}
          <button className="play" type="button" disabled={entering} aria-busy={entering} onClick={() => void enter()}>{entering ? <><span className="spinner" />Conectando…</> : 'Entrar a la Comunidad'}</button>
        </div>
      </>
    );
  }

  const me = people.find((p) => p.me);
  const shown = people
    .filter((p) => filter === 'all' || (filter === 'mates' ? p.mate : p.match !== null))
    .sort((a, b) => Number(b.me) - Number(a.me) || Number(b.mate) - Number(a.mate) || Number(!!b.match?.open) - Number(!!a.match?.open) || a.nick.localeCompare(b.nick));
  return (
    <>
      <div className="row"><h1>Comunidad</h1><span className="status up">{count} en línea</span></div>
      {link !== 'on' && <p className="wait" role="status"><span className="spinner" />Reconectando… La lista puede estar atrasada.</p>}
      <div className="lobby">
        <section>
          <h2>Jugadores conectados</h2>
          <div className="chips" role="group" aria-label="Filtrar jugadores">
            {(Object.keys(FILTERS) as Filter[]).map((f) => <button type="button" key={f} aria-pressed={filter === f} onClick={() => setFilter(f)}>{FILTERS[f]}</button>)}
          </div>
          {shown.length === 0 && <p className="note flat">{filter === 'matches' ? 'No hay partidas abiertas en este momento.' : 'No hay nadie aquí.'}</p>}
          <ul className="people">{shown.map((p) => <PersonCard key={p.id} person={p} join={join} canInvite={!!me?.match && me.match.players < me.match.max} />)}</ul>
          {count === 1 && <p className="note flat">Eres la única persona en la Comunidad por ahora.</p>}
        </section>
        <section><h2>Chat</h2><Chat /></section>
      </div>
      <div className="columns">
        <section>
          <h2>Mis partidas</h2>
          <div className="panel">
            <label className="field"><span>Quién puede unirse</span>
              <select value={privacy} disabled={doing !== null} onChange={(e) => lobby.setPrivacy(e.target.value as Privacy)}>{(Object.keys(PRIVACY) as Privacy[]).map((p) => <option key={p} value={p}>{PRIVACY[p]}</option>)}</select>
            </label>
            <p className="note flat">{me?.match ? `Tienes abierta una partida de ${gameOf(me.match.game)?.name}. Puedes invitar a alguien desde la lista.` : 'No tienes ninguna partida abierta. Crea una sala en el juego y ábrela con su código.'}</p>
            <a className="plain small" href="#/amigos">{me?.match ? 'Ver mi partida' : 'Abrir una partida'}</a>
          </div>
        </section>
        <section><h2>Voz</h2><VoiceEntry /></section>
      </div>
      <button className="plain leave" type="button" disabled={doing !== null} aria-busy={doing === 'exit'} onClick={() => lobby.exit()}>{doing === 'exit' ? <><span className="spinner" />Saliendo…</> : 'Salir de la Comunidad'}</button>
    </>
  );
}

/** Invitations and news, on every page. */
export function Notices({ join }: { join: (host: string) => void }) {
  const { notices, doing } = useLobby();
  return (
    <div className="notices" role="status">
      {notices.map((n) => (
        <div key={n.id} className={`notice ${n.kind}`}>
          <p>{n.text}{n.game && <> en <strong>{gameOf(n.game)?.name ?? 'un juego'}</strong></>}</p>
          {n.host && <button className="play small" type="button" disabled={doing !== null} onClick={() => { lobby.dismiss(n.id); join(n.host!); }}>Unirse</button>}
          <button className="close" type="button" aria-label="Cerrar aviso" onClick={() => lobby.dismiss(n.id)}><Icon name="close" /></button>
        </div>
      ))}
    </div>
  );
}
