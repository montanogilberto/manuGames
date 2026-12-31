import type { ReactNode } from 'react';
import { SKINS, type SkinId } from '../shared/skins.ts';
import type { Account } from './account.ts';
import { AccountPanel } from './AccountPanel.tsx';
import type { Friends } from './friends.ts';
import { Avatar } from './LobbyPage.tsx';

/** The player as others see them. It lives on this device and, with an account, on the others. */
export function ProfilePage({ friends, account, given, children }: { friends: Friends; account: Account; given: string; children: ReactNode }) {
  const { nick, skin, on, group, doing } = friends;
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
      <section>
        <h2>Tu skin</h2>
        <p className="note">Así te ven en Amigos, la Sala y el chat.</p>
        <div className="skins" role="group" aria-label="Skins">
          {(Object.keys(SKINS) as SkinId[]).map((id) => (
            <button type="button" key={id} aria-pressed={skin === id} onClick={() => friends.setSkin(id)}>
              <Avatar nick={nick} skin={id} /><span>{SKINS[id].name}</span>
            </button>
          ))}
        </div>
      </section>
      {children}
      {!account.code && <p className="note flat">Sin una cuenta, tu apodo, skin y favoritos se guardan solo en este navegador.</p>}
    </>
  );
}
