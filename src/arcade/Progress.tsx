import { useState } from 'react';
import { EFFECT_IDS, EFFECTS, SLOTS, SLOTS_OF, type EffectId, type Slot } from '../../shared/arcade/effects.ts';
import { aimText, campaignDone, CAMPAIGN_COINS, dayOf, eventLeft, eventOf, GOAL_COINS, goalsOf, levelOf, LOOKS, lookOf, LOOPS, newProgress, ownsLook, rankOf, STAGE_COINS, stageOf, TOP_LEVEL, type LookId } from '../../shared/arcade/progress.ts';
import { SETTINGS, type ArcadeId, type RoomView } from '../../shared/arcade/protocol.ts';
import { Coin, CoinCount } from '../CoinCount.tsx';
import { coins, useCoins } from '../coins.ts';
import { net, useNet } from './net.ts';

const hex = (color: number) => `#${color.toString(16).padStart(6, '0')}`;
function Bar({ have, need, label }: { have: number; need: number; label: string }) { return <progress className="bar-of" value={have} max={need} aria-label={label} />; }

/** Level, goals of the day, campaign and looks, in the room. */
export function ProgressPanel({ game, host }: { game: ArcadeId; host: boolean }) {
  const { status, purse, doing, error } = useCoins();
  if (status === 'off') return null;
  if (!purse) return (
    <section>
      <h2>Tu progreso</h2>
      <div className="panel wide">{status === 'failed' || error
        ? <><p className="problem" role="alert">{error}</p><button className="plain small" type="button" disabled={doing !== null} aria-busy={doing === 'open'} onClick={() => void coins.open()}>{doing === 'open' ? <><span className="spinner" />Cargando…</> : 'Intentar otra vez'}</button></>
        : <p className="wait" role="status"><span className="spinner" />Cargando tu progreso…</p>}</div>
    </section>
  );
  const day = dayOf(Date.now());
  const p = purse.games[game] ?? newProgress();
  const { level, have, need } = levelOf(p.x);
  const event = eventOf(day);
  const left = eventLeft(day);
  const goals = goalsOf(game, day);
  return (
    <>
      <section>
        <h2>Tu progreso</h2>
        <div className="panel wide">
          <div className="level"><b>{level}</b><div><strong>{rankOf(level)}</strong><Bar have={have} need={need} label="Experiencia de este nivel" /><span>{level === TOP_LEVEL ? 'Nivel máximo' : `Faltan ${need - have} de experiencia para el nivel ${level + 1}`}</span></div><CoinCount /></div>
          <div className="field"><span>Metas de hoy (+{GOAL_COINS} GMUs cada una)</span>
            <ul className="goals">{goals.map((goal, i) => { const done = p.d === day ? p.g[i]! : 0; return <li key={goal.text} data-done={done >= goal.need || undefined}><span>{goal.text}</span><Bar have={done} need={goal.need} label={goal.text} /><b>{done >= goal.need ? '¡Lista!' : `${done}/${goal.need}`}</b></li>; })}</ul>
          </div>
          <p className="event"><strong>{event.name}</strong> {event.text} {left === 1 ? 'Termina hoy.' : `Quedan ${left} días.`}</p>
          <p className="note flat">Las metas cambian cada día. Con otra persona ganas más experiencia. {p.m > 0 && `Llevas ${p.m} ${p.m === 1 ? 'partida' : 'partidas'} y ${p.w} ${p.w === 1 ? 'victoria' : 'victorias'}.`}</p>
        </div>
      </section>
      <Campaign key={p.s} game={game} host={host} passed={p.s} />
      <Effects slots={SLOTS_OF[game]} />
      <Looks game={game} />
    </>
  );
}

