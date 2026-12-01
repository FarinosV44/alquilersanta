'use client';
import { useState } from 'react';

export function SimCheckoutButtons({ id, open }: { id: string; open: boolean }) {
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  async function act(action: string) {
    setBusy(true);
    setMsg('');
    const r = await fetch(`/api/dev/checkout/${id}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action }) });
    const j = await r.json();
    setBusy(false);
    if (j.redirect) window.location.href = j.redirect;
    else setMsg(j.error === 'card_declined' ? 'Tarjeta rechazada. Prueba con otra.' : `No se pudo completar (${j.error}).`);
  }
  return (
    <div style={{ display: 'grid', gap: '.6rem' }}>
      {msg && <p className="notice notice-error" role="alert">{msg}</p>}
      <button className="btn btn-red btn-lg" disabled={!open || busy} onClick={() => act('pay')}>Pagar con tarjeta de prueba</button>
      <button className="btn btn-ghost" disabled={!open || busy} onClick={() => act('decline')}>Simular tarjeta rechazada</button>
      <button className="btn-link" disabled={busy} onClick={() => act('cancel')}>Volver sin pagar</button>
    </div>
  );
}
