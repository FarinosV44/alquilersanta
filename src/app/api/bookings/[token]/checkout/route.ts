import { NextResponse } from 'next/server';
import { findBookingByToken, ensureCheckout } from '@/lib/booking';

export async function POST(_req: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const b = await findBookingByToken(token);
  if (!b) return NextResponse.json({ error: 'not_found' }, { status: 404 });
  const r = await ensureCheckout(b);
  if ('url' in r) return NextResponse.json({ checkoutUrl: r.url });
  return NextResponse.json({ error: r.error }, { status: r.error === 'not_pending' ? 409 : 502 });
}
