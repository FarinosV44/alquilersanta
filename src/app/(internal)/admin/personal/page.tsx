import { requireUser } from '@/lib/auth-next';
import { q } from '@/lib/db';
import { AdminShell } from '@/components/AdminShell';
import { createUserAction, userStatusAction } from '../actions';

export const dynamic = 'force-dynamic';

export default async function Personal({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  const user = await requireUser('manage', '/admin/personal');
  const flash = await searchParams;
  const users = await q(`select u.*, (select count(*) from slot_coverage sc where sc.user_id=u.id)::int as slots,
    (select count(*) from bookings b where b.assigned_user_id=u.id and b.status in ('paid','needs_review'))::int as visits from users u order by u.role, u.name`);
  return (
    <AdminShell user={user} current="/admin/personal" flash={flash}>
      <h1>Personal</h1>
      <section className="card">
        <table className="tbl">
          <thead><tr><th>Nombre</th><th>Email</th><th>Rol</th><th>Turnos cubiertos</th><th>Visitas</th><th>Acceso</th></tr></thead>
          <tbody>
            {users.map((u) => (
              <tr key={u.id}>
                <td>{u.name}<br /><span className="fine">{u.phone}</span></td>
                <td>{u.email}</td>
                <td>{u.role}</td>
                <td>{u.slots}</td>
                <td>{u.visits}</td>
                <td>
                  <span className={`badge b-${u.active ? 'open' : 'closed'}`}>{u.active ? 'activo' : 'revocado'}</span>
                  {user.role === 'admin' && u.id !== user.id && (
                    <form action={userStatusAction} style={{ display: 'inline' }}>
                      <input type="hidden" name="id" value={u.id} /><input type="hidden" name="active" value={u.active ? '0' : '1'} />
                      <button className="btn-link" type="submit">{u.active ? 'Revocar' : 'Reactivar'}</button>
                    </form>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      {user.role === 'admin' && (
        <section className="card">
          <h2 style={{ marginTop: 0 }}>Dar de alta</h2>
          <form action={createUserAction} className="inline-form">
            <label>Nombre<input name="name" required /></label>
            <label>Email<input name="email" type="email" required /></label>
            <label>Móvil<input name="phone" /></label>
            <label>Rol<select name="role"><option value="interpreter">Intérprete</option><option value="coordinator">Coordinación</option><option value="admin">Administración</option></select></label>
            <label>Contraseña inicial<input name="password" type="password" minLength={10} required /></label>
            <button className="btn btn-red btn-s" type="submit">Dar de alta</button>
          </form>
          <p className="fine">Los intérpretes solo ven su agenda y las cartas de sus visitas asignadas. Revocar cierra sus sesiones al momento.</p>
        </section>
      )}
    </AdminShell>
  );
}
