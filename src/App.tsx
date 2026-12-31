import { useEffect, useState, type MouseEvent, type ReactNode } from 'react';
import { GAMES, TAGS, type Game, type Mode, type Tag } from './games.ts';
import { cleanCode } from '../shared/account.ts';
import { cleanGroup } from '../shared/friends.ts';
import { useAccount } from './account.ts';
import { CoinCount } from './CoinCount.tsx';
import { coins, useCoins } from './coins.ts';
import { useFriends } from './friends.ts';
import { FriendsPage } from './FriendsPage.tsx';
import { FriendsRow, Stage } from './HomePage.tsx';
import { lobby, useLobby } from './lobby.ts';
import { Avatar, LobbyPage, MenuChat, Notices } from './LobbyPage.tsx';
import { ProfilePage } from './ProfilePage.tsx';
import { useVoice, voice, type VoiceStatus } from './voice.ts';
import { VoiceBar } from './VoiceControl.tsx';
import { useRoute, useLive, useSavedList, type Status } from './hooks.ts';
import { Icon } from './Icon.tsx';
import { record } from './session.ts';

const STATUS: Record<Status, string> = { checking: 'Conectando…', up: 'Listo para jugar', down: 'No responde' };

/** The microphone is open. */
const talkingStatus: VoiceStatus[] = ['joining', 'on'];

/** The rest are on the page of games. */
const SHORTCUTS = 6;

/** A tag that every game has tells nothing apart. */
const FILTERS = (Object.keys(TAGS) as Tag[]).filter((t) => GAMES.some((g) => g.tags.includes(t)) && !GAMES.every((g) => g.tags.includes(t)));

const plain = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

interface Match { game: Game; whole: boolean; modes: Mode[]; worlds: NonNullable<Game['gallery']>['items'] }

/** Every word must appear in the game itself, or in one of its modes or worlds. */
function search(games: Game[], query: string): Match[] {
  const words = plain(query).split(/\s+/).filter(Boolean);
  const hit = (...texts: string[]) => { const all = plain(texts.join(' ')); return words.every((w) => all.includes(w)); };
  return games
    .map((game) => ({
      game,
      whole: hit(game.name, game.tagline, game.about, ...game.tags.map((t) => TAGS[t])),
      modes: game.modes.filter((m) => hit(m.name, m.text, game.name)),
      worlds: game.gallery?.items.filter((w) => hit(w.name, w.text, game.name)) ?? [],
    }))
    .filter((m) => m.whole || m.modes.length || m.worlds.length);
}

