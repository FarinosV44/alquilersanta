import Link from 'next/link';
import { notFound } from 'next/navigation';
import { requireUser } from '@/lib/auth-next';
import { q, q1 } from '@/lib/db';
import { AdminShell } from '@/components/AdminShell';
import { bookingAction } from '../../actions';
import { formatEur } from '@/lib/money';
import { localHHMM } from '@/lib/time';
import { HANDOVER_LABEL_ES, type HandoverPoint } from '@/lib/handover';

export const dynamic = 'force-dynamic';

export default async function BookingDetail({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ ok?: string; error?: string }> }) {
  const { id } = await params;
  const user = await requireUser('manage', `/admin/reservas/${id}`);
  const flash = await searchParams;
  const b = await q1(
    `select b.*, s.starts_at, l.name as locality, u.name as interpreter, p.*, f.tax_id, f.legal_name as fiscal_name, f.address as fiscal_address, f.processed_at as fiscal_processed
       from bookings b join slots s on s.id=b.slot_id join service_days d on d.id=s.service_day_id join localities l on l.id=d.locality_id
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
          {['paid', 'needs_review'].includes(b.status) && (
            <form action={bookingAction} className="inline-form" style={{ marginBottom: '1rem' }}>
              <input type="hidden" name="id" value={id} /><input type="hidden" name="return" value={ret} />
              <label>Reasignar a<select name="user_id">{cover.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select></label>
              <button className="btn btn-ghost btn-s" name="op" value="reassign">Reasignar</button>
            </form>
          )}
          {b.status === 'needs_review' && (
            <form action={bookingAction} style={{ marginBottom: '1rem' }}>
              <input type="hidden" name="id" value={id} /><input type="hidden" name="return" value={ret} />
              <button className="btn btn-red btn-s" name="op" value="reviewed">Aceptar y confirmar (emite factura y email)</button>
            </form>
          )}
          {['paid', 'needs_review', 'pending'].includes(b.status) && (
            <form action={bookingAction} className="inline-form" style={{ marginBottom: '1rem' }}>
              <input type="hidden" name="id" value={id} /><input type="hidden" name="return" value={ret} />
              <label>Motivo<input name="reason" required placeholder="Personal no disponible" /></label>
              {b.status !== 'pending' && <button className="btn btn-red btn-s" name="op" value="cancel_refund">Cancelar y reembolsar</button>}
              <button className="btn btn-ghost btn-s" name="op" value="cancel">{b.status === 'pending' ? 'Cancelar sesión de pago' : 'Cancelar sin reembolso'}</button>
            </form>
          )}
          {b.tax_id && (
            <div className="card" style={{ background: '#faf7f3' }}>
              <strong>Factura completa solicitada</strong>
              <p>{b.fiscal_name} · {b.tax_id} · {b.fiscal_address}</p>
              {!b.fiscal_processed && (
                <form action={bookingAction}><input type="hidden" name="id" value={id} /><input type="hidden" name="return" value={ret} /><button className="btn btn-ghost btn-s" name="op" value="full_invoice">Emitir factura completa (canje)</button></form>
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
