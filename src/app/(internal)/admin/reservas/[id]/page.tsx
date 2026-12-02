import Link from 'next/link';
import { notFound } from 'next/navigation';
import { requireUser } from '@/lib/auth-next';
import { q, q1 } from '@/lib/db';
import { AdminShell } from '@/components/AdminShell';
import { bookingAction } from '../../actions';
import { formatEur } from '@/lib/money';
import { localHHMM } from '@/lib/time';
import { HANDOVER_LABEL_ES, whatsappLink, requestConfirmMessage, type HandoverPoint } from '@/lib/handover';
import { decisionLabel } from '@/lib/email';
import { bookingRef } from '@/lib/settings';
import type { Lang } from '@/lib/i18n';

export const dynamic = 'force-dynamic';

export default async function BookingDetail({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ ok?: string; error?: string }> }) {
  const { id } = await params;
  const user = await requireUser('manage', `/admin/reservas/${id}`);
  const flash = await searchParams;
  const b = await q1(
    `select b.*, b.payment_method as pay_method, s.starts_at, l.name as locality, l.name_ca as locality_ca, to_char(c.decision_date,'YYYY-MM-DD') as decision_date, u.name as interpreter, p.*, f.tax_id, f.legal_name as fiscal_name, f.address as fiscal_address, f.processed_at as fiscal_processed
       from bookings b join slots s on s.id=b.slot_id join service_days d on d.id=s.service_day_id join localities l on l.id=d.locality_id join campaigns c on c.id=d.campaign_id
       left join users u on u.id=b.assigned_user_id left join booking_private p on p.booking_id=b.id left join booking_fiscal f on f.booking_id=b.id
      where b.id=$1`,
    [id],
  );
  if (!b) notFound();
  const letters = await q('select id from letter_files where booking_id=$1 order by created_at', [id]);
  const invoices = await q('select id, code, kind, issued_at from invoices where booking_id=$1 order by issued_at', [id]);
  const cover = await q("select u.id, u.name from slot_coverage sc join users u on u.id=sc.user_id and u.active where sc.slot_id=$1 order by u.name", [b.slot_id]);
  const log = await q("select at, action, details from audit_log where entity='booking' and entity_id=$1 order by at desc", [id]);
  const ret = `/admin/reservas/${id}`;
  const lang = (b.lang === 'ca' ? 'ca' : 'es') as Lang;
  const wa = whatsappLink(
    b.phone,
    requestConfirmMessage(lang, b.adult_name, {
      time: localHHMM(new Date(b.starts_at)),
      locality: lang === 'ca' && b.locality_ca ? b.locality_ca : b.locality,
      decision: decisionLabel(b.decision_date, lang),
    }),
  );
  const ageH = (Date.now() - new Date(b.created_at).getTime()) / 3600_000;
  return (
    <AdminShell user={user} current="/admin/reservas" flash={flash}>
      <p><Link href="/admin/reservas">← Reservas</Link></p>
      <h1>{b.locality} · {localHHMM(new Date(b.starts_at))} · <span className={`badge b-${b.status}`}>{b.status}</span></h1>
      {b.review_reason && <p className="flash flash-error">{b.review_reason}</p>}
      <div className="grid-2">
        <section className="card">
          <h2 style={{ marginTop: 0 }}>Reserva</h2>
          <dl className="visit" style={{ border: 0, padding: 0 }}>
            <dt>Visita</dt><dd>{b.modality === 'carta' ? 'La visita de la carta' : 'La visita secreta'}{!b.candies && ' · sin caramelos'}</dd>
            <dt>Importe</dt><dd>{formatEur(b.price_cents)} (base {formatEur(b.base_cents)} + IVA {formatEur(b.vat_cents)})</dd>
            <dt>Adulto</dt><dd>{b.adult_name} · <a href={`tel:${b.phone}`}>{b.phone}</a> · {b.email}</dd>
            <dt>Domicilio</dt><dd>{b.street} {b.street_number}{b.floor_door ? `, ${b.floor_door}` : ''}, {b.postal_code} {b.municipality}</dd>
            <dt>Indicaciones</dt><dd>{b.access_notes || '—'}</dd>
            <dt>Entrega regalos</dt><dd>{HANDOVER_LABEL_ES[b.handover_point as HandoverPoint] || '—'}{b.gift_count ? ` · ${b.gift_count} regalos` : ''}{b.handover_notes ? ` · ${b.handover_notes}` : ''}</dd>
            {b.modality === 'carta' && <><dt>Niños</dt><dd>{b.children_first_names}</dd><dt>Algo bueno</dt><dd>{b.positive_notes || '—'}</dd><dt>Mensaje</dt><dd style={{ whiteSpace: 'pre-wrap' }}>{b.message || '—'}</dd></>}
            <dt>Stripe</dt><dd><code>{b.stripe_session_id || '—'}</code><br /><code>{b.stripe_payment_intent || ''}</code></dd>
            <dt>Intérprete</dt><dd>{b.interpreter || 'sin asignar'}</dd>
            <dt>Regalos / visita</dt><dd>{b.gifts_status} / {b.visit_status}</dd>
            {b.staff_notes && <><dt>Notas equipo</dt><dd>{b.staff_notes}</dd></>}
          </dl>
          {letters.length > 0 && (
            <div className="letter-imgs">
              {letters.map((l, i) => (
                // eslint-disable-next-line @next/next/no-img-element
                <a key={l.id} href={`/api/staff/letters/${l.id}`} target="_blank"><img src={`/api/staff/letters/${l.id}`} alt={`Carta ${i + 1}`} /></a>
              ))}
            </div>
          )}
        </section>
        <section className="card">
          <h2 style={{ marginTop: 0 }}>Acciones</h2>
          {['requested', 'pending'].includes(b.status) && (
            <div className="card" style={{ background: '#faf7f3' }}>
              <strong>Pre-reserva {bookingRef(b.id)}</strong>
              <p className="fine" style={{ margin: '.3rem 0 .6rem' }}>
                Recibida el {new Date(b.created_at).toLocaleString('es-ES', { timeZone: 'Europe/Madrid', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}.{' '}
                {b.contacted_at
                  ? `Confirmada a la familia el ${new Date(b.contacted_at).toLocaleString('es-ES', { timeZone: 'Europe/Madrid', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}.`
                  : ageH > 24
                    ? <strong style={{ color: 'var(--red, #a3141b)' }}>Lleva más de 24 h sin confirmar a la familia.</strong>
                    : `Confírmala antes de ${Math.max(0, Math.ceil(24 - ageH))} h.`}
              </p>
              <p style={{ display: 'flex', gap: '.5rem', flexWrap: 'wrap' }}>
                <a className="btn btn-ghost btn-s" href={wa} target="_blank" rel="noopener">Confirmar por WhatsApp</a>
                <a className="btn btn-ghost btn-s" href={`mailto:${b.email}`}>Escribir email</a>
              </p>
              {!b.contacted_at && (
                <form action={bookingAction} style={{ marginBottom: '.6rem' }}>
                  <input type="hidden" name="id" value={id} /><input type="hidden" name="return" value={ret} />
                  <input type="hidden" name="op" value="contacted" /><button className="btn btn-ghost btn-s" type="submit">Marcar como confirmada a la familia</button>
                </form>
              )}
              {/* Un formulario por acción con «op» oculto: el botón pulsado no siempre viaja en la acción de servidor. */}
              {b.status === 'requested' && (
                <div className="inline-form" style={{ marginBottom: '.6rem' }}>
                  <form action={bookingAction}>
                    <input type="hidden" name="id" value={id} /><input type="hidden" name="return" value={ret} /><input type="hidden" name="op" value="accept" />
                    <button className="btn btn-red btn-s" type="submit">Aceptar visita y pedir el pago</button>
                  </form>
                  <form action={bookingAction} className="inline-form">
                    <input type="hidden" name="id" value={id} /><input type="hidden" name="return" value={ret} /><input type="hidden" name="op" value="reject" />
                    <label>Motivo<input name="reason" placeholder="Opcional" /></label>
                    <button className="btn btn-ghost btn-s" type="submit">Rechazar</button>
                  </form>
                </div>
              )}
              {b.status === 'pending' && (
                <p className="fine">Aceptada. Plazo de pago hasta el {new Date(b.hold_expires_at).toLocaleString('es-ES', { timeZone: 'Europe/Madrid', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}{b.pay_method === 'manual' ? ' (Bizum o transferencia; no caduca sola).' : ' (tarjeta).'}</p>
              )}
              {!b.stripe_session_id && (
                <div className="inline-form">
                  <span className="fine">Pago recibido ({formatEur(b.price_cents)}, concepto {bookingRef(b.id)}):</span>
                  {(['paid_bizum', 'paid_transfer'] as const).map((op) => (
                    <form key={op} action={bookingAction}>
                      <input type="hidden" name="id" value={id} /><input type="hidden" name="return" value={ret} /><input type="hidden" name="op" value={op} />
                      <button className="btn btn-ghost btn-s" type="submit">{op === 'paid_bizum' ? 'Por Bizum' : 'Por transferencia'}</button>
                    </form>
                  ))}
                </div>
              )}
            </div>
          )}
          {b.status === 'paid' && b.pay_method && b.pay_method !== 'stripe' && <p className="fine">Pagada por {b.pay_method === 'bizum' ? 'Bizum' : 'transferencia'}.</p>}
          {['paid', 'needs_review'].includes(b.status) && (
            <form action={bookingAction} className="inline-form" style={{ marginBottom: '1rem' }}>
              <input type="hidden" name="id" value={id} /><input type="hidden" name="return" value={ret} />
              <label>Reasignar a<select name="user_id">{cover.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select></label>
              <input type="hidden" name="op" value="reassign" /><button className="btn btn-ghost btn-s" type="submit">Reasignar</button>
            </form>
          )}
          {b.status === 'needs_review' && (
            <form action={bookingAction} style={{ marginBottom: '1rem' }}>
              <input type="hidden" name="id" value={id} /><input type="hidden" name="return" value={ret} />
              <input type="hidden" name="op" value="reviewed" /><button className="btn btn-red btn-s" type="submit">Aceptar y confirmar (emite factura y email)</button>
            </form>
          )}
          {['paid', 'needs_review', 'pending', 'requested'].includes(b.status) && (
            <div style={{ marginBottom: '1rem', display: 'grid', gap: '.5rem' }}>
              {(['paid', 'needs_review'].includes(b.status) ? (['cancel_refund', 'cancel'] as const) : (['cancel'] as const)).map((op) => (
                <form key={op} action={bookingAction} className="inline-form">
                  <input type="hidden" name="id" value={id} /><input type="hidden" name="return" value={ret} /><input type="hidden" name="op" value={op} />
                  <label>Motivo<input name="reason" required placeholder="Personal no disponible" /></label>
                  <button className={`btn btn-s ${op === 'cancel_refund' ? 'btn-red' : 'btn-ghost'}`} type="submit">
                    {op === 'cancel_refund' ? 'Cancelar y reembolsar' : b.status === 'requested' ? 'Anular pre-reserva (sin email)' : b.status === 'pending' ? 'Cancelar (libera el turno)' : 'Cancelar sin reembolso'}
                  </button>
                </form>
              ))}
            </div>
          )}
          {b.tax_id && (
            <div className="card" style={{ background: '#faf7f3' }}>
              <strong>Factura completa solicitada</strong>
              <p>{b.fiscal_name} · {b.tax_id} · {b.fiscal_address}</p>
              {!b.fiscal_processed && (
                <form action={bookingAction}><input type="hidden" name="id" value={id} /><input type="hidden" name="return" value={ret} /><input type="hidden" name="op" value="full_invoice" /><button className="btn btn-ghost btn-s" type="submit">Emitir factura completa (canje)</button></form>
              )}
            </div>
          )}
          <h2>Facturas</h2>
          {invoices.length ? (
            <ul>{invoices.map((i) => <li key={i.id}><a href={`/api/admin/invoices/${i.id}`}>{i.code}</a> · {i.kind}</li>)}</ul>
          ) : <p className="fine">Sin facturas.</p>}
          <h2>Registro</h2>
          <ul className="fine">{log.map((l, i) => <li key={i}>{new Date(l.at).toLocaleString('es-ES', { timeZone: 'Europe/Madrid' })} · {l.action}</li>)}</ul>
        </section>
      </div>
    </AdminShell>
  );
}
