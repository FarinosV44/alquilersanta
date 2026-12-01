import { NextResponse } from 'next/server';
import { handleStripeWebhook, WebhookError } from '@/lib/webhook';

export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  const raw = await req.text(); // cuerpo crudo: imprescindible para verificar la firma
  try {
    const r = await handleStripeWebhook(raw, req.headers.get('stripe-signature'));
    return NextResponse.json({ received: true, ...r });
  } catch (e) {
    if (e instanceof WebhookError) return NextResponse.json({ error: e.message }, { status: e.status });
    console.error('webhook_error', (e as Error).message);
    return NextResponse.json({ error: 'retry' }, { status: 500 });
  }
}
