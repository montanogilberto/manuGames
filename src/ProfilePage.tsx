import { useState, type ReactNode } from 'react';
import { FINISHED, WON } from '../shared/coins.ts';
import { SKINS, type SkinId } from '../shared/skins.ts';
import type { Account } from './account.ts';
import { AccountPanel } from './AccountPanel.tsx';
import { Coin, CoinCount } from './CoinCount.tsx';
import { coins, owns, useCoins } from './coins.ts';
import type { Friends } from './friends.ts';
import { Avatar } from './LobbyPage.tsx';

/** The player as others see them. It lives on this device and, with an account, on the others. */
export function ProfilePage({ friends, account, given, children }: { friends: Friends; account: Account; given: string; children: ReactNode }) {
  const { nick, skin, on, group, doing } = friends;
  const purse = useCoins();
  /** Skin waiting for a yes before spending. */
  const [wanted, setWanted] = useState<SkinId | null>(null);
  const missing = wanted ? SKINS[wanted].price - (purse.purse?.coins ?? 0) : 0;
  const buying = purse.doing === 'buy';
  const pick = (id: SkinId) => { coins.clearError(); if (owns(purse, id)) { setWanted(null); friends.setSkin(id); } else setWanted(id); };
  const unlock = async (id: SkinId) => { if (await coins.buy(id)) { friends.setSkin(id); setWanted(null); } };
  return (
    <>
      <h1>Perfil</h1>
      <div className="profile">
        <Avatar nick={nick} skin={skin} />
        <div>
          <strong className="nick">{nick}</strong>
          <span className={on ? 'status up' : 'note flat'}>{on ? `Conectado al grupo ${group}` : 'Sin conectar'}</span>
          {on ? <p className="note flat">Para cambiar de apodo, primero desconéctate en <a className="link" href="#/amigos">Amigos</a>.</p>
            : <button className="plain small" type="button" disabled={doing !== null} onClick={() => account.rename(friends.shuffle())}>Otro apodo</button>}
        </div>
      </div>
      <section><h2>Tu cuenta</h2><AccountPanel account={account} given={given} /></section>
      {purse.status !== 'off' && (
        <section>
          <h2>Tus GMUs</h2>
          <div className="panel">
            <strong className="balance"><CoinCount /></strong>
            <p className="note flat">Gana {FINISHED} al terminar una partida de kartGMO, golGMO, basketGMO, avionesGMO, pajarosGMO, biciGMO, motoGMO, patinetaGMO, bloquesGMO o mesaGMO, y {WON} si le ganas a alguien. Las metas del día y la campaña de cada juego dan más. Sirven para desbloquear skins y estilos; no se compran ni valen dinero.</p>
            <p className="note flat">Las GMUs, las skins desbloqueadas y tu progreso en los juegos se guardan solo en este navegador. Si borras sus datos, se pierden, y no pasan a otro equipo ni con una cuenta.</p>
            {purse.error && !wanted && <><p className="problem" role="alert">{purse.error}</p><button className="plain small" type="button" disabled={purse.doing !== null} aria-busy={purse.doing === 'open'} onClick={() => void coins.open()}>{purse.doing === 'open' ? <><span className="spinner" />Cargando…</> : 'Intentar otra vez'}</button></>}
          </div>
        </section>
      )}
      <section>
        <h2>Tu skin</h2>
        <p className="note">Así te ven en Amigos, la Comunidad y el chat.</p>
        <div className="skins" role="group" aria-label="Skins">
          {(Object.keys(SKINS) as SkinId[]).map((id) => (
            <button type="button" key={id} aria-pressed={skin === id} data-wanted={wanted === id || undefined} disabled={buying || (purse.purse === null && !owns(purse, id))} onClick={() => pick(id)}>
              <Avatar nick={nick} skin={id} /><span>{SKINS[id].name}</span>
              {!owns(purse, id) && <span className="count"><Coin />{SKINS[id].price}<span className="unseen"> GMUs</span></span>}
            </button>
          ))}
        </div>
        {wanted && (
          <div className="panel unlock" role="group" aria-label={`Desbloquear ${SKINS[wanted].name}`}>
            <p>{missing > 0 ? `Te faltan ${missing} GMUs para desbloquear ${SKINS[wanted].name}.` : `¿Desbloquear ${SKINS[wanted].name} por ${SKINS[wanted].price} GMUs?`}</p>
            {purse.error && <p className="problem" role="alert">{purse.error}</p>}
            <div className="row">
              {missing <= 0 && <button className="play small" type="button" disabled={purse.doing !== null} aria-busy={buying} onClick={() => void unlock(wanted)}>{buying ? <><span className="spinner" />Desbloqueando…</> : 'Desbloquear'}</button>}
              <button className="plain small" type="button" disabled={buying} onClick={() => { setWanted(null); coins.clearError(); }}>{missing > 0 ? 'Cerrar' : 'Cancelar'}</button>
            </div>
          </div>
        )}
      </section>
      {children}
      {!account.code && <p className="note flat">Sin una cuenta, tu apodo, skin y favoritos se guardan solo en este navegador.</p>}
    </>
  );
}
