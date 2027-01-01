import { useEffect, useRef, useState } from 'react';
import { CARDS, FACES, isKing, ownerOf, type DamasView, type LoteriaView, type MemoramaView, type MesaAct, type MesaView } from '../../shared/arcade/mesa.ts';
import { Backdrop, cheer } from './Backdrop.tsx';
import { MesaTable, solid } from './MesaTable.tsx';
import { shine } from './shine.ts';
import { net, useNet } from './net.ts';
import { sound } from './sound.ts';

const act = (a: MesaAct) => net.act(a);
const range = (n: number) => Array.from({ length: n }, (_, i) => i);

function Scores({ nicks, me, turn, notes }: { nicks: string[]; me: number; turn?: number; notes: string[] }) {
  return <ul className="scores">{nicks.map((nick, i) => <li key={nick} data-turn={turn === i || undefined} {...shine(i)}><span>{i === me ? 'Tú' : nick}</span><b>{notes[i]}</b></li>)}</ul>;
}

function Loteria({ v }: { v: LoteriaView }) {
  const last = v.called.at(-1);
  useEffect(() => { if (last !== undefined) { sound.tone(660, 880, 0.1); sound.speak(CARDS[last]![1]); } }, [last]);
  const locked = v.lockedMs > 0;
  // Touched and still without an answer: it is shown at once, and undone if the server refuses.
  const [missed, setMissed] = useState<number | null>(null);
  useEffect(() => { if (missed === null) return; const t = setTimeout(() => setMissed(null), 450); return () => clearTimeout(t); }, [missed]);
  const touch = (cell: number) => {
    if (v.marks[cell]) return;
    if (v.called.includes(v.table[cell]!)) { act({ mark: cell }); sound.tone(520, 620, 0.08); } else { setMissed(cell); sound.bad(); }
  };
  const table = v.winner && v.winner.seat !== v.me ? v.winner.table : v.table;
  const line = v.winner?.line ?? [];
  const won = v.winner !== null;
  useEffect(() => { if (won) cheer(3); }, [won]);
  return (
    <main className="table">
      <div className="caller">
        <div className="card big" key={last} aria-live="assertive">{last === undefined ? <strong>¡Corre y se va!</strong> : <><span aria-hidden="true">{CARDS[last]![0]}</span><strong>{CARDS[last]![1]}</strong></>}</div>
        <ul className="past" aria-label="Cartas anteriores">{v.called.slice(0, -1).reverse().slice(0, 8).map((c) => <li key={c} title={CARDS[c]![1]}>{CARDS[c]![0]}</li>)}</ul>
        <Scores nicks={v.nicks} me={v.me} notes={v.counts.map((c) => `${c} de 16`)} />
      </div>
      {table.length > 0 ? (
        <div className="own">
          {v.winner && v.winner.seat !== v.me && <p className="note flat">Tabla de {v.nicks[v.winner.seat]}</p>}
          <div className="tabla" role="group" aria-label="Tu tabla">
            {table.map((c, i) => <button type="button" className="card" key={c} disabled={v.winner !== null} data-win={line.includes(i) || undefined} data-missed={missed === i || undefined} aria-pressed={v.winner && v.winner.seat !== v.me ? line.includes(i) : v.marks[i]} onClick={() => touch(i)}><span aria-hidden="true">{CARDS[c]![0]}</span><small>{CARDS[c]![1]}</small></button>)}
          </div>
          <button className="play shout" type="button" disabled={locked || v.winner !== null} onClick={() => act({ shout: true })}>{locked ? `Todavía no completas. Espera ${v.lockedMs / 1000} s` : '¡Lotería!'}</button>
          <p className="note flat">{v.full ? 'Gana quien llene toda su tabla.' : 'Gana con una fila, columna, diagonal o las cuatro esquinas.'}</p>
        </div>
      ) : <p className="note flat">Estás mirando esta partida. Juegas en la siguiente.</p>}
    </main>
  );
}

