'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import type { Dict, Lang } from '@/lib/i18n';

type Status = 'requested' | 'pending' | 'paid' | 'needs_review' | 'expired' | 'cancelled' | 'refunded' | 'rejected';
type Initial = {
  status: Status;
  holdExpiresAt: string;
  email: string;
  modality: 'carta' | 'secreta';
  priceCents: number;
  baseCents: number;
  vatCents: number;
  vatRateBp: number;
  locality: string;
  localitySlug: string;
  slotId: string;
  time: string;
  invoices: { id: string; code: string; kind: string }[];
  /** Solicitud aceptada por la organización: falta que la familia pague. */
  accepted: boolean;
  decisionLabel: string;
  /** Instrucciones de Bizum/transferencia cuando el pago no es con tarjeta. */
  manualLines: string[] | null;
};

const f = (s: string, v: Record<string, string | number>) => s.replace(/\{(\w+)\}/g, (_, k) => String(v[k] ?? `{${k}}`));

export function BookingStatus({ lang, t, token, initial, cancelled, returning }: { lang: Lang; t: Dict; token: string; initial: Initial; cancelled: boolean; returning: boolean }) {
  const [status, setStatus] = useState<Status>(initial.status);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [fiscalDone, setFiscalDone] = useState(false);
  const [fiscalErr, setFiscalErr] = useState(false);
  const polls = useRef(0);
  const eur = (c: number) => new Intl.NumberFormat(lang === 'ca' ? 'ca-ES' : 'es-ES', { style: 'currency', currency: 'EUR' }).format(c / 100);

  // Pantalla de pago pendiente: consulta el estado hasta que el webhook/reconciliación lo confirme.
  useEffect(() => {
    // Una solicitud aceptada sin pagar no consulta: espera a que la familia pulse «Pagar».
    if (status !== 'pending' || cancelled || (initial.accepted && !returning)) return;
    const id = setInterval(async () => {
      polls.current++;
      try {
        const r = await fetch(`/api/bookings/${token}`, { cache: 'no-store' });
        const j = await r.json();
        if (j.status && j.status !== status) {
          setStatus(j.status);
          if (j.status === 'paid') window.location.reload();
        }
      } catch {}
      if (polls.current > 120) clearInterval(id);
    }, 2000);
    return () => clearInterval(id);
  }, [status, token, cancelled, returning, initial.accepted]);

  useEffect(() => {
    // La vuelta desde Checkout no debe reutilizar el borrador si la reserva ya está pagada.
    if (status === 'paid' || status === 'requested') {
      try {
        sessionStorage.removeItem('pnc_draft_v1');
      } catch {}
    }
  }, [status]);

  async function retry() {
    setBusy(true);
    setErr('');
    const r = await fetch(`/api/bookings/${token}/checkout`, { method: 'POST' });
    const j = await r.json().catch(() => ({}));
    if (j.checkoutUrl) {
      window.location.assign(j.checkoutUrl);
      return;
    }
    setBusy(false);
    if (r.status === 409) window.location.replace(`/${lang}/reserva/${token}`);
    else setErr(t.errors.payment_unavailable);
  }

  async function requestFull(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const r = await fetch(`/api/bookings/${token}/fiscal`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ taxId: fd.get('taxId'), legalName: fd.get('legalName'), address: fd.get('address') }),
    });
    if (r.ok) setFiscalDone(true);
    else setFiscalErr(true);
  }

  const modeName = initial.modality === 'carta' ? t.modes.carta.name : t.modes.secreta.name;
  const holdTime = new Date(initial.holdExpiresAt).toLocaleString(lang === 'ca' ? 'ca-ES' : 'es-ES', {
    ...(initial.accepted ? { day: 'numeric', month: 'long' } : {}),
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Europe/Madrid',
  });
  const summary = (
    <table className="summary" style={{ marginTop: '1rem' }}>
      <tbody>
        <tr><th scope="row">{t.form.reviewSlot}</th><td>{initial.locality} · {lang === 'ca' ? '24 de desembre' : '24 de diciembre'} · {initial.time}</td></tr>
        <tr><th scope="row">{t.form.reviewMode}</th><td>{modeName}</td></tr>
        <tr className="total">
          <th scope="row">{t.form.reviewTotal}</th>
          <td>
            {eur(initial.priceCents)}
            <div className="fine" style={{ fontWeight: 400 }}>
              {t.calendar.vatIncluded} · {f(t.form.reviewVatBreakdown, { base: eur(initial.baseCents), rate: new Intl.NumberFormat(lang === 'ca' ? 'ca-ES' : 'es-ES').format(initial.vatRateBp / 100) + ' %', vat: eur(initial.vatCents) })}
            </div>
          </td>
        </tr>
      </tbody>
    </table>
  );

  return (
    <div className="booking wrap narrow">
      <section className="panel status-card" aria-live="polite" data-status={status}>
        {status === 'pending' && cancelled && (
          <>
            <h1>{t.booking.cancelledTitle}</h1>
            <p>{f(t.booking.cancelledText, { time: holdTime })}</p>
            {err && <p className="notice notice-error" role="alert">{err}</p>}
            <div className="flow-actions" style={{ justifyContent: 'flex-start' }}>
              <button className="btn btn-red" onClick={retry} disabled={busy}>{t.booking.retryPay}</button>
              <Link className="btn btn-ghost" href={`/${lang}/reservar?l=${initial.localitySlug}`}>{t.booking.changeBooking}</Link>
            </div>
          </>
        )}
        {status === 'requested' && (
          <>
            <h1>{t.booking.requestedTitle}</h1>
            <p>{f(t.booking.requestedText, { decision: initial.decisionLabel })}</p>
            <p>{f(t.booking.requestedMail, { email: initial.email })}</p>
          </>
        )}
        {status === 'pending' && !cancelled && initial.accepted && !returning && (
          <>
            <h1>{t.booking.acceptedTitle}</h1>
            {initial.manualLines ? (
              initial.manualLines.map((l, i) => <p key={i} style={{ margin: l.startsWith('•') ? '.2rem 0 .2rem .4rem' : undefined, fontWeight: l.startsWith('•') ? 700 : undefined }}>{l}</p>)
            ) : (
              <>
                <p>{f(t.booking.acceptedText, { deadline: holdTime })}</p>
                {err && <p className="notice notice-error" role="alert">{err}</p>}
                <div className="flow-actions" style={{ justifyContent: 'flex-start' }}>
                  <button className="btn btn-red" onClick={retry} disabled={busy}>{f(t.booking.payNow, { price: eur(initial.priceCents) })}</button>
                </div>
              </>
            )}
          </>
        )}
        {status === 'rejected' && (
          <>
            <h1>{t.booking.rejectedTitle}</h1>
            <p>{t.booking.rejectedText}</p>
          </>
        )}
        {status === 'pending' && !cancelled && (!initial.accepted || returning) && (
          <>
            <h1>{t.booking.pendingTitle}</h1>
            <div className="spinner" role="img" aria-label={t.booking.pendingTitle} />
            <p>{t.booking.pendingText}</p>
          </>
        )}
        {status === 'paid' && (
          <>
            <h1>{t.booking.paidTitle}</h1>
            <p>{f(t.booking.paidText, { email: initial.email })}</p>
            {initial.invoices.length > 0 && (
              <p>
                {initial.invoices.map((i) => (
                  <a key={i.id} className="btn btn-red" href={`/api/bookings/${token}/invoice?id=${i.id}`} download style={{ marginRight: '.5rem', marginBottom: '.5rem' }}>
                    {t.booking.invoice} · {i.code}
                  </a>
                ))}
              </p>
            )}
            <h2 style={{ fontSize: '1.25rem', marginTop: '1.2rem' }}>{t.booking.nextStepsTitle}</h2>
            <ol>{t.booking.nextSteps.map((s, i) => <li key={i}>{s}</li>)}</ol>
          </>
        )}
        {status === 'needs_review' && (
          <>
            <h1>{t.booking.reviewTitle}</h1>
            <p>{t.booking.reviewText}</p>
          </>
        )}
        {(status === 'expired' || status === 'cancelled') && (
          <>
            <h1>{t.booking.expiredTitle}</h1>
            <p>{t.booking.expiredText}</p>
            <Link className="btn btn-red" href={`/${lang}/reservar?l=${initial.localitySlug}`}>{t.booking.changeBooking}</Link>
          </>
        )}
        {status === 'refunded' && (
          <>
            <h1>{t.booking.refundedTitle}</h1>
            <p>{t.booking.refundedText}</p>
            {initial.invoices.map((i) => (
              <a key={i.id} className="btn-link" href={`/api/bookings/${token}/invoice?id=${i.id}`} download>{t.booking.invoice} · {i.code}</a>
            ))}
          </>
        )}
        <h2 style={{ fontSize: '1.1rem', marginTop: '1.4rem' }}>{t.booking.summary}</h2>
        {summary}
      </section>

      {status === 'paid' && (
        <details className="panel">
          <summary style={{ fontWeight: 700, cursor: 'pointer', minHeight: 44 }}>{t.booking.invoiceFull}</summary>
          {fiscalDone ? (
            <p className="notice notice-ok" role="status">{t.booking.invoiceFullDone}</p>
          ) : (
            <form onSubmit={requestFull} style={{ marginTop: '1rem' }}>
              {fiscalErr && <p className="notice notice-error" role="alert">{t.errors.validation}</p>}
              <div className="field"><label htmlFor="taxId">{t.booking.invoiceFullTaxId}</label><input id="taxId" name="taxId" type="text" required /></div>
              <div className="field"><label htmlFor="legalName">{t.booking.invoiceFullName}</label><input id="legalName" name="legalName" type="text" required /></div>
              <div className="field"><label htmlFor="address">{t.booking.invoiceFullAddress}</label><input id="address" name="address" type="text" required /></div>
              <button className="btn btn-ghost" type="submit">{t.booking.invoiceFullSend}</button>
            </form>
          )}
        </details>
      )}
    </div>
  );
}
