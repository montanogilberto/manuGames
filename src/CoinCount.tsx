import { coins, useCoins } from './coins.ts';

export function Coin() { return <span className="coin" aria-hidden="true">G</span>; }

/** The balance, or a spinner until it is known. Nothing when this server has no coins. */
export function CoinCount() {
  const { status, purse } = useCoins();
  if (status === 'off') return null;
  if (purse) return <span className="count"><Coin />{purse.coins.toLocaleString('es-MX')}<span className="unseen"> GMUs</span></span>;
  return status === 'failed' ? <span className="count"><Coin />—</span> : <span className="count" role="status"><span className="spinner" /><span className="unseen">Cargando tus GMUs…</span></span>;
}

/** At the end of a match. */
export function Prize({ won }: { won: number }) {
  const { doing, error, purse } = useCoins();
  return (
    <div className="prize" role="status">
      <strong><Coin />+{won} GMUs</strong>
      {doing === 'claim' ? <span className="wait"><span className="spinner" />Guardando…</span>
        : error ? <><span>{error}</span><button className="plain small" type="button" disabled={doing !== null} onClick={() => void coins.open()}>{doing ? <><span className="spinner" />Guardando…</> : 'Guardar'}</button></>
        : purse && <span>Tienes {purse.coins.toLocaleString('es-MX')}</span>}
    </div>
  );
}
