import { useEffect, useState, type FormEvent } from 'react';
import { cleanCode, isCode, prettyCode } from '../shared/account.ts';
import type { Account } from './account.ts';
import { QrCode } from './QrCode.tsx';

const SYNC: Record<Account['sync'], string> = { opening: 'Abriendo tu cuenta…', saving: 'Guardando…', saved: 'Todo guardado', failed: 'No se pudo guardar. Se intentará otra vez.' };

/** The same profile on another device, with a secret code. No personal data is asked for. */
export function AccountPanel({ account, given }: { account: Account; /** Code of the link that opened the page. */ given: string }) {
  const { code, sync, doing, error } = account;
  const [typed, setTyped] = useState(given);
  const [bad, setBad] = useState(false);
  const [shown, setShown] = useState(false);
  const [sure, setSure] = useState<'exit' | 'remove' | null>(null);
  const [copied, setCopied] = useState('');
  const busy = doing !== null;
  // The code is a key: it does not stay in the address or in the history.
  useEffect(() => { if (given) { setTyped(given); history.replaceState(null, '', '#/perfil'); } }, [given]);

  const spin = (on: boolean, wait: string, text: string) => (on ? <><span className="spinner" />{wait}</> : text);
  const problem = bad ? 'Ese código no está completo. Son 16 letras y números.' : error;

  if (!code) {
    const submit = async (event: FormEvent) => {
      event.preventDefault();
      if (!isCode(typed)) { setBad(true); return; }
      if (await account.enter(typed)) setTyped('');
    };
    return (
      <form className="panel" onSubmit={submit}>
        <p>Crea una cuenta para tener tu apodo, skin y favoritos en otro teléfono o computadora. No pedimos tu nombre, correo ni teléfono.</p>
        <button className="play" type="button" disabled={busy} aria-busy={doing === 'create'} onClick={async () => { setBad(false); if (await account.create()) { setSure(null); setShown(true); } }}>{spin(doing === 'create', 'Creando…', 'Crear mi cuenta')}</button>
        <label className="field">
          <span>¿Ya tienes una? Escribe tu código</span>
          <input className="code" value={prettyCode(typed)} disabled={busy} autoComplete="off" autoCapitalize="characters" spellCheck={false} placeholder="ABCD-EFGH-JKMN-PQRS" aria-invalid={problem !== '' || undefined}
            onChange={(e) => { setTyped(cleanCode(e.target.value)); setBad(false); account.clearError(); }} />
        </label>
        {problem && <p className="problem" role="alert">{problem}</p>}
        <button className="plain" type="submit" disabled={busy || !typed} aria-busy={doing === 'enter'}>{spin(doing === 'enter', 'Entrando…', 'Entrar con mi código')}</button>
      </form>
    );
  }

  const copy = async () => { try { await navigator.clipboard.writeText(prettyCode(code)); setCopied('Código copiado.'); } catch { setCopied('No se pudo copiar. Anótalo.'); } };
  return (
    <div className="panel">
      <p className={sync === 'failed' ? 'problem' : 'wait'} role="status">{(sync === 'opening' || sync === 'saving') && <span className="spinner" />}{SYNC[sync]}</p>
      {shown ? (
        <>
          <strong className="code secret">{prettyCode(code)}</strong>
          <p><strong>Guárdalo bien:</strong> anótalo o tómale una foto. Si lo pierdes, no hay forma de recuperar tu cuenta. No se lo des a nadie: quien lo tenga entra a ella.</p>
          <QrCode text={`${location.origin}/#/cuenta/${code}`} label="Código QR para entrar a tu cuenta" />
          <p className="note flat">Escanéalo con tu otro teléfono para entrar sin escribirlo.</p>
          <div className="row">
            <button className="plain small" type="button" onClick={() => void copy()}>Copiar código</button>
            <button className="plain small" type="button" onClick={() => { setShown(false); setCopied(''); }}>Ocultar</button>
          </div>
          {copied && <p className="note flat" role="status">{copied}</p>}
        </>
      ) : <button className="plain small" type="button" onClick={() => setShown(true)}>Ver mi código</button>}
      {error && <p className="problem" role="alert">{error}</p>}
      {sure ? (
        <>
          <p>{sure === 'exit' ? '¿Ya guardaste tu código? Sin él no podrás volver a entrar.' : 'La cuenta se borra para siempre en todos tus equipos. No se puede deshacer.'}</p>
          <div className="row">
            <button className="plain small end" type="button" disabled={busy} aria-busy={busy} onClick={async () => { if (await (sure === 'exit' ? account.exit() : account.remove())) { setSure(null); setShown(false); } }}>
              {sure === 'exit' ? spin(doing === 'exit', 'Saliendo…', 'Sí, salir') : spin(doing === 'remove', 'Borrando…', 'Sí, borrar mi cuenta')}
            </button>
            <button className="plain small" type="button" disabled={busy} onClick={() => setSure(null)}>Cancelar</button>
          </div>
        </>
      ) : (
        <div className="row">
          <button className="plain small" type="button" onClick={() => setSure('exit')}>Salir en este equipo</button>
          <button className="plain small" type="button" onClick={() => setSure('remove')}>Borrar mi cuenta</button>
        </div>
      )}
    </div>
  );
}
