import { Suspense } from 'react';
import type { Metadata } from 'next';
import { getDict, isLang, type Lang } from '@/lib/i18n';
import { publicLocalities } from '@/lib/public-data';
import { BookingFlow } from '@/components/BookingFlow';

export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }: { params: Promise<{ lang: string }> }): Promise<Metadata> {
  const { lang } = await params;
  const t = getDict(isLang(lang) ? lang : 'es');
  return {
    title: `${t.calendar.title} · ${t.brand}`,
    alternates: { canonical: `/${lang}/reservar`, languages: { 'es-ES': '/es/reservar', 'ca-ES': '/ca/reservar', 'x-default': '/es/reservar' } },
  };
}

export default async function ReservarPage({ params }: { params: Promise<{ lang: string }> }) {
  const { lang: l } = await params;
  const lang = (isLang(l) ? l : 'es') as Lang;
  const localities = await publicLocalities();
  return (
    <Suspense>
      <BookingFlow lang={lang} t={getDict(lang)} localities={localities.map(({ slug, name, name_ca, active }) => ({ slug, name, name_ca, active }))} />
    </Suspense>
  );
}
