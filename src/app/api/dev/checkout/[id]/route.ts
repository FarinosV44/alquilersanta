import { NextResponse } from 'next/server';
import { config } from '@/lib/config';
import { SimulatedGateway } from '@/lib/payments/simulated';
import { buildSignedEvent } from '@/lib/payments/sim-events';
import { handleStripeWebhook } from '@/lib/webhook';
import { q1 } from '@/lib/db';
import { bookingToken } from '@/lib/tokens';

/** Solo PAYMENTS_MODE=simulated: actúa como la página de pago de Stripe y entrega el webhook firmado. */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  if (config.paymentsMode !== 'simulated' || config.livePaymentsEnabled) return NextResponse.json({ error: 'disabled' }, { status: 404 });
  const { id } = await params;
  const { action } = await req.json().catch(() => ({ action: '' }));
  const g = new SimulatedGateway();
  const s = await g.retrieveSession(id).catch(() => null);
  if (!s) return NextResponse.json({ error: 'not_found' }, { status: 404 });
  const b = await q1<{ id: string; lang: string }>('select id, lang from bookings where id = $1', [s.client_reference_id]);
  const base = b ? `${config.appUrl}/${b.lang}/reserva/${bookingToken(b.id)}` : config.appUrl;
  if (action === 'cancel') return NextResponse.json({ redirect: `${base}?pago=cancelado` });
  if (action === 'decline') return NextResponse.json({ error: 'card_declined' }, { status: 402 });
  if (action === 'pay') {
    const done = await g.completeSession(id);
    if (!done) return NextResponse.json({ error: 'session_not_open', status: s.status }, { status: 409 });
    const { payload, header } = buildSignedEvent('checkout.session.completed', done);
    await handleStripeWebhook(payload, header);
    return NextResponse.json({ redirect: `${base}?pago=ok` });
  }
  return NextResponse.json({ error: 'validation' }, { status: 400 });
}
