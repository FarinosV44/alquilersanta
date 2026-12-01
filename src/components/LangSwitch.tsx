'use client';
import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import type { Lang } from '@/lib/i18n';

/** Cambia /es ↔ /ca conservando ruta y parámetros (localidad, turno, modalidad). */
export function LangSwitch({ lang, labels }: { lang: Lang; labels: { label: string; es: string; ca: string } }) {
  const pathname = usePathname() || `/${lang}`;
  const sp = useSearchParams();
  const href = (to: Lang) => {
    const rest = pathname.replace(/^\/(es|ca)(?=\/|$)/, '');
    const qs = sp?.toString();
    return `/${to}${rest}${qs ? `?${qs}` : ''}`;
  };
  // Al hacer clic se calcula con la URL real del momento (la reserva actualiza la URL al avanzar de paso).
  const go = (to: Lang) => (e: React.MouseEvent<HTMLAnchorElement>) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
    e.preventDefault();
    const rest = window.location.pathname.replace(/^\/(es|ca)(?=\/|$)/, '');
    window.location.assign(`/${to}${rest}${window.location.search}`);
  };
  return (
    <nav className="lang-switch" aria-label={labels.label}>
      <Link href={href('es')} hrefLang="es" lang="es" aria-current={lang === 'es' ? 'true' : undefined} prefetch={false} onClick={go('es')}>
        {labels.es}
      </Link>
      <span aria-hidden="true">·</span>
      <Link href={href('ca')} hrefLang="ca" lang="ca" aria-current={lang === 'ca' ? 'true' : undefined} prefetch={false} onClick={go('ca')}>
        {labels.ca}
      </Link>
    </nav>
  );
}
