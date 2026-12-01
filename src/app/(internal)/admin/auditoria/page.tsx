import { requireUser } from '@/lib/auth-next';
import { q } from '@/lib/db';
import { AdminShell } from '@/components/AdminShell';

export const dynamic = 'force-dynamic';

export default async function Audit() {
  const user = await requireUser('manage', '/admin/auditoria');
  const rows = await q('select a.*, u.name from audit_log a left join users u on u.id=a.user_id order by a.at desc limit 300');
  return (
    <AdminShell user={user} current="/admin/auditoria">
      <h1>Registro de cambios operativos</h1>
      <section className="card tbl-wrap">
        <table className="tbl">
          <thead><tr><th>Fecha</th><th>Persona</th><th>Acción</th><th>Entidad</th><th>Detalle</th></tr></thead>
          <tbody>{rows.map((r) => (
            <tr key={r.id}><td>{new Date(r.at).toLocaleString('es-ES', { timeZone: 'Europe/Madrid' })}</td><td>{r.name || 'sistema'}</td><td>{r.action}</td><td>{r.entity} {r.entity_id?.slice(0, 8)}</td><td><code style={{ fontSize: '.8rem' }}>{JSON.stringify(r.details).slice(0, 220)}</code></td></tr>
          ))}</tbody>
        </table>
      </section>
    </AdminShell>
  );
}
