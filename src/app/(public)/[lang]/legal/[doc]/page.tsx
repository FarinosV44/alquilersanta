import { notFound } from 'next/navigation';
import Link from 'next/link';
import type { Metadata } from 'next';
import { getDict, isLang, type Lang } from '@/lib/i18n';
import { getIssuer } from '@/lib/settings';
import { legalDoc } from '@/lib/legal';

export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }: { params: Promise<{ lang: string; doc: string }> }): Promise<Metadata> {
  const { lang, doc } = await params;
  return { alternates: { canonical: `/${lang}/legal/${doc}`, languages: { 'es-ES': `/es/legal/${doc}`, 'ca-ES': `/ca/legal/${doc}` } } };
}

export default async function LegalPage({ params }: { params: Promise<{ lang: string; doc: string }> }) {
  const { lang: l, doc } = await params;
  const lang = (isLang(l) ? l : 'es') as Lang;
  const t = getDict(lang);
  const d = legalDoc(doc, lang, await getIssuer());
  if (!d) notFound();
  return (
    <article className="legal-doc wrap narrow">
      <p className="draft-note">{t.legal.draftNotice}</p>
      <h1>{d.title}</h1>
      {d.sections.map((s, i) => (
        <section key={i}>
          <h2>{s.h}</h2>
          {s.p.map((p, j) => (
            <p key={j}>{p}</p>
          ))}
        </section>
      ))}
      <p><Link href={`/${lang}`}>{t.legal.back}</Link></p>
    </article>
  );
}