function Campaign({ game, host, passed }: { game: ArcadeId; host: boolean; passed: number }) {
  const doing = useNet((s) => s.doing);
  const saving = useCoins((s) => s.doing !== null);
  const total = LOOPS[game].stages.length;
  const [picked, pick] = useState(passed);
  const stage = stageOf(game, picked);
  const league = campaignDone(game, { ...newProgress(), s: passed });
  const settings = Object.entries(SETTINGS[game]).filter(([name, s]) => name !== 'bots' && stage.options[name] && (!s.when || stage.options[s.when[0]] === s.when[1]));
  const starting = doing === 'start';
  return (
    <section>
      <h2>{league ? 'Liga' : 'Campaña'}</h2>
      <div className="panel wide">
        <div className="chips stages" role="group" aria-label="Etapas">
          {Array.from({ length: total }, (_, i) => <button type="button" key={i} aria-pressed={picked === i} aria-label={`Etapa ${i + 1}: ${stageOf(game, i).name}${i < passed ? ', superada' : i > passed ? ', cerrada' : ''}`} data-done={i < passed || undefined} disabled={i > passed} onClick={() => pick(i)}>{i < passed ? '★' : i + 1}</button>)}
          {league && <button type="button" aria-pressed={picked === passed} onClick={() => pick(passed)}>{stageOf(game, passed).name}</button>}
        </div>
        <div className="stage-of">
          <strong>{stage.name}</strong>
          <span>{settings.map(([name, s]) => s.values[stage.options[name]!]).join(' · ')}</span>
          <span>Meta: {aimText(game, stage)}.</span>
          <span>{picked < passed ? 'Ya la superaste. Puedes repetirla por gusto.' : `Al superarla ganas ${STAGE_COINS + (picked === total - 1 ? CAMPAIGN_COINS : 0)} GMUs.`}</span>
        </div>
        {host
          ? <button className="play" type="button" disabled={doing !== null || saving} aria-busy={starting} onClick={() => net.start(picked)}>{starting ? <><span className="spinner" />Empezando…</> : picked < passed ? 'Repetir etapa' : 'Jugar etapa'}</button>
          : <p className="note flat">Las etapas las empieza quien creó la sala. Si es tu siguiente etapa, también cuenta para ti.</p>}
        {!league && <p className="note flat">Al terminar la campaña se abre la Liga: etapas sin fin, cada vez más difíciles.</p>}
      </div>
    </section>
  );
}

function Looks({ game }: { game: ArcadeId }) {
  const { purse, doing, error } = useCoins();
  /** Look waiting for a yes before spending, or being put on. */
  const [wanted, setWanted] = useState<LookId | null>(null);
  const p = purse!.games[game] ?? newProgress();
  const busy = doing !== null;
  const wear = async (id: LookId) => { setWanted(id); if (await coins.look(game, id)) setWanted(null); };
  const pick = (id: LookId) => { coins.clearError(); if (ownsLook(p, id)) void wear(id); else setWanted(id); };
  const look = wanted && !ownsLook(p, wanted) ? lookOf(wanted) : null;
  const missing = look?.price ? look.price - purse!.coins : 0;
  return (
    <section>
      <h2>Estilos</h2>
      <div className="panel wide">
        <p className="note flat">Cambian {LOOPS[game].wears}. No dan ninguna ventaja.</p>
        <div className="looks" role="group" aria-label="Estilos">
          {(Object.keys(LOOKS) as LookId[]).map((id) => {
            const l = lookOf(id);
            const mine = ownsLook(p, id);
            return (
              <button type="button" key={id} aria-pressed={p.on === id} aria-busy={doing === 'look' && wanted === id} data-wanted={wanted === id || undefined} data-closed={!mine || undefined} disabled={busy} onClick={() => pick(id)}>
                <i style={id === 'clasico' ? undefined : { background: `linear-gradient(135deg, ${hex(l.main)} 0 45%, ${hex(l.second)} 45% 70%, ${hex(l.trail)} 70%)` }} />
                <span>{l.name}</span>
                <small>{doing === 'look' && wanted === id ? <span className="spinner" /> : p.on === id ? 'Puesto' : mine ? 'Tuyo' : l.price ? <span className="count"><Coin />{l.price}</span> : l.stage ? 'Campaña' : `Nivel ${l.level}`}</small>
              </button>
            );
          })}
        </div>
        {look && <div className="row">
          <p>{!look.price ? look.stage ? `${look.name} se abre al terminar la campaña.` : `${look.name} se abre en el nivel ${look.level}.` : missing > 0 ? `Te faltan ${missing} GMUs para ${look.name}. Se ganan jugando.` : `¿Desbloquear ${look.name} por ${look.price} GMUs?`}</p>
          {look.price && missing <= 0 && <button className="play small" type="button" disabled={busy} aria-busy={doing === 'look'} onClick={() => void wear(wanted!)}>{doing === 'look' ? <><span className="spinner" />Desbloqueando…</> : 'Desbloquear'}</button>}
          <button className="plain small" type="button" disabled={busy} onClick={() => { setWanted(null); coins.clearError(); }}>Cerrar</button>
        </div>}
        {error && <p className="problem" role="alert">{error}</p>}
      </div>
    </section>
  );
}

