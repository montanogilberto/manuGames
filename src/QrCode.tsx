import { toDataURL } from 'qrcode';
import { useEffect, useState } from 'react';

/** Same QR as the lobbies of superGMO and fightGMO. Drawn in the browser: the text does not go to any service. */
export function QrCode({ text, label }: { text: string; label: string }) {
  const [src, setSrc] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let current = true;
    setSrc(null);
    setFailed(false);
    toDataURL(text, { width: 480, margin: 2, errorCorrectionLevel: 'M' }).then((d) => { if (current) setSrc(d); }, () => { if (current) setFailed(true); });
    return () => { current = false; };
  }, [text]);
  if (failed) return <p className="problem" role="alert">No se pudo crear el QR. Comparte el código o el enlace.</p>;
  return <div className="qr">{src ? <img src={src} alt={label} /> : <p className="wait" role="status"><span className="spinner" />Creando QR…</p>}</div>;
}
