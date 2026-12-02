import Link from 'next/link';
import type { User } from '@/lib/auth';
import { logoutAction } from '@/app/(internal)/admin/actions';
import { getIssuer, issuerMissing } from '@/lib/settings';

const NAV = [
  { href: '/admin/comercializacion', label: 'Comercialización', need: 'admin' },
  { href: '/admin', label: 'Calendarios', need: 'manage' },
  { href: '/admin/reservas', label: 'Reservas', need: 'manage' },
  { href: '/admin/personal', label: 'Personal', need: 'manage' },
  { href: '/agenda', label: 'Agenda', need: 'staff' },
  { href: '/admin/emails', label: 'Emails', need: 'manage' },
  { href: '/admin/ajustes', label: 'Emisor y producción', need: 'admin' },
  { href: '/admin/auditoria', label: 'Registro', need: 'manage' },
] as const;

export async function AdminShell({ user, current, children, flash }: { user: User; current: string; children: React.ReactNode; flash?: { ok?: string; error?: string } }) {
  const issuerPending = user.role === 'admin' ? issuerMissing(await getIssuer()) : [];
  const allowed = (need: string) => need === 'staff' || (need === 'manage' ? user.role !== 'interpreter' : user.role === 'admin');
  return (
    <>
      <nav className="admin-top" aria-label="Panel">
        <strong>Papá Noel en Casa</strong>
        {NAV.filter((n) => allowed(n.need)).map((n) => (
          <Link key={n.href} href={n.href} aria-current={current === n.href ? 'page' : undefined}>
            {n.label}
          </Link>
        ))}
        <form action={logoutAction}>
          <span style={{ fontSize: '.85rem', marginRight: '.5rem' }}>{user.name} ({user.role})</span>
          <button className="btn btn-primary btn-s" type="submit">Salir</button>
        </form>
      </nav>
      <main className="admin-main">
        {issuerPending.length > 0 && (
          <p className="flash" style={{ background: 'var(--lampara-soft)' }}>
            Las facturas saldrán como MUESTRA hasta completar en <Link href="/admin/ajustes">Ajustes</Link>: {issuerPending.join(', ')}.
          </p>
        )}
        {flash?.ok && <p className="flash flash-ok" role="status">{flash.ok}</p>}
        {flash?.error && <p className="flash flash-error" role="alert">{flash.error}</p>}
        {children}
      </main>
    </>
  );
}