/** Skins with an advantage for this game. */
function Effects({ slots }: { slots: Slot[] }) {
  const { purse, doing, error } = useCoins();
  /** Look waiting for a yes before spending, or being put on or taken off. */
  const [wanted, setWanted] = useState<EffectId | null>(null);
  const busy = doing !== null;
  const { effects, using, coins: have } = purse!;
  const wear = async (id: EffectId, on: boolean) => { setWanted(id); if (await coins.effect(id, on)) setWanted(null); };
  const pick = (id: EffectId) => { coins.clearError(); if (using.includes(id)) setWanted(null); else if (effects.includes(id)) void wear(id, true); else setWanted(id); };
  const asked = wanted && !effects.includes(wanted) ? EFFECTS[wanted] : null;
  const missing = asked ? asked.price - have : 0;
  return (
    <section>
      <h2>Tienda de skins con poder</h2>
      <div className="panel wide">
        <div className="shop-top"><p className="note flat">Skins únicos: cada uno tiene su resplandor y una ventaja. Los compras una vez y sirven en todos los juegos que tienen ese poder. La ventaja cuenta en todas las partidas, también contra otras personas.</p><CoinCount /></div>
        {slots.map((slot) => {
          const on = EFFECT_IDS.find((id) => EFFECTS[id].slot === slot && using.includes(id));
          return (
            <div className="field" key={slot}><span>{SLOTS[slot][1]}</span>
              <div className="looks effects" role="group" aria-label={SLOTS[slot][1]}>
                <button type="button" aria-pressed={!on} aria-busy={doing === 'effect' && wanted === on} disabled={busy} onClick={() => { coins.clearError(); if (on) void wear(on, false); else setWanted(null); }}><i aria-hidden="true">{SLOTS[slot][0]}</i><span>Normal</span><small>{on ? 'Tuyo' : 'Puesto'}</small></button>
                {EFFECT_IDS.filter((id) => EFFECTS[id].slot === slot).map((id) => {
                  const e = EFFECTS[id];
                  const mine = effects.includes(id);
                  const saving = doing === 'effect' && wanted === id;
                  return (
                    <button type="button" key={id} aria-pressed={on === id} aria-busy={saving} data-wanted={wanted === id || undefined} data-closed={!mine || undefined} disabled={busy} onClick={() => pick(id)}>
                      <i aria-hidden="true" style={{ background: hex(e.color) }}>{e.icon}</i><span>{e.name}</span>
                      <small>{saving ? <span className="spinner" /> : on === id ? 'Puesto' : mine ? 'Tuyo' : <span className="count"><Coin />{e.price}</span>}</small>
                    </button>
                  );
                })}
              </div>
              {on && asked?.slot !== slot && <p className="note flat"><strong>{EFFECTS[on].name}:</strong> {EFFECTS[on].gives}</p>}
              {asked?.slot === slot && <div className="row">
                <p><strong>{asked.name}:</strong> {asked.gives}<br />{missing > 0 ? `Te faltan ${missing} GMUs. Se ganan jugando.` : `¿Comprar por ${asked.price} GMUs?`}</p>
                {missing <= 0 && <button className="play small" type="button" disabled={busy} aria-busy={doing === 'effect'} onClick={() => void wear(wanted!, true)}>{doing === 'effect' ? <><span className="spinner" />Comprando…</> : 'Comprar'}</button>}
                <button className="plain small" type="button" disabled={busy} onClick={() => { setWanted(null); coins.clearError(); }}>Cerrar</button>
              </div>}
            </div>
          );
        })}
        {error && <p className="problem" role="alert">{error}</p>}
      </div>
    </section>
  );
}

/** What the match brought, at the end. */
export function NewsList({ room }: { room: RoomView }) {
  const news = useCoins((s) => s.news);
  const stage = room.stage === null ? null : stageOf(room.game, room.stage);
  if (!news && !stage) return null;
  return (
    <ul className="news">
      {stage && room.passed !== null && <li data-good={room.passed || undefined}>{room.passed ? `¡Superaste ${stage.name}!` : `${stage.name}: te faltó la meta. ${aimText(room.game, stage)}.`}</li>}
      {news && <>
        <li>+{news.xp} de experiencia</li>
        {news.level && <li data-good>¡Subiste al nivel {news.level}! Ya eres {rankOf(news.level)}.</li>}
        {news.goals.map((g) => <li key={g} data-good>Meta de hoy: {g}</li>)}
        {news.looks.map((id) => <li key={id} data-good>Nuevo estilo: {lookOf(id).name}</li>)}
        {news.coins > 0 && <li>+{news.coins} GMUs por metas y etapas</li>}
      </>}
    </ul>
  );
}
