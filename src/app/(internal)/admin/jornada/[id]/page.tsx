import Link from 'next/link';
import { notFound } from 'next/navigation';
import { requireUser } from '@/lib/auth-next';
import { q, q1 } from '@/lib/db';
import { AdminShell } from '@/components/AdminShell';
import { slotsAction, dayOpenAction } from '../../actions';
import { formatEur } from '@/lib/money';
import { localHHMM } from '@/lib/time';

export const dynamic = 'force-dynamic';

export default async function DayPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ ok?: string; error?: string }> }) {
  const { id } = await params;
  const user = await requireUser('manage', `/admin/jornada/${id}`);
  const flash = await searchParams;
  const day = await q1(
    `select d.*, to_char(d.service_date,'DD/MM/YYYY') as date, l.name as locality, l.active as locality_active, c.name as campaign, c.timezone
       from service_days d join localities l on l.id=d.locality_id join campaigns c on c.id=d.campaign_id where d.id=$1`,
    [id],
  );
  if (!day) notFound();
  const slots = await q(
    `select s.*,
       (select count(*) from bookings b where b.slot_id=s.id and b.status='pending')::int as held,
       (select count(*) from bookings b where b.slot_id=s.id and b.status in ('paid','needs_review'))::int as paid,
       (select string_agg(u.name, ', ' order by u.name) from slot_coverage sc join users u on u.id=sc.user_id where sc.slot_id=s.id) as staff
     from slots s where s.service_day_id=$1 order by s.starts_at`,
    [id],
  );
  const interpreters = await q("select id, name from users where role='interpreter' and active order by name");
  return (
    <AdminShell user={user} current="/admin" flash={flash}>
      <p><Link href="/admin">← Calendarios</Link></p>
      <h1>{day.locality} · {day.date} <span className="fine">({day.campaign})</span></h1>
      <form action={dayOpenAction} className="inline-form" style={{ marginBottom: '1rem' }}>
        <input type="hidden" name="id" value={id} />
        <input type="hidden" name="open" value={day.open ? '0' : '1'} />
        <span className={`badge b-${day.open ? 'open' : 'closed'}`}>Jornada {day.open ? 'abierta' : 'cerrada'}</span>
        <button className={`btn btn-s ${day.open ? 'btn-ghost' : 'btn-red'}`} type="submit">{day.open ? 'Cerrar jornada' : 'Abrir jornada'}</button>
        {!day.locality_active && <span className="badge b-closed">Localidad cerrada</span>}
      </form>
      <form action={slotsAction} className="card">
        <input type="hidden" name="day_id" value={id} />
        <div className="tbl-wrap">
          <table className="tbl">
            <thead><tr><th><span className="visually-hidden">Seleccionar</span></th><th>Inicio</th><th>Estado</th><th>Precio</th><th>Capacidad</th><th>Retenidas</th><th>Pagadas</th><th>Intérpretes</th></tr></thead>
            <tbody>
              {slots.map((s, i) => {
                const t = localHHMM(new Date(s.starts_at), day.timezone);
                const midnight = i > 0 && t < '12:00' && localHHMM(new Date(slots[i - 1].starts_at), day.timezone) >= '12:00';
                return (
                  <tr key={s.id} style={midnight ? { borderTop: '3px dashed var(--abeto)' } : undefined}>
                    <td><input type="checkbox" name="slot" value={s.id} aria-label={`Turno ${t}`} /></td>
                    <td><strong>{t}</strong>{t < '12:00' ? ' (25)' : ''}</td>
                    <td><span className={`badge b-${s.status}`}>{s.status === 'blocked' ? `bloqueado: ${s.block_reason}` : s.status}</span></td>
                    <td>{formatEur(s.price_cents)}</td>
                    <td>{s.capacity}</td>
                    <td>{s.held}</td>
                    <td>{s.paid}</td>
                    <td>{s.staff || <span className="fine">sin personal</span>}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <h2>Acción sobre los turnos marcados</h2>
        <div className="inline-form">
          <button className="btn btn-red btn-s" name="op" value="open">Abrir</button>
          <button className="btn btn-ghost btn-s" name="op" value="close">Cerrar</button>
          <label>Motivo<input name="reason" placeholder="Desplazamiento" /></label>
          <button className="btn btn-ghost btn-s" name="op" value="block">Bloquear</button>
          <label>Precio final (€)<input name="price" inputMode="decimal" style={{ width: 90 }} /></label>
          <button className="btn btn-ghost btn-s" name="op" value="price">Cambiar precio</button>
          <label>Capacidad<input name="capacity" type="number" min={0} style={{ width: 70 }} /></label>
          <button className="btn btn-ghost btn-s" name="op" value="capacity">Fijar capacidad</button>
          <button className="btn btn-ghost btn-s" name="op" value="expire">Expirar sesiones activas</button>
        </div>
        <div className="inline-form" style={{ marginTop: '.8rem' }}>
          <label>Intérprete<select name="user_id">{interpreters.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select></label>
          <button className="btn btn-ghost btn-s" name="op" value="coverage">Asignar a turnos</button>
          <button className="btn btn-ghost btn-s" name="op" value="uncoverage">Retirar de turnos</button>
        </div>
        <p className="fine">
          La capacidad no puede superar los intérpretes asignados ni bajar de lo comprometido. Un intérprete no puede cubrir turnos solapados ni turnos de otra localidad sin el margen de desplazamiento.
          Cambiar el precio solo afecta a reservas nuevas. Cerrar o bloquear corta nuevas retenciones y conserva las reservas pagadas.
        </p>
      </form>
    </AdminShell>
  );
}
