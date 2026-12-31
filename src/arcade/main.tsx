import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { isArcade, SETTINGS, type Options } from '../../shared/arcade/protocol.ts';
import { coins } from '../coins.ts';
import { ROOM_CODE } from '../../shared/friends.ts';
import { ArcadeApp } from './ArcadeApp.tsx';
import { net } from './net.ts';
import '../styles.css';
import './arcade.css';

const TICKET = 'manugames.arcade.ticket';

/** The address says what to open: #kartgmo, #mesagmo:damas, or #kartgmo/ABC234 for a room; the menu adds &mg= and the ticket (see friends.ts). */
function read() {
  const [where = '', ...more] = location.hash.slice(1).split('&');
  const [what = '', code = ''] = where.split('/');
  const [game, value] = what.split(':');
  let ticket = more.find((m) => m.startsWith('mg='))?.slice(3) ?? '';
  try { if (ticket) sessionStorage.setItem(TICKET, ticket); else ticket = sessionStorage.getItem(TICKET) ?? ''; } catch { /* only for this load */ }
  if (!isArcade(game)) return null;
  // The first setting of each game is the one that can be linked.
  const first = Object.keys(SETTINGS[game])[0]!;
  const options: Options = value ? { [first]: value } : {};
  // The ticket is taken out of the address, because people share it.
  history.replaceState(null, '', `#${where}`);
  return { game, code: ROOM_CODE.test(code.toUpperCase()) ? code.toUpperCase() : '', options, ticket };
}

const asked = read();
if (!asked) location.replace('/');
else {
  net.begin(asked.game, asked.code, asked.options, asked.ticket);
  void coins.open();
  // Another link pasted in this same tab.
  addEventListener('hashchange', () => location.reload());
  createRoot(document.getElementById('root')!).render(<StrictMode><ArcadeApp game={asked.game} /></StrictMode>);
}
