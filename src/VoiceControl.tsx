import { Icon } from './Icon.tsx';
import { useVoice, voice } from './voice.ts';

/** Bubble next to a person: lit while they talk, crossed out while muted. Nothing when they are not in the voice chat. */
export function VoiceBubble({ person }: { person: string }) {
  const { speakers, talking } = useVoice();
  const speaker = speakers.find((s) => s.person === person);
  if (!speaker) return null;
  const state = speaker.muted ? 'muted' : talking.has(speaker.session) ? 'talking' : 'quiet';
  const label = { muted: 'Micrófono silenciado', talking: 'Hablando', quiet: 'En la voz' }[state];
  return (
    <span className="bubble" data-voice={state} role="img" aria-label={label} title={label}>
      {speaker.muted ? <Icon name="micOff" /> : <><i /><i /><i /></>}
    </span>
  );
}

/** Below the people of the group: who is in the voice chat, and the way in. */
export function VoiceEntry() {
  const { status, speakers, problem } = useVoice();
  const others = speakers.filter((s) => !s.me).length;
  const busy = status === 'asking' || status === 'leaving';
  return (
    <div className="panel">
      <p><strong>Voz del grupo</strong></p>
      {status === 'on' || status === 'joining' ? <p className="note flat">Estás en la voz. Todos los que entren pueden hablar al mismo tiempo.</p> : (
        <>
          <p className="note flat">{others === 0 ? 'No hay nadie hablando.' : others === 1 ? 'Hay 1 persona en la voz.' : `Hay ${others} personas en la voz.`} Tu micrófono está apagado hasta que entres.</p>
          <p className="note flat">Entra solo si conoces a todos en el grupo: quienes estén en la voz te oyen y podrían conocer la dirección de tu red (IP).</p>
          {problem && <p className="problem" role="alert">{problem}</p>}
          <button className="play small" type="button" disabled={busy} aria-busy={busy} onClick={() => void voice.join()}>
            {busy ? <><span className="spinner" />{status === 'asking' ? 'Pidiendo el micrófono…' : 'Saliendo…'}</> : <><Icon name="mic" />Entrar a la voz</>}
          </button>
        </>
      )}
    </div>
  );
}

/** On every page while the microphone is open: who is talking, mute and leave. */
export function VoiceBar() {
  const { status, speakers, talking, linked, muted, volume } = useVoice();
  if (status !== 'on' && status !== 'joining') return null;
  const others = speakers.filter((s) => !s.me);
  const missing = others.filter((s) => !linked.has(s.session)).length;
  const names = speakers.filter((s) => talking.has(s.session) && !s.muted).map((s) => (s.me ? 'Tú' : s.nick));
  return (
    <aside className="voicebar" aria-label="Voz del grupo" data-status={status}>
      <div>
        <strong>{status === 'joining' ? <><span className="spinner" />Entrando a la voz…</> : others.length === 0 ? 'Eres la única persona en la voz' : `${speakers.length} en la voz`}</strong>
        {status === 'on' && <span className="talkers">{names.length ? `Habla: ${names.join(', ')}` : muted ? 'Tu micrófono está silenciado' : 'Nadie está hablando'}</span>}
        {status === 'on' && missing > 0 && <span className="linking" role="status"><span className="spinner" />Conectando con {missing === 1 ? '1 persona' : `${missing} personas`}…</span>}
      </div>
      <label className="volume"><span>Volumen</span><input type="range" min="0" max="1" step="0.05" value={volume} onChange={(e) => voice.setVolume(Number(e.target.value))} /></label>
      <button className="plain small" type="button" aria-pressed={muted} onClick={() => voice.toggleMute()}><Icon name={muted ? 'micOff' : 'mic'} />{muted ? 'Activar micrófono' : 'Silenciar'}</button>
      <button className="plain small end" type="button" onClick={() => void voice.leave()}>Salir de la voz</button>
    </aside>
  );
}
