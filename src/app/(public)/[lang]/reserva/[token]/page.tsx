import type { Metadata } from 'next';
import { getDict, isLang, type Lang } from '@/lib/i18n';
import { findBookingByToken } from '@/lib/booking';
import { q1 } from '@/lib/db';
import { latestInvoices } from '@/lib/invoice';
import { localHHMM } from '@/lib/time';
import { BookingStatus } from '@/components/BookingStatus';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { robots: { index: false, follow: false } };

export default async function ReservaPage({ params, searchParams }: { params: Promise<{ lang: string; token: string }>; searchParams: Promise<{ pago?: string }> }) {
  const { lang: l, token } = await params;
  const { pago } = await searchParams;
  const lang = (isLang(l) ? l : 'es') as Lang;
  const t = getDict(lang);
  const b = await findBookingByToken(token);
  if (!b) {
    return (
      <div className="booking wrap narrow">
        <p className="notice notice-error">{t.booking.notFound}</p>
      </div>
    );
  }
  const info = await q1(
    `select s.starts_at, l.name, l.name_ca, l.slug, c.timezone from slots s join service_days d on d.id=s.service_day_id
       join localities l on l.id=d.locality_id join campaigns c on c.id=d.campaign_id where s.id=$1`,
    [b.slot_id],
  );
  const invoices = await latestInvoices(b.id);
  const time = localHHMM(new Date(info.starts_at), info.timezone);
  const after = time < '12:00';
  return (
    <BookingStatus
      lang={lang}
      t={t}
      token={token}
      cancelled={pago === 'cancelado'}
      initial={{
        status: b.status,
        holdExpiresAt: new Date(b.hold_expires_at).toISOString(),
        email: b.email,
        modality: b.modality,
        priceCents: b.price_cents,
        baseCents: b.base_cents,
        vatCents: b.vat_cents,
        vatRateBp: b.vat_rate_bp,
        locality: lang === 'ca' && info.name_ca ? info.name_ca : info.name,
        localitySlug: info.slug,
        slotId: b.slot_id,
        time: `${time}${after ? (lang === 'ca' ? ' (ja del 25)' : ' (ya del 25)') : ''}`,
        invoices: invoices.filter((i) => i.kind !== 'corrective' || b.status === 'refunded').map((i) => ({ id: i.id, code: i.code, kind: i.kind })),
      }}
    />
  );
}