function Memorama({ v }: { v: MemoramaView }) {
  const mine = v.turn === v.me && !v.over;
  const total = v.scores.reduce((a, b) => a + b, 0);
  const before = useRef(total);
  useEffect(() => { if (v.up.length && !solid.on) sound.tone(420, 560, 0.08); }, [v.up.length]);
  useEffect(() => { if (total > before.current) { sound.good(); cheer(); } before.current = total; }, [total]);
  useEffect(() => { if (v.over) cheer(3); }, [v.over]);
  return (
    <main className="table one">
      <Scores nicks={v.nicks} me={v.me} turn={v.turn} notes={v.scores.map(String)} />
      <p className="turn" role="status">{v.over ? 'Terminó' : mine ? `Tu turno: voltea ${v.up.length ? 'otra carta' : 'dos cartas'} (${v.leftMs / 1000} s)` : `Turno de ${v.nicks[v.turn]}`}</p>
      <div className="memo" data-mine={mine || undefined} style={{ '--n': v.cards.length } as React.CSSProperties}>
        {v.cards.map((c, i) => (
          <button type="button" key={i} disabled={!mine || c !== null || v.up.length > 1} data-up={c !== null || undefined} data-taken={v.taken[i] !== null ? (v.taken[i] === v.me ? 'me' : 'other') : undefined}
            aria-label={c === null ? `Carta ${i + 1}, boca abajo` : `Carta ${i + 1}: ${FACES[c]}`} onClick={() => act({ flip: i })}>{c !== null && FACES[c]}</button>
        ))}
      </div>
    </main>
  );
}

function Damas({ v }: { v: DamasView }) {
  const [picked, setPicked] = useState<number | null>(null);
  const mine = v.moves.length > 0;
  // In the middle of several captures, only one piece can move.
  const movable = [...new Set(v.moves.map((m) => m.from))];
  const from = movable.length === 1 ? movable[0]! : picked !== null && movable.includes(picked) ? picked : null;
  const goals = v.moves.filter((m) => m.from === from).map((m) => m.to);
  const must = v.moves.some((m) => m.takes !== null);
  const last = v.last && `${v.last.from}-${v.last.to}`;
  useEffect(() => { if (last && !solid.on) sound.tone(300, 200, 0.09, 'square', 0.07); }, [last]);
  const won = v.winner !== null;
  useEffect(() => { if (won) cheer(3); }, [won]);
  const count = (who: number) => v.board.filter((p) => ownerOf(p) === who).length;
  // Everyone sees their own pieces near them.
  const cells = v.me === 1 ? range(64).reverse() : range(64);
  const press = (i: number) => { if (goals.includes(i) && from !== null) { act({ from, to: i }); setPicked(null); } else if (movable.includes(i)) setPicked(i); };
  const status = v.winner !== null || v.draw ? 'Terminó' : mine ? `Tu turno${must ? ': tienes que capturar' : ''} (${v.leftMs / 1000} s)` : `Turno de ${v.nicks[v.turn]}`;
  const name = (i: number) => `${'abcdefgh'[i & 7]}${8 - (i >> 3)}`;
  return (
    <main className="table one">
      <Scores nicks={v.nicks} me={v.me} turn={v.turn} notes={[0, 1].map((w) => `${count(w)} fichas`)} />
      <p className="turn" role="status">{status}</p>
      <div className="damas">
        {cells.map((i) => {
          const p = v.board[i]!;
          const dark = ((i >> 3) + i) % 2 === 1;
          const on = goals.includes(i);
          return (
            <button type="button" key={i} tabIndex={dark ? 0 : -1} disabled={!dark || (!on && !movable.includes(i))} data-dark={dark || undefined} data-goal={on || undefined} data-from={from === i || undefined} data-last={(v.last && (v.last.from === i || v.last.to === i)) || undefined}
              aria-label={`${name(i)}${p ? `, ${isKing(p) ? 'dama' : 'ficha'} ${ownerOf(p) === 0 ? 'blanca' : 'roja'}` : on ? ', mover aquí' : ', vacía'}`} onClick={() => press(i)}>
              {p > 0 && <i data-who={ownerOf(p)} data-can={(movable.includes(i) && from === null) || undefined}>{isKing(p) && '♛'}</i>}
            </button>
          );
        })}
      </div>
    </main>
  );
}

export default function Mesa() {
  const v = useNet((s) => s.view) as MesaView | null;
  if (!v) return null;
  // The backdrop is only there while there is no 3D table: one 3D scene at a time.
  return <MesaTable v={v} behind={<Backdrop />}>{v.play === 'loteria' ? <Loteria v={v} /> : v.play === 'memorama' ? <Memorama v={v} /> : <Damas v={v} />}</MesaTable>;
}
