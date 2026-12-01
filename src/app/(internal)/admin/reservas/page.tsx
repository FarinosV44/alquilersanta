import Link from 'next/link';
import { requireUser } from '@/lib/auth-next';
import { q } from '@/lib/db';
import { AdminShell } from '@/components/AdminShell';
import { formatEur } from '@/lib/money';
import { localHHMM } from '@/lib/time';

export const dynamic = 'force-dynamic';

const ROW = `select b.id, b.status, b.modality, b.adult_name, b.phone, b.price_cents, b.hold_expires_at, b.created_at, b.review_reason, b.gifts_status, b.visit_status,
  s.starts_at, l.name as locality, u.name as interpreter, (select count(*) from letter_files lf where lf.booking_id=b.id)::int as letters,
  exists(select 1 from booking_fiscal f where f.booking_id=b.id and f.processed_at is null) as fiscal_pending
  from bookings b join slots s on s.id=b.slot_id join service_days d on d.id=s.service_day_id join localities l on l.id=d.locality_id left join users u on u.id=b.assigned_user_id`;

function Table({ rows, kind }: { rows: any[]; kind: 'paid' | 'pending' | 'other' }) {
  if (!rows.length) return <p className="fine">Ninguna.</p>;
  return (
    <div className="tbl-wrap">
      <table className="tbl">
        <thead><tr><th>Turno</th><th>Localidad</th><th>Estado</th><th>Visita</th><th>Adulto</th><th>Importe</th>{kind === 'paid' ? <><th>Intérprete</th><th>Regalos</th></> : <th>{kind === 'pending' ? 'Retención hasta' : 'Motivo'}</th>}<th></th></tr></thead>
        <tbody>
          {rows.map((b) => (
            <tr key={b.id}>
              <td>{localHHMM(new Date(b.starts_at))}</td>
              <td>{b.locality}</td>
              <td><span className={`badge b-${b.status}`}>{b.status}</span>{b.fiscal_pending && <> <span className="badge b-pending">factura completa</span></>}</td>
              <td>{b.modality}{b.letters ? ` · ${b.letters} carta(s)` : ''}</td>
              <td>{b.adult_name}<br /><span className="fine">{b.phone}</span></td>
              <td>{formatEur(b.price_cents)}</td>
              {kind === 'paid' ? (
                <><td>{b.interpreter || <span className="badge b-needs_review">sin asignar</span>}</td><td>{b.gifts_status}</td></>
              ) : (
                <td>{kind === 'pending' ? new Date(b.hold_expires_at).toLocaleTimeString('es-ES', { timeZone: 'Europe/Madrid' }) : b.review_reason}</td>
              )}
              <td><Link href={`/admin/reservas/${b.id}`}>Abrir</Link></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default async function Reservas({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  const user = await requireUser('manage', '/admin/reservas');
  const flash = await searchParams;
  const paid = await q(`${ROW} where b.status in ('paid','needs_review') order by s.starts_at, l.sort_order`);
  const pending = await q(`${ROW} where b.status = 'pending' order by b.hold_expires_at`);
  const other = await q(`${ROW} where b.status in ('expired','cancelled','refunded') order by b.updated_at desc limit 100`);
  return (
    <AdminShell user={user} current="/admin/reservas" flash={flash}>
      <h1>Reservas</h1>
      <section className="card"><h2 style={{ marginTop: 0 }}>Pagadas y en revisión ({paid.length})</h2><Table rows={paid} kind="paid" /></section>
      <section className="card"><h2 style={{ marginTop: 0 }}>Sesiones de pago activas ({pending.length})</h2><Table rows={pending} kind="pending" /></section>
      <section className="card"><h2 style={{ marginTop: 0 }}>Caducadas, canceladas y reembolsadas</h2><Table rows={other} kind="other" /></section>
    </AdminShell>
  );
}
