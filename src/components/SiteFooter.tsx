import Link from 'next/link';
import { getDict, fmt, type Lang } from '@/lib/i18n';
import { getIssuer } from '@/lib/settings';

export async function SiteFooter({ lang }: { lang: Lang }) {
  const t = getDict(lang);
  const issuer = await getIssuer().catch(() => null);
  return (
    <footer className="site-footer">
      <div className="wrap">
        <p className="footer-brand">{t.brand}</p>
        {issuer && (
          <p>
            {fmt(t.provider.text, { legal: issuer.legal_name, registry: issuer.registry })}
            {issuer.nif ? ` NIF ${issuer.nif}.` : ''} {issuer.address_line}
            {issuer.postal_code ? `, ${issuer.postal_code} ${issuer.city}` : ''}.
          </p>
        )}
        <p>
          {t.footer.contact}:{' '}
          {issuer?.email || issuer?.phone ? (
            <>
              {issuer.email && <a href={`mailto:${issuer.email}`}>{issuer.email}</a>}
              {issuer.email && issuer.phone ? ' · ' : ''}
              {issuer.phone && <a href={`tel:${issuer.phone.replace(/\s/g, '')}`}>{issuer.phone}</a>}
            </>
          ) : (
            <span>{t.footer.contactPending}</span>
          )}
        </p>
        <ul className="footer-links">
          <li><Link href={`/${lang}/legal/aviso-legal`}>{t.footer.legal}</Link></li>
          <li><Link href={`/${lang}/legal/privacidad`}>{t.footer.privacy}</Link></li>
          <li><Link href={`/${lang}/legal/condiciones`}>{t.footer.terms}</Link></li>
          <li><Link href={`/${lang}/legal/cookies`}>{t.footer.cookies}</Link></li>
        </ul>
      </div>
    </footer>
  );
}
