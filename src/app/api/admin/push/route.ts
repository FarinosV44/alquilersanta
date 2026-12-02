import { NextResponse } from 'next/server';
import { audit } from '@/lib/auth';
import { adminFromRequest } from '@/lib/push-auth';
import { vapidKeys, saveSubscription, removeSubscription } from '@/lib/webpush';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  const u = await adminFromRequest(req);
  if (!u) return NextResponse.json({ error: 'forbidden' }, { status: 403 });
  return NextResponse.json({ publicKey: (await vapidKeys()).publicKey });
}

export async function POST(req: Request) {
  const u = await adminFromRequest(req);
  if (!u) return NextResponse.json({ error: 'forbidden' }, { status: 403 });
  try {
    const sub = await req.json();
    await saveSubscription(u.id, sub, req.headers.get('user-agent'));
    await audit(u.id, 'push_subscribe', 'push_subscriptions', null);
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ error: 'validation' }, { status: 400 });
  }
}

export async function DELETE(req: Request) {
  const u = await adminFromRequest(req);
  if (!u) return NextResponse.json({ error: 'forbidden' }, { status: 403 });
  const { endpoint } = await req.json().catch(() => ({ endpoint: '' }));
  if (endpoint) await removeSubscription(u.id, endpoint);
  return NextResponse.json({ ok: true });
}
