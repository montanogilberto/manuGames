import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { Friends } from './friends.ts';
import { GAMES, type Game } from './games.ts';
import { Icon } from './Icon.tsx';
import { Avatar } from './LobbyPage.tsx';
import { VoiceBubble } from './VoiceControl.tsx';
import './home.css';

/** The rest are behind "+N", on the friends page. */
const SHOWN = 11;

/** The group as a row of faces. Offline, it is only the player, with the button to connect. */
export function FriendsRow({ friends, join }: { friends: Friends; join: (id: string, nick: string, open: boolean) => ReactNode }) {
  const { on, people, lost, nick, skin, group, doing, error } = friends;
  if (!on) {
    return (
      <div className="offline">
        <Avatar nick={nick} skin={skin} />
        <div>
          <strong>{nick} (tú)</strong>
          <p className="note flat">{group ? `Vuelves a tu grupo ${group}.` : 'Se crea un grupo nuevo para ti.'} Solo tu grupo ve tu apodo y el juego que abras desde aquí.</p>
          {error && <p className="problem" role="alert">{error}</p>}
        </div>
        <button className="play small" type="button" disabled={doing !== null} aria-busy={doing === 'connect'} onClick={() => void friends.connect(group)}>
          {doing === 'connect' ? <><span className="spinner" />Conectando…</> : 'Conectarme'}
        </button>
        <a className="plain small" href="#/amigos">{group ? 'Cambiar de grupo o apodo' : 'Tengo un código'}</a>
      </div>
    );
  }
  if (!people) return <p className="wait" role="status"><span className="spinner" />{lost ? 'Reconectando…' : 'Buscando a tu grupo…'}</p>;
  // Whoever can be joined goes first, after the player.
  const sorted = [...people].sort((a, b) => Number(b.me) - Number(a.me) || Number(!!b.room?.open) - Number(!!a.room?.open) || Number(!!b.game) - Number(!!a.game) || a.nick.localeCompare(b.nick));
  const more = sorted.length - SHOWN;
  return (
    <>
      {lost && <p className="wait" role="status"><span className="spinner" />Reconectando… La lista puede estar atrasada.</p>}
      <ul className="faces">
        {sorted.slice(0, SHOWN).map((p) => {
          const game = GAMES.find((g) => g.id === (p.room?.game ?? p.game));
          return (
            <li key={p.id}>
              <Avatar nick={p.nick} skin={p.skin} state={game ? 'playing' : 'online'} />
              <strong>{p.me ? 'Tú' : p.nick}</strong>
              <span>{p.room && game ? `Sala en ${game.name}` : game ? `En ${game.name}` : 'En el menú'}</span>
              <VoiceBubble person={p.id} />
              {p.room && !p.me && join(p.id, p.nick, p.room.open)}
            </li>
          );
        })}
        <li><a className="more" href="#/amigos"><span className="avatar">{more > 0 ? `+${more}` : '+'}</span><strong>{more > 0 ? 'Ver a todos' : 'Invitar'}</strong></a></li>
      </ul>
    </>
  );
}

/** The rest are on the page of games. */
const COVERS = 6;

/** A few games, the ones played lately first. Choosing a cover shows the game; the button enters it. */
export function Stage({ games, played, activity, actions }: { games: Game[]; played: number; activity: (game: Game) => ReactNode; actions: (game: Game) => ReactNode }) {
  const [chosen, setChosen] = useState('');
  const game = games.find((g) => g.id === chosen) ?? games[0]!;
  // The chosen one stays even if others get more players.
  const shown = games.filter((g, i) => i < COVERS || g === game);
  const shelf = useRef<HTMLDivElement>(null);
  // When the first game changes by itself, the row still shows the one in the title.
  const first = games[0]!.id;
  useEffect(() => { if (!chosen) shelf.current?.scrollTo({ left: 0 }); }, [first, chosen]);
  return (
    <section className="stage">
      <img className="backdrop" src={game.cover} alt="" />
      <h2>{games.indexOf(game) < played ? 'Jugado recientemente' : 'Elige un juego'}</h2>
      <div className="about" aria-live="polite">
        <h1>{game.name}</h1>
        <p>{game.tagline}</p>
        <p className="facts">{activity(game)}<span>{game.players}</span></p>
      </div>
      <div className="shelf covers" ref={shelf} role="group" aria-label="Juegos">
        {shown.map((g) => <button type="button" key={g.id} aria-pressed={g === game} aria-label={g.name} onClick={(e) => { setChosen(g.id); e.currentTarget.scrollIntoView({ block: 'nearest', inline: 'center' }); }}><img src={g.cover} alt="" /></button>)}
        <a className="all" href="#/juegos"><Icon name="games" />Ver los {games.length} juegos</a>
      </div>
      <div className="actions">{actions(game)}<a className="plain" href={`#/juego/${game.id}`}>Ver más</a></div>
    </section>
  );
}
