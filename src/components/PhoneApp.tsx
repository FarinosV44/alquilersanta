'use client';

import { useEffect, useState } from 'react';

type InstallEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> };
type PushState = 'checking' | 'unsupported' | 'needs-install' | 'denied' | 'off' | 'on';

function b64ToBytes(b64: string) {
  const pad = '='.repeat((4 - (b64.length % 4)) % 4);
  const raw = atob((b64 + pad).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

/**
 * Tarjeta «Tu móvil» del panel: instalar el panel como app y activar los avisos de cada pre-reserva.
 * En iPhone los avisos solo funcionan con el panel añadido a la pantalla de inicio (iOS 16.4 o posterior).
 */
export function PhoneApp() {
  const [installEvt, setInstallEvt] = useState<InstallEvent | null>(null);
  const [standalone, setStandalone] = useState(false);
  const [ios, setIos] = useState(false);
  const [push, setPush] = useState<PushState>('checking');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');

  useEffect(() => {
    const isIos = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    const sa = window.matchMedia('(display-mode: standalone)').matches || (navigator as unknown as { standalone?: boolean }).standalone === true;
    setIos(isIos);
    setStandalone(sa);
    const onPrompt = (e: Event) => {
      e.preventDefault();
      setInstallEvt(e as InstallEvent);
    };
    window.addEventListener('beforeinstallprompt', onPrompt);
    window.addEventListener('appinstalled', () => setInstallEvt(null));

    (async () => {
      if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) {
        setPush(isIos && !sa ? 'needs-install' : 'unsupported');
        return;
      }
      try {
        const reg = await navigator.serviceWorker.register('/sw.js', { scope: '/' });
        if (Notification.permission === 'denied') return setPush('denied');
        const sub = await reg.pushManager.getSubscription();
        setPush(sub ? 'on' : 'off');
      } catch {
        setPush('unsupported');
      }
    })();
    return () => window.removeEventListener('beforeinstallprompt', onPrompt);
  }, []);

  async function install() {
    if (!installEvt) return;
    await installEvt.prompt();
    await installEvt.userChoice.catch(() => null);
    setInstallEvt(null);
  }

  async function enable() {
    setBusy(true);
    setMsg('');
    try {
      const perm = await Notification.requestPermission();
      if (perm !== 'granted') {
        setPush(perm === 'denied' ? 'denied' : 'off');
        return;
      }
      const reg = await navigator.serviceWorker.ready;
      const { publicKey } = await fetch('/api/admin/push').then((r) => r.json());
      const sub = (await reg.pushManager.getSubscription()) || (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(publicKey) }));
      const r = await fetch('/api/admin/push', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(sub.toJSON()) });
      if (!r.ok) throw new Error();
      setPush('on');
      await test();
    } catch {
      setMsg('No se han podido activar los avisos en este dispositivo. Prueba a recargar la página.');
    } finally {
      setBusy(false);
    }
  }

  async function disable() {
    setBusy(true);
    try {
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.getSubscription();
      if (sub) {
        await fetch('/api/admin/push', { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ endpoint: sub.endpoint }) });
        await sub.unsubscribe();
      }
      setPush('off');
      setMsg('');
    } finally {
      setBusy(false);
    }
  }

  async function test() {
    const r = await fetch('/api/admin/push/test', { method: 'POST' }).then((x) => x.json()).catch(() => null);
    setMsg(r?.sent ? 'Aviso de prueba enviado. Debería llegarte en unos segundos.' : 'No se ha podido enviar el aviso de prueba.');
  }

  return (
    <section className="card phone-app" aria-labelledby="phone-app-h">
      <h2 id="phone-app-h" style={{ marginTop: 0 }}>Tu móvil</h2>
      <div className="phone-app-grid">
        <div>
          <strong>Acceso directo</strong>
          {standalone ? (
            <p className="fine">Estás usando el panel como app. Ábrelo desde su icono «Pare Noel».</p>
          ) : installEvt ? (
            <>
              <p className="fine">Añade el panel a la pantalla de inicio y se abrirá como una app, directamente en esta página.</p>
              <button className="btn btn-red btn-s" onClick={install}>Instalar en este móvil</button>
            </>
          ) : ios ? (
            <p className="fine">En Safari, toca el botón Compartir y luego «Añadir a pantalla de inicio». Después abre el panel desde el icono «Pare Noel» y vuelve aquí para activar los avisos.</p>
          ) : (
            <p className="fine">Abre esta página en el navegador del móvil y elige «Añadir a pantalla de inicio» (en Chrome, menú ⋮; en Safari, botón Compartir).</p>
          )}
        </div>
        <div>
          <strong>Avisos de cada pre-reserva</strong>
          {push === 'checking' && <p className="fine">Comprobando…</p>}
          {push === 'on' && (
            <>
              <p className="fine">Activados en este dispositivo. Te llega un aviso con cada pre-reserva nueva.</p>
              <p style={{ display: 'flex', gap: '.5rem', flexWrap: 'wrap' }}>
                <button className="btn btn-ghost btn-s" onClick={test} disabled={busy}>Enviar aviso de prueba</button>
                <button className="btn btn-ghost btn-s" onClick={disable} disabled={busy}>Desactivar</button>
              </p>
            </>
          )}
          {push === 'off' && (
            <>
              <p className="fine">Recibe una notificación en este dispositivo cada vez que alguien haga una pre-reserva.</p>
              <button className="btn btn-red btn-s" onClick={enable} disabled={busy}>{busy ? 'Activando…' : 'Activar avisos'}</button>
            </>
          )}
          {push === 'needs-install' && <p className="fine">En iPhone, primero añade el panel a la pantalla de inicio y ábrelo desde el icono. Allí aparecerá el botón para activar los avisos.</p>}
          {push === 'denied' && <p className="fine">Las notificaciones de esta web están bloqueadas. Permítelas en los ajustes del navegador (o del móvil, si usas la app) y recarga.</p>}
          {push === 'unsupported' && <p className="fine">Este navegador no admite avisos. Usa Chrome en Android o el panel instalado en iPhone.</p>}
          {msg && <p className="fine" role="status">{msg}</p>}
        </div>
      </div>
    </section>
  );
}
