import type { Metadata, Viewport } from 'next';
import { notFound } from 'next/navigation';
import { Suspense } from 'react';
import Link from 'next/link';
import '../../globals.css';
import { display, body } from '../../fonts';
import { getDict, htmlLang, isLang, type Lang } from '@/lib/i18n';
import { config, isTestMode } from '@/lib/config';
import { LangSwitch } from '@/components/LangSwitch';
import { SiteFooter } from '@/components/SiteFooter';
import { Garland, TreeLine } from '@/components/Christmas';

// Inventario, precios y localidades se leen siempre del servidor en ambos idiomas.
export const dynamic = 'force-dynamic';

export const viewport: Viewport = { themeColor: '#5e0b14', width: 'device-width', initialScale: 1 };

export async function generateMetadata({ params }: { params: Promise<{ lang: string }> }): Promise<Metadata> {
  const { lang } = await params;
  if (!isLang(lang)) return {};
  const t = getDict(lang);
  return {
    metadataBase: new URL(config.appUrl),
    title: t.meta.title,
    description: t.meta.description,
    alternates: { canonical: `/${lang}`, languages: { 'es-ES': '/es', 'ca-ES': '/ca', 'x-default': '/es' } },
    openGraph: {
      title: t.meta.title,
      description: t.meta.description,
      locale: lang === 'ca' ? 'ca_ES' : 'es_ES',
      alternateLocale: lang === 'ca' ? ['es_ES'] : ['ca_ES'],
      type: 'website',
      images: [{ url: '/images/hero-monasterio-navidad.jpg', width: 1600, height: 2400, alt: t.meta.ogAlt }],
    },
    // La web se indexa salvo que se pida lo contrario (entornos de prueba o vistas previas).
    robots: process.env.NOINDEX === 'true' ? { index: false, follow: false } : undefined,
  };
}

export default async function PublicLayout({ children, params }: { children: React.ReactNode; params: Promise<{ lang: string }> }) {
  const { lang } = await params;
  if (!isLang(lang)) notFound();
  const t = getDict(lang as Lang);
  return (
    <html lang={htmlLang[lang as Lang]} className={`${display.variable} ${body.variable}`}>
      <body>
        <a className="skip" href="#contenido">
          {lang === 'ca' ? 'Anar al contingut' : 'Ir al contenido'}
        </a>
        {/* En pre-reserva no se cobra nada al reservar: el aviso de pruebas solo se muestra si se pide (ensayos). */}
        {isTestMode() && process.env.PUBLIC_TEST_BANNER === 'true' && <div className="test-banner" role="note">{t.testBanner}</div>}
        <header className="site-header">
          <Link href={`/${lang}`} className="brand" aria-label={t.brand}>
            <svg aria-hidden="true" viewBox="0 0 24 24" width="22" height="22"><path fill="currentColor" d="M12 2c.6 0 1 .4 1 1v1.1a7 7 0 0 1 6 6.9v4.6l1.7 2.3c.4.6 0 1.1-.6 1.1H3.9c-.7 0-1-.5-.6-1.1L5 15.6V11a7 7 0 0 1 6-6.9V3c0-.6.4-1 1-1Zm-2.2 18h4.4a2.2 2.2 0 0 1-4.4 0Z"/></svg>
            <span>{t.brand}</span>
          </Link>
          <Suspense fallback={<span className="lang-switch" />}>
            <LangSwitch lang={lang as Lang} labels={t.langSwitch} />
          </Suspense>
        </header>
        <Garland />
        <main id="contenido">{children}</main>
        <TreeLine className="treeline-footer" fill="#4a0910" />
        <SiteFooter lang={lang as Lang} />
      </body>
    </html>
  );
}
