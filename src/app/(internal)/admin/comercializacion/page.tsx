import Link from 'next/link';
import { requireUser } from '@/lib/auth-next';
import { q, q1 } from '@/lib/db';
import { AdminShell } from '@/components/AdminShell';
import { formatEur } from '@/lib/money';
import { localHHMM } from '@/lib/time';
import { whatsappLink, requestConfirmMessage } from '@/lib/handover';
import { decisionLabel } from '@/lib/email';
import { getManualPayment, bookingRef } from '@/lib/settings';
import { acceptAllAction, bookingModeAction, manualPaymentAction, bookingAction } from '../actions';
import type { Lang } from '@/lib/i18n';
import { PhoneApp } from '@/components/PhoneApp';

export const dynamic = 'force-dynamic';

const TAKEN = `('requested','pending','paid','needs_review')`;
const dt = (d: Date | string) => new Date(d).toLocaleString('es-ES', { timeZone: 'Europe/Madrid', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0);

export default async function Comercializacion({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  const user = await requireUser('admin', '/admin/comercializacion');
  const flash = await searchParams;
  const camp = await q1(
    `select id, name, booking_mode, payment_method, payment_window_hours, sales_enabled, to_char(decision_date,'YYYY-MM-DD') as decision_date
       from campaigns where status = 'active' order by created_at desc limit 1`,
  );
  if (!camp) {
    return (
      <AdminShell user={user} current="/admin/comercializacion" flash={flash}>
        <h1>Comercialización</h1>
        <p>No hay ninguna campaña activa.</p>
      </AdminShell>
    );
  }
  const cid = camp.id;
  const [k] = await q(
    `select count(*) filter (where b.status = 'requested')::int as requested,
            count(*) filter (where b.status = 'requested' and b.contacted_at is null)::int as unconfirmed,
            count(*) filter (where b.status = 'requested' and b.contacted_at is null and b.created_at < now() - interval '24 hours')::int as late,
            count(*) filter (where b.status = 'pending')::int as accepted,
            count(*) filter (where b.status in ('paid','needs_review'))::int as paid,
            count(*) filter (where b.status in ('rejected','cancelled','expired','refunded'))::int as lost,
            coalesce(sum(b.price_cents) filter (where b.status in ${TAKEN}), 0)::int as in_play,
            coalesce(sum(b.price_cents) filter (where b.status = 'paid'), 0)::int as collected,
            count(*) filter (where b.status in ${TAKEN} and b.modality = 'carta')::int as carta,
            count(*) filter (where b.status in ${TAKEN} and b.modality = 'secreta')::int as secreta,
            count(*) filter (where b.created_at > now() - interval '24 hours')::int as last24
       from bookings b join slots s on s.id = b.slot_id join service_days d on d.id = s.service_day_id where d.campaign_id = $1`,
    [cid],
  );
  const cap = await q1<{ capacity: number; slots: number }>(
    `select coalesce(sum(s.capacity),0)::int as capacity, count(*)::int as slots
       from slots s join service_days d on d.id=s.service_day_id join localities l on l.id=d.locality_id
      where d.campaign_id=$1 and s.status='open' and d.open and l.active`,
    [cid],
  );
  const capacity = cap?.capacity || 0;
  const taken = k.requested + k.accepted + k.paid;
  const fullValue = await q1<{ v: number }>(
    `select coalesce(sum(s.price_cents * s.capacity),0)::bigint as v from slots s join service_days d on d.id=s.service_day_id join localities l on l.id=d.locality_id
      where d.campaign_id=$1 and s.status='open' and d.open and l.active`,
    [cid],
  );

  const byLocality = await q(
    `select l.id, l.name,
            (select coalesce(sum(s.capacity),0) from slots s join service_days d on d.id=s.service_day_id where d.locality_id=l.id and d.campaign_id=$1 and s.status='open' and d.open)::int as capacity,
            count(b.id) filter (where b.status='requested')::int as requested,
            count(b.id) filter (where b.status='pending')::int as accepted,
            count(b.id) filter (where b.status in ('paid','needs_review'))::int as paid,
            coalesce(sum(b.price_cents) filter (where b.status in ${TAKEN}),0)::int as amount
       from localities l
       left join service_days d on d.locality_id=l.id and d.campaign_id=$1
       left join slots s on s.service_day_id=d.id
       left join bookings b on b.slot_id=s.id
      where l.active group by l.id order by l.sort_order`,
    [cid],
  );
  const byTier = await q(
    `select s.price_cents, min(s.starts_at) as first, max(s.starts_at) as last, sum(s.capacity)::int as capacity,
            (select count(*) from bookings b join slots s2 on s2.id=b.slot_id join service_days d2 on d2.id=s2.service_day_id
              where d2.campaign_id=$1 and s2.price_cents=s.price_cents and b.status in ${TAKEN})::int as taken
       from slots s join service_days d on d.id=s.service_day_id where d.campaign_id=$1 and s.status='open' and d.open
      group by s.price_cents order by min(s.starts_at)`,
    [cid],
  );
  const byDay = await q(
    `select to_char(g.day,'DD/MM') as label, to_char(g.day,'DD') as short, count(b.id)::int as n
       from generate_series((now() at time zone 'Europe/Madrid')::date - 13, (now() at time zone 'Europe/Madrid')::date, interval '1 day') g(day)
       left join (bookings b join slots s on s.id=b.slot_id join service_days d on d.id=s.service_day_id and d.campaign_id=$1)
         on (b.created_at at time zone 'Europe/Madrid')::date = g.day::date
      group by g.day order by g.day`,
    [cid],
  );
  const maxDay = Math.max(1, ...byDay.map((d) => d.n));
  const list = await q(
    `select b.id, b.status, b.lang, b.modality, b.adult_name, b.phone, b.email, b.price_cents, b.created_at, b.contacted_at, b.hold_expires_at,
            s.starts_at, l.name as locality, l.name_ca
       from bookings b join slots s on s.id=b.slot_id join service_days d on d.id=s.service_day_id join localities l on l.id=d.locality_id
      where d.campaign_id=$1 and b.status in ('requested','pending')
      order by (b.status='requested' and b.contacted_at is null) desc, b.created_at desc limit 200`,
    [cid],
  );
  const mp = await getManualPayment();

  return (
    <AdminShell user={user} current="/admin/comercializacion" flash={flash}>
      <h1>Comercialización · {camp.name}</h1>
      <p className="fine">
        {camp.booking_mode === 'request' ? 'Pre-reserva sin cobro' : 'Pago al reservar'} · confirmación el {decisionLabel(camp.decision_date, 'es')} ·{' '}
        pago por {camp.payment_method === 'manual' ? 'Bizum o transferencia' : 'tarjeta (Stripe)'} · venta {camp.sales_enabled ? 'abierta' : 'cerrada'} ·{' '}
        <a href="/api/admin/export">Descargar todo en CSV</a>
      </p>

      <PhoneApp />

      <div className="kpis">
        <div className="kpi"><span>Turnos ocupados</span><strong>{taken} de {capacity}</strong><em>{pct(taken, capacity)} %</em><i style={{ width: `${pct(taken, capacity)}%` }} /></div>
        <div className="kpi"><span>Pre-reservas por aceptar</span><strong>{k.requested}</strong><em>{k.unconfirmed} sin confirmar a la familia{k.late ? ` · ${k.late} con más de 24 h` : ''}</em></div>
        <div className="kpi"><span>Aceptadas, pendientes de pago</span><strong>{k.accepted}</strong></div>
        <div className="kpi"><span>Pagadas</span><strong>{k.paid}</strong><em>{formatEur(k.collected)} cobrados</em></div>
        <div className="kpi"><span>Importe en juego</span><strong>{formatEur(k.in_play)}</strong><em>de {formatEur(Number(fullValue?.v || 0))} con todo lleno</em></div>
        <div className="kpi"><span>Últimas 24 h</span><strong>{k.last24}</strong><em>{k.carta} carta · {k.secreta} secreta · {k.lost} perdidas</em></div>
      </div>

      <div className="grid-2">
        <section className="card">
          <h2 style={{ marginTop: 0 }}>Por localidad</h2>
          <div className="tbl-wrap">
            <table className="tbl">
              <thead><tr><th>Localidad</th><th>Ocupación</th><th>Pre-res.</th><th>Aceptadas</th><th>Pagadas</th><th>Importe</th></tr></thead>
              <tbody>
                {byLocality.map((l) => {
                  const t = l.requested + l.accepted + l.paid;
                  return (
                    <tr key={l.id}>
                      <td>{l.name}</td>
                      <td><span className="meter"><i style={{ width: `${pct(t, l.capacity)}%` }} /></span> {t}/{l.capacity}</td>
                      <td>{l.requested}</td><td>{l.accepted}</td><td>{l.paid}</td><td>{formatEur(l.amount)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
        <section className="card">
          <h2 style={{ marginTop: 0 }}>Por franja</h2>
          <div className="tbl-wrap">
            <table className="tbl">
              <thead><tr><th>Franja</th><th>Precio</th><th>Ocupación</th></tr></thead>
              <tbody>
                {byTier.map((r) => (
                  <tr key={r.price_cents}>
                    <td>{localHHMM(new Date(r.first))} – {localHHMM(new Date(r.last))}</td>
                    <td>{formatEur(r.price_cents)}</td>
                    <td><span className="meter"><i style={{ width: `${pct(r.taken, r.capacity)}%` }} /></span> {r.taken}/{r.capacity}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <h2>Pre-reservas por día</h2>
          <div className="days" role="img" aria-label="Pre-reservas recibidas en los últimos 14 días">
            {byDay.map((d) => (
              <div key={d.label} title={`${d.label}: ${d.n}`}>
                <b style={{ height: `${(d.n / maxDay) * 100}%` }}>{d.n || ''}</b>
                <span>{d.short}</span>
              </div>
            ))}
          </div>
        </section>
      </div>

      <section className="card">
        <h2 style={{ marginTop: 0 }}>Pre-reservas y pagos pendientes ({list.length})</h2>
        {list.length === 0 ? (
          <p className="fine">Todavía no hay pre-reservas.</p>
        ) : (
          <div className="tbl-wrap">
            <table className="tbl">
              <thead><tr><th>Recibida</th><th>Turno</th><th>Familia</th><th>Visita</th><th>Estado</th><th></th></tr></thead>
              <tbody>
                {list.map((b) => {
                  const lang = (b.lang === 'ca' ? 'ca' : 'es') as Lang;
                  const late = !b.contacted_at && Date.now() - new Date(b.created_at).getTime() > 86_400_000;
                  const wa = whatsappLink(b.phone, requestConfirmMessage(lang, b.adult_name, { time: localHHMM(new Date(b.starts_at)), locality: lang === 'ca' && b.name_ca ? b.name_ca : b.locality, decision: decisionLabel(camp.decision_date, lang) }));
                  return (
                    <tr key={b.id}>
                      <td>{dt(b.created_at)}</td>
                      <td>{b.locality} · {localHHMM(new Date(b.starts_at))}</td>
                      <td>{b.adult_name}<br /><a href={`tel:${b.phone}`}>{b.phone}</a> · <span className="fine">{b.email}</span></td>
                      <td>{b.modality} · {formatEur(b.price_cents)}<br /><span className="fine">{bookingRef(b.id)}</span></td>
                      <td>
                        {b.status === 'requested' ? (
                          b.contacted_at ? <span className="badge b-requested">confirmada a la familia</span> : <span className={`badge ${late ? 'b-needs_review' : 'b-pending'}`}>{late ? 'más de 24 h sin confirmar' : 'sin confirmar'}</span>
                        ) : (
                          <span className="badge b-pending">aceptada · pagar antes del {dt(b.hold_expires_at)}</span>
                        )}
                      </td>
                      <td style={{ whiteSpace: 'nowrap' }}>
                        <a className="btn btn-ghost btn-s" href={wa} target="_blank" rel="noopener">WhatsApp</a>{' '}
                        {b.status === 'requested' && !b.contacted_at && (
                          <form action={bookingAction} style={{ display: 'inline' }}>
                            <input type="hidden" name="id" value={b.id} /><input type="hidden" name="return" value="/admin/comercializacion" />
                            <input type="hidden" name="op" value="contacted" /><button className="btn btn-ghost btn-s" type="submit">Confirmada</button>
                          </form>
                        )}{' '}
                        <Link href={`/admin/reservas/${b.id}`}>Abrir</Link>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <div className="grid-2">
        <section className="card">
          <h2 style={{ marginTop: 0 }}>Aceptar pre-reservas</h2>
          <p className="fine">
            Pasa las pre-reservas a «aceptada» y envía a cada familia cómo pagar ({camp.payment_method === 'manual' ? 'Bizum o transferencia' : 'enlace de pago con tarjeta'}),
            con un plazo de {camp.payment_window_hours} h. También puedes aceptarlas una a una desde su ficha.
          </p>
          <form action={acceptAllAction} className="inline-form">
            <label>Localidad
              <select name="locality_id" defaultValue="">
                <option value="">Todas</option>
                {byLocality.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
              </select>
            </label>
            <label style={{ display: 'flex', gap: '.4rem', alignItems: 'center', fontWeight: 400 }}>
              <input type="checkbox" name="confirm" required /> Sí, enviar el email de pago
            </label>
            <button className="btn btn-red btn-s" type="submit">Aceptar {k.requested} pre-reservas</button>
          </form>
        </section>
        <section className="card">
          <h2 style={{ marginTop: 0 }}>Modo de reserva</h2>
          <form action={bookingModeAction} className="inline-form">
            <input type="hidden" name="id" value={cid} />
            <label>Al reservar
              <select name="booking_mode" defaultValue={camp.booking_mode}>
                <option value="request">Pre-reserva sin cobro</option>
                <option value="direct">Pago inmediato (solo tarjeta)</option>
              </select>
            </label>
            <label>Confirmar antes del<input type="date" name="decision_date" defaultValue={camp.decision_date} required /></label>
            <label>Plazo de pago (horas)<input type="number" name="payment_window_hours" min={1} max={240} defaultValue={camp.payment_window_hours} required style={{ width: '6rem' }} /></label>
            <label>Cómo se paga
              <select name="payment_method" defaultValue={camp.payment_method}>
                <option value="manual">Bizum o transferencia</option>
                <option value="stripe">Tarjeta (Stripe)</option>
              </select>
            </label>
            <button className="btn btn-ghost btn-s" type="submit">Guardar</button>
          </form>
        </section>
      </div>

      <section className="card">
        <h2 style={{ marginTop: 0 }}>Datos para Bizum y transferencia</h2>
        <p className="fine">Se muestran a la familia cuando aceptas su pre-reserva. Lo que dejes vacío no aparece. Si no hay ninguno, se le dice que le indicaréis cómo pagar por WhatsApp o email.</p>
        <form action={manualPaymentAction} className="inline-form">
          <label>Móvil para Bizum<input name="bizum_phone" defaultValue={mp.bizum_phone} inputMode="tel" /></label>
          <label>IBAN<input name="iban" defaultValue={mp.iban} style={{ minWidth: '18rem' }} /></label>
          <label>Titular<input name="holder" defaultValue={mp.holder} /></label>
          <label>Nota (opcional)<input name="note" defaultValue={mp.note} style={{ minWidth: '18rem' }} /></label>
          <button className="btn btn-ghost btn-s" type="submit">Guardar</button>
        </form>
      </section>
    </AdminShell>
  );
}
