import { effectFor, SLOT_OF_POWER } from '../../shared/arcade/effects.ts';
import { POWERS, type Power } from '../../shared/arcade/powers.ts';
import { useCoins } from '../coins.ts';
import { Hold, TOUCH } from './touch.tsx';
import './powers.css';

/** The buttons of the power that is kept and of the attack. With a finger they go with the others; with a keyboard, below, to say the key. `power` is null without powers. */
export function PowerPads({ power, attack, onPower, onAttack }: { power: Power | '' | null; attack: string; onPower: (down: boolean) => void; onAttack: (down: boolean) => void }) {
  const kept = power ? POWERS[power] : null;
  const effect = effectFor(useCoins((s) => s.purse?.using), power ? SLOT_OF_POWER[power] : undefined);
  const pads = (
    <>
      {power !== null && <Hold label={kept ? `Usar ${kept.name}` : 'Sin poder'} className={`power ${kept ? 'full' : ''}`} on={onPower}><span aria-hidden="true">{effect?.icon ?? kept?.icon ?? '✨'}</span>{kept?.name ?? 'Poder'}{!TOUCH && <small>Tecla F</small>}</Hold>}
      <Hold label={attack} className="attack" on={onAttack}>{attack}{!TOUCH && <small>Tecla Q</small>}</Hold>
    </>
  );
  return TOUCH ? pads : <div className="powerbar">{pads}</div>;
}
