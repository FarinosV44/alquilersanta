import { requireUser } from '@/lib/auth-next';
import { q } from '@/lib/db';
import { AdminShell } from '@/components/AdminShell';

export const dynamic = 'force-dynamic';

export default async function Emails({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string; id?: string }> }) {
  const user = await requireUser('manage', '/admin/emails');
  const sp = await searchParams;
  const rows = await q('select id, kind, to_email, subject, status, error, created_at, sent_at from email_outbox order by created_at desc limit 200');
  const sel = sp.id ? (await q('select * from email_outbox where id=$1', [sp.id]))[0] : null;
  return (
    <AdminShell user={user} current="/admin/emails" flash={sp}>
      <h1>Bandeja de salida</h1>
      <p className="fine">Con EMAIL_TRANSPORT=log los emails quedan aquí sin enviarse fuera (modo de prueba).</p>
      <div className="grid-2">
        <section className="card tbl-wrap">
          <table className="tbl">
            <thead><tr><th>Fecha</th><th>Tipo</th><th>Para</th><th>Asunto</th><th>Estado</th></tr></thead>
            <tbody>{rows.map((r) => (
              <tr key={r.id}><td>{new Date(r.created_at).toLocaleString('es-ES', { timeZone: 'Europe/Madrid' })}</td><td>{r.kind}</td><td>{r.to_email}</td><td><a href={`/admin/emails?id=${r.id}`}>{r.subject}</a></td><td><span className={`badge b-${r.status === 'sent' ? 'open' : r.status === 'failed' ? 'needs_review' : 'pending'}`}>{r.status}</span></td></tr>
            ))}</tbody>
          </table>
        </section>
        {sel && (
          <section className="card">
            <h2 style={{ marginTop: 0 }}>{sel.subject}</h2>
            <iframe title="Vista del email" srcDoc={sel.html} sandbox="" style={{ width: '100%', height: 640, border: '1px solid var(--linea)', borderRadius: 8, background: '#fff' }} />
          </section>
        )}
      </div>
    </AdminShell>
  );
}
