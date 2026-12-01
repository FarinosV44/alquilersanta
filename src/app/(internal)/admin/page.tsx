import Link from 'next/link';
import { requireUser } from '@/lib/auth-next';
import { q } from '@/lib/db';
import { AdminShell } from '@/components/AdminShell';
import { createCampaignAction, updateCampaignAction, salesAction, createLocalityAction, updateLocalityAction, addDayAction, resolveAlertAction } from './actions';
import { formatEur } from '@/lib/money';

export const dynamic = 'force-dynamic';

export default async function AdminHome({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  const user = await requireUser('manage', '/admin');
  const flash = await searchParams;
  const campaigns = await q('select * from campaigns order by created_at desc');
  const localities = await q('select * from localities order by sort_order, name');
  const days = await q(`
    select d.id, d.campaign_id, d.locality_id, to_char(d.service_date,'DD/MM/YYYY') as date, d.open, l.name as locality, l.active as locality_active,
      count(s.*)::int as slots,
      count(s.*) filter (where s.status='open' and s.capacity>0)::int as open_slots,
      coalesce(sum(s.capacity),0)::int as capacity,
      (select count(*) from bookings b join slots x on x.id=b.slot_id where x.service_day_id=d.id and b.status='pending')::int as held,
      (select count(*) from bookings b join slots x on x.id=b.slot_id where x.service_day_id=d.id and b.status in ('paid','needs_review'))::int as paid,
      (select coalesce(sum(b.price_cents),0) from bookings b join slots x on x.id=b.slot_id where x.service_day_id=d.id and b.status='paid')::int as revenue
    from service_days d join localities l on l.id=d.locality_id left join slots s on s.service_day_id=d.id
    group by d.id, l.name, l.active, l.sort_order order by d.service_date, l.sort_order`);
  const alerts = await q("select * from alerts where resolved_at is null order by at desc limit 30");

  return (
    <AdminShell user={user} current="/admin" flash={flash}>
      <h1>Campañas y calendarios</h1>
      {alerts.length > 0 && (
        <section className="card" aria-labelledby="al">
          <h2 id="al" style={{ marginTop: 0 }}>Alertas abiertas ({alerts.length})</h2>
          <ul style={{ paddingLeft: '1rem' }}>
            {alerts.map((a) => (
              <li key={a.id} style={{ marginBottom: '.4rem' }}>
                <span className={`badge b-${a.level}`}>{a.level}</span> {a.code}: {a.message}{' '}
                {a.booking_id && <Link href={`/admin/reservas/${a.booking_id}`}>ver reserva</Link>}
                <form action={resolveAlertAction} style={{ display: 'inline' }}>
                  <input type="hidden" name="id" value={a.id} />
                  <button className="btn-link" type="submit">Resolver</button>
                </form>
              </li>
            ))}
          </ul>
        </section>
      )}

      {campaigns.map((c) => (
        <section className="card" key={c.id}>
          <h2 style={{ marginTop: 0 }}>
            {c.name} <span className={`badge b-${c.status === 'active' ? 'open' : 'closed'}`}>{c.status}</span>{' '}
            <span className={`badge b-${c.sales_enabled ? 'open' : 'closed'}`}>{c.sales_enabled ? 'venta abierta' : 'venta cerrada'}</span>
          </h2>
          <div className="tbl-wrap">
            <table className="tbl">
              <thead><tr><th>Localidad</th><th>Fecha comercial</th><th>Jornada</th><th>Turnos abiertos</th><th>Capacidad</th><th>Retenidas</th><th>Pagadas</th><th>Cobrado</th><th></th></tr></thead>
              <tbody>
                {days.filter((d) => d.campaign_id === c.id).map((d) => (
                  <tr key={d.id}>
                    <td>{d.locality} {!d.locality_active && <span className="badge b-closed">cerrada</span>}</td>
                    <td>{d.date}</td>
                    <td><span className={`badge b-${d.open ? 'open' : 'closed'}`}>{d.open ? 'abierta' : 'cerrada'}</span></td>
                    <td>{d.open_slots} / {d.slots}</td>
                    <td>{d.capacity}</td>
                    <td>{d.held}</td>
                    <td>{d.paid}</td>
                    <td>{formatEur(d.revenue)}</td>
                    <td><Link href={`/admin/jornada/${d.id}`}>Gestionar turnos</Link></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {user.role === 'admin' && (
            <div className="grid-2" style={{ marginTop: '1rem' }}>
              <form action={updateCampaignAction} className="inline-form">
                <input type="hidden" name="id" value={c.id} />
                <label>Estado<select name="status" defaultValue={c.status}><option value="draft">borrador</option><option value="active">activa</option><option value="archived">archivada</option></select></label>
                <label>Cierre online (min antes)<input name="online_cutoff_minutes" type="number" min={0} defaultValue={c.online_cutoff_minutes} style={{ width: 90 }} /></label>
                <label>Retención (min ≥30)<input name="hold_minutes" type="number" min={30} defaultValue={c.hold_minutes} style={{ width: 80 }} /></label>
                <label>Margen desplazamiento (min)<input name="travel_buffer_minutes" type="number" min={0} defaultValue={c.travel_buffer_minutes} style={{ width: 80 }} /></label>
                <label>IVA (%)<input name="vat_rate" type="text" defaultValue={String(c.vat_rate_bp / 100).replace('.', ',')} style={{ width: 70 }} /></label>
                <button className="btn btn-ghost btn-s" type="submit">Guardar</button>
              </form>
              <form action={salesAction} className="inline-form">
                <input type="hidden" name="id" value={c.id} />
                <input type="hidden" name="enabled" value={c.sales_enabled ? '0' : '1'} />
                <button className={`btn btn-s ${c.sales_enabled ? 'btn-ghost' : 'btn-red'}`} type="submit">{c.sales_enabled ? 'Cerrar venta online' : 'Abrir venta online'}</button>
                <span className="fine">Cerrar la venta no cancela reservas confirmadas.</span>
              </form>
            </div>
          )}
          <form action={addDayAction} className="inline-form" style={{ marginTop: '1rem' }}>
            <input type="hidden" name="campaign_id" value={c.id} />
            <label>Localidad<select name="locality_id" required>{localities.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select></label>
            <label>Fecha comercial<input name="service_date" type="date" required defaultValue="2026-12-24" /></label>
            <label>Desde<input name="window_start" type="time" defaultValue="20:00" /></label>
            <label>Hasta<input name="window_end" type="time" defaultValue="01:30" /></label>
            <button className="btn btn-ghost btn-s" type="submit">Añadir jornada y generar turnos</button>
          </form>
        </section>
      ))}

      <div className="grid-2">
        <section className="card">
          <h2 style={{ marginTop: 0 }}>Localidades y cobertura</h2>
          <table className="tbl">
            <thead><tr><th>Localidad</th><th>CP y zonas excluidas</th><th></th></tr></thead>
            <tbody>
              {localities.map((l) => (
                <tr key={l.id}>
                  <td>{l.name}<br /><code>{l.slug}</code></td>
                  <td>
                    <form action={updateLocalityAction} className="inline-form">
                      <input type="hidden" name="id" value={l.id} />
                      <label>CP<input name="postal_codes" defaultValue={l.postal_codes.join(', ')} style={{ width: 120 }} /></label>
                      <label>Excluidas<input name="excluded_terms" defaultValue={l.excluded_terms.join(', ')} style={{ width: 160 }} /></label>
                      <button className="btn-link" type="submit">Guardar</button>
                    </form>
                  </td>
                  <td>
                    <form action={updateLocalityAction}>
                      <input type="hidden" name="id" value={l.id} />
                      <input type="hidden" name="active" value={l.active ? '0' : '1'} />
                      <button className={`btn btn-s ${l.active ? 'btn-ghost' : 'btn-red'}`} type="submit">{l.active ? 'Cerrar' : 'Abrir'}</button>
                    </form>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <form action={createLocalityAction} className="inline-form" style={{ marginTop: '1rem' }}>
            <label>Nombre<input name="name" required /></label>
            <label>Nombre en valenciano<input name="name_ca" /></label>
            <label>Slug<input name="slug" required pattern="[a-z0-9-]+" style={{ width: 130 }} /></label>
            <label>CP (comas)<input name="postal_codes" required style={{ width: 110 }} /></label>
            <label>Zonas excluidas<input name="excluded_terms" /></label>
            <button className="btn btn-ghost btn-s" type="submit">Añadir localidad</button>
          </form>
        </section>
        {user.role === 'admin' && (
          <section className="card">
            <h2 style={{ marginTop: 0 }}>Nueva campaña</h2>
            <form action={createCampaignAction} className="inline-form">
              <label>Nombre<input name="name" required placeholder="Reyes 2027" /></label>
              <label>Slug<input name="slug" required pattern="[a-z0-9-]+" placeholder="reyes-2027" /></label>
              <button className="btn btn-ghost btn-s" type="submit">Crear</button>
            </form>
            <p className="fine">Nace en borrador con la venta cerrada y las tarifas por tramos de Nochebuena (editables por turno).</p>
          </section>
        )}
      </div>
    </AdminShell>
  );
}