export function App() {
  const route = useRoute();
  const [query, setQuery] = useState('');
  const [tag, setTag] = useState<Tag | null>(null);
  const [favorites, setFavorites] = useSavedList('manugames.favorites');
  const [recent, setRecent] = useSavedList('manugames.recent');
  const [opening, setOpening] = useState<string | null>(null);
  const live = useLive(GAMES);
  const friends = useFriends();
  const account = useAccount({ nick: friends.nick, skin: friends.chosen, favorites, recent }, (p) => { friends.setSkin(p.skin); setFavorites(p.favorites); setRecent(p.recent); });
  const { status: coinsStatus } = useCoins();
  useEffect(() => { void coins.open(); }, []);
  const { on: connected, nick, rename } = friends;
  useEffect(() => { if (account.nick && !connected && nick !== account.nick) rename(account.nick); }, [account.nick, connected, nick, rename]);
  useEffect(() => voice.follow(friends.session, friends.group), [friends.session, friends.group]);
  useEffect(() => lobby.follow(friends.session), [friends.session]);
  // With a game open the person is playing, not away.
  useEffect(() => {
    const look = () => lobby.setAway(document.hidden);
    look();
    document.addEventListener('visibilitychange', look);
    return () => document.removeEventListener('visibilitychange', look);
  }, []);
  const { doing: asking, target } = useLobby();
  // Voice news arrive before the list of people: whoever can be heard must also be seen.
  const { speakers } = useVoice();
  const { people, refresh } = friends;
  useEffect(() => { if (people && speakers.some((s) => !people.some((p) => p.id === s.person))) void refresh(); }, [speakers, people, refresh]);

  // Coming back with the browser's Back button can restore this page as it was left.
  useEffect(() => {
    const shown = () => setOpening(null);
    addEventListener('pageshow', shown);
    return () => removeEventListener('pageshow', shown);
  }, []);
  // A new page starts with a clean search.
  useEffect(() => setQuery(''), [route]);

  const toggle = (id: string) => setFavorites(favorites.includes(id) ? favorites.filter((f) => f !== id) : [...favorites, id]);

  /** Without a tab of its own, the game would replace this page and end the voice chat. Says so, and true, when that would happen. */
  const keepsVoice = () => {
    if (!talkingStatus.includes(voice.get().status)) return false;
    lobby.notify({ kind: 'bad', text: 'Permite las ventanas emergentes de este sitio para jugar sin salir de la voz.' });
    return true;
  };

  /** Link to a game. The first click wins; the rest are ignored while the game loads. When connected, it opens in its own tab. */
  const launch = (game: Game, path = game.start ?? '/', key = game.id + path) => ({
    href: game.url + path,
    'aria-busy': opening === key,
    'data-off': opening !== null || undefined,
    onClick: (event: MouseEvent) => {
      if (opening) { event.preventDefault(); return; }
      setRecent([game.id, ...recent.filter((r) => r !== game.id)]);
      // Keys look like 'fightgmo/' or 'fightgmo:story'.
      const detail = key.slice(game.id.length + 1);
      record('game_open', { game: game.id, ...(detail && { detail }) });
      if (event.metaKey || event.ctrlKey || event.shiftKey) return;
      setOpening(key);
      const tab = friends.on ? friends.tab() : null;
      if (!tab && keepsVoice()) { event.preventDefault(); setOpening(null); return; }
      if (tab) {
        friends.play(game.id, game.url + path, tab);
        event.preventDefault();
        setTimeout(() => setOpening(null), 1500);
      }
    },
  });

  const play = (game: Game, label = 'Jugar') => {
    const link = launch(game);
    return (
      <a className="play" {...link}>
        {link['aria-busy'] ? <><span className="spinner" />Abriendo…</> : <><Icon name="play" filled />{label}</>}
      </a>
    );
  };

  /** The games of this site open right in a new room of one's own. The others create theirs inside, without a link to do it from here. */
  const create = (game: Game) => {
    if (!game.here) return null;
    const link = launch(game, game.start, `${game.id}:room`);
    return <a className="plain" {...link}>{link['aria-busy'] ? <><span className="spinner" />Creando…</> : <><Icon name="room" />Crear sala</>}</a>;
  };

  /** Enters someone's match, once the server says there is a seat. */
  const join = async (host: string) => {
    if (asking) return;
    const tab = friends.tab();
    if (!tab && keepsVoice()) return;
    if (tab) { tab.document.title = 'manuGames'; tab.document.body.textContent = 'Entrando a la partida…'; }
    const go = await lobby.join(host);
    const game = GAMES.find((g) => g.id === go?.game);
    if (!go || !game?.room) {
      tab?.close();
      if (go) lobby.notify({ kind: 'bad', text: 'Ese juego no está disponible aquí.' });
      return;
    }
    setRecent([game.id, ...recent.filter((r) => r !== game.id)]);
    record('game_open', { game: game.id, detail: 'join' });
    if (tab) friends.play(game.id, game.url + game.room(go.code), tab);
    else location.href = game.url + game.room(go.code);
  };
  const joinButton = (id: string, nick: string, open: boolean) => {
    const busy = asking === 'join' && target === id;
    return <button className="play small" type="button" disabled={!open || asking !== null} aria-busy={busy} aria-label={`Unirse a ${nick}`} onClick={() => void join(id)}>{busy ? <><span className="spinner" />Entrando…</> : open ? 'Unirse' : 'Llena'}</button>;
  };

  const star = (game: Game) => {
    const on = favorites.includes(game.id);
    return (
      <button className="star" type="button" aria-pressed={on} aria-label={`Favorito: ${game.name}`} title={on ? 'Quitar de favoritos' : 'Agregar a favoritos'} onClick={() => toggle(game.id)}>
        <Icon name="star" filled={on} />
      </button>
    );
  };

  const status = (game: Game) => <span className={`status ${live(game.id).status}`}>{STATUS[live(game.id).status]}</span>;
  /** People online when the game says how many; otherwise, whether it can be played. */
  const activity = (game: Game) => {
    const { players } = live(game.id);
    return players === null ? status(game) : <span className="status up">{players} jugando</span>;
  };
  const counts = GAMES.flatMap((g) => live(g.id).players ?? []);
  const total = counts.length > 0 ? counts.reduce((a, b) => a + b, 0) : null;

  const gameCard = (game: Game) => (
    <article className="game" key={game.id}>
      <a href={`#/juego/${game.id}`}>
        <img src={game.cover} alt="" />
        <h3>{game.name}</h3>
        <p>{game.tagline}</p>
      </a>
      {star(game)}
      <footer>{activity(game)}<span>{game.players}</span></footer>
    </article>
  );

  /** A picture that opens part of a game. */
  const tile = (game: Game, item: { name: string; text: string; image: string }, path: string | undefined, key: string, note = item.text) => {
    const link = launch(game, path, key);
    return (
      <a className="tile" key={key} {...link}>
        <span className="shot"><img src={item.image} alt="" loading="lazy" />{link['aria-busy'] && <span className="veil"><span className="spinner" />Abriendo…</span>}</span>
        <strong>{item.name}</strong>
        <span>{note}</span>
      </a>
    );
  };
  const modeTile = (game: Game, mode: Mode, note?: string) => tile(game, mode, mode.path, `${game.id}:${mode.id}`, note);
  const worldTile = (game: Game, world: Match['worlds'][number]) => tile(game, world, game.gallery?.path, `${game.id}:world:${world.name}`);

  const section = (title: string, children: ReactNode, note?: string) => (
    <section key={title}><h2>{title}</h2>{note && <p className="note">{note}</p>}{children}</section>
  );

  // Most played first; ties keep the order of the list.
  const popular = [...GAMES].sort((a, b) => (live(b.id).players ?? 0) - (live(a.id).players ?? 0));
  const recentGames = recent.flatMap((id) => GAMES.find((g) => g.id === id) ?? []);

  /** In the order of the list, not by people playing: the cards must not move under the finger. */
  const catalog = () => (
    <>
      <div className="chips" role="group" aria-label="Filtrar juegos">
        <button type="button" aria-pressed={!tag} onClick={() => setTag(null)}>Todos</button>
        {FILTERS.map((t) => <button type="button" key={t} aria-pressed={tag === t} onClick={() => setTag(t)}>{TAGS[t]}</button>)}
      </div>
      <div className="games">{GAMES.filter((g) => !tag || g.tags.includes(tag)).map(gameCard)}</div>
    </>
  );

  const home = () => (
    <>
      <Stage games={[...recentGames, ...popular.filter((g) => !recentGames.includes(g))]} played={recentGames.length} activity={activity}
        actions={(g) => <>{play(g, recentGames.includes(g) ? 'Seguir jugando' : 'Jugar')}{create(g)}{star(g)}</>} />
      {section('Amigos', <FriendsRow friends={friends} join={joinButton} />)}
      {section('Chat', <MenuChat friends={friends} />)}
      {section('Descubre más', <div className="shelf">{popular.flatMap((g) => g.modes.filter((m) => m.path).map((m) => modeTile(g, m, g.name)))}</div>, 'Entra directo a una parte del juego.')}
      {popular.map((g) => g.gallery && section(g.gallery.title, <div className="shelf squares">{g.gallery.items.map((w) => worldTile(g, w))}</div>, g.gallery.note))}
    </>
  );

  const results = () => {
    const found = search(popular, query);
    const modes = found.flatMap(({ game, modes }) => modes.map((m) => modeTile(game, m, game.name)));
    const worlds = found.flatMap(({ game, worlds }) => worlds.map((w) => worldTile(game, w)));
    const games = found.map((m) => gameCard(m.game));
    return (
      <>
        <h1>Resultados de “{query.trim()}”</h1>
        {!found.length && <div className="empty"><p>No encontramos nada con ese nombre.</p><button className="plain" type="button" onClick={() => setQuery('')}>Ver todos los juegos</button></div>}
        {games.length > 0 && section('Juegos', <div className="games">{games}</div>)}
        {modes.length > 0 && section('Modos', <div className="tiles">{modes}</div>)}
        {worlds.length > 0 && section('Mundos', <div className="tiles small">{worlds}</div>)}
      </>
    );
  };

  const favoritesPage = () => {
    const games = popular.filter((g) => favorites.includes(g.id));
    return (
      <>
        <h1>Favoritos</h1>
        {games.length ? <div className="games">{games.map(gameCard)}</div>
          : <div className="empty"><p>Toca la estrella de un juego para guardarlo aquí.</p><a className="plain" href="#/juegos">Ver los juegos</a></div>}
      </>
    );
  };

  const gamePage = (game: Game) => (
    <>
      <a className="back" href="#/juegos"><Icon name="back" />Todos los juegos</a>
      <div className="detail">
        <img src={game.cover} alt="" />
        <div>
          <h1>{game.name}</h1>
          <p>{game.about}</p>
          <dl>
            <div><dt>Jugadores</dt><dd>{game.players}</dd></div>
            <div><dt>Funciona en</dt><dd>{game.devices}</dd></div>
            {live(game.id).players !== null && <div><dt>Jugando ahora</dt><dd>{live(game.id).players}</dd></div>}
            <div><dt>Servidor</dt><dd>{status(game)}</dd></div>
          </dl>
          <div className="actions">{play(game)}{create(game)}{star(game)}</div>
        </div>
      </div>
      {game.modes.length > 0 && section('Modos de juego', (
        <div className="tiles">{game.modes.map((m) => modeTile(game, m, m.path ? m.text : `${m.text} Se elige en el menú del juego.`))}</div>
      ))}
      {game.gallery && section(game.gallery.title, <div className="tiles small">{game.gallery.items.map((w) => worldTile(game, w))}</div>, game.gallery.note)}
    </>
  );

  const profilePage = () => {
    const starred = popular.filter((g) => favorites.includes(g.id));
    // Games where the character itself can be dressed.
    const dressing = GAMES.flatMap((g) => g.modes.filter((m) => m.id === 'skins').map((m) => modeTile(g, m, `${g.name}: ${m.text}`)));
    return (
      <ProfilePage friends={friends} account={account} given={route.startsWith('cuenta/') ? cleanCode(route.slice(7)) : ''}>
        {dressing.length > 0 && section('Skins de los juegos', <div className="tiles">{dressing}</div>, 'Se crean y se guardan dentro de cada juego.')}
        {recentGames.length > 0 && section('Jugado recientemente', <div className="games">{recentGames.map(gameCard)}</div>)}
        {section('Favoritos', starred.length ? <div className="games">{starred.map(gameCard)}</div> : <p className="note flat">Toca la estrella de un juego para guardarlo aquí.</p>)}
      </ProfilePage>
    );
  };

  const selected = route.startsWith('juego/') ? GAMES.find((g) => g.id === route.slice(6)) : undefined;
  const invited = route.startsWith('grupo/') ? cleanGroup(route.slice(6)) : '';
  const onFriends = route === 'amigos' || invited !== '';
  // It was called 'sala' before: old links still open it.
  const onCommunity = route === 'comunidad' || route === 'sala';
  const page = query.trim() ? results() : selected ? gamePage(selected) : route === 'juegos' ? <><h1>Todos los juegos</h1><section>{catalog()}</section></> : route === 'favoritos' ? favoritesPage() : route === 'perfil' || route.startsWith('cuenta/') ? profilePage() : onCommunity ? <LobbyPage friends={friends} join={(id) => void join(id)} /> : route === 'chat' ? <><h1>Chat</h1><MenuChat friends={friends} /></> : onFriends ? <FriendsPage friends={friends} invited={invited} last={recent[0]} join={joinButton} /> : home();
  const shortcuts = [...new Set([...recentGames, ...GAMES.filter((g) => favorites.includes(g.id)), ...GAMES])].slice(0, SHORTCUTS);
  const at = (here: boolean) => (here ? 'page' : undefined);

  return (
    <>
      <header className="top">
        <a className="brand" href="#/" onClick={() => setQuery('')}><img src="/icon.svg" alt="" /><span>manuGames</span></a>
        <label className="search"><Icon name="search" /><input id="search" type="search" placeholder="Buscar juegos" aria-label="Buscar" autoComplete="off" value={query} onChange={(e) => setQuery(e.target.value)} /></label>
        {total !== null && <span className="status up total" title="Personas jugando en todos los juegos">{total} jugando</span>}
        {coinsStatus !== 'off' && <a className="wallet" href="#/perfil" title="Tus GMUs" onClick={() => setQuery('')}><CoinCount /></a>}
        <a className="me" href="#/perfil" aria-label="Perfil" aria-current={at(route === 'perfil')} onClick={() => setQuery('')}><Avatar nick={friends.nick} skin={friends.skin} /><span>Perfil</span></a>
      </header>
      <nav aria-label="Principal" onClick={() => setQuery('')}>
        <a href="#/" aria-current={at(route === '')}><Icon name="home" /><span>Inicio</span></a>
        <a href="#/juegos" aria-current={at(route === 'juegos')}><Icon name="games" /><span>Juegos</span></a>
        <a href="#/favoritos" aria-current={at(route === 'favoritos')}><Icon name="star" /><span>Favoritos</span></a>
        <a href="#/chat" aria-current={at(route === 'chat')}><Icon name="chat" /><span>Chat</span></a>
        <a href="#/comunidad" aria-current={at(onCommunity)}><Icon name="room" /><span>Comunidad</span></a>
        <a href="#/amigos" aria-current={at(onFriends)}><Icon name="friends" /><span>Amigos</span></a>
        <hr />
        {shortcuts.map((g) => <a key={g.id} className="shortcut" href={`#/juego/${g.id}`} aria-current={at(selected === g)}><img src={g.cover} alt="" /><span>{g.name}</span></a>)}
      </nav>
      <main>{page}</main>
      <VoiceBar />
      <Notices join={(id) => void join(id)} />
    </>
  );
}
