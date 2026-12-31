/** `none`: this device cannot draw 3D. */
export type Show = 'loading' | 'ready' | 'none';

/** Covers a 3D game until its first image is ready. */
export function Veil({ show }: { show: Show }) {
  if (show === 'ready') return null;
  return (
    <div className="veil">
      {show === 'loading'
        ? <p className="wait" role="status"><span className="spinner" />Preparando los gráficos…</p>
        : <p className="problem" role="alert">Este navegador no puede mostrar juegos 3D. Actualízalo, activa la aceleración por hardware o prueba con otro.</p>}
    </div>
  );
}
