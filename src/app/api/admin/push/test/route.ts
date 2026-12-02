import { NextResponse } from 'next/server';
import { pushToAdmins } from '@/lib/webpush';
import { adminFromRequest } from '@/lib/push-auth';

export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  const u = await adminFromRequest(req);
  if (!u) return NextResponse.json({ error: 'forbidden' }, { status: 403 });
  const r = await pushToAdmins({ title: 'Avisos activados', body: 'Así te llegará cada pre-reserva nueva.', path: '/admin/comercializacion', tag: 'prueba' }, u.id);
  return NextResponse.json(r);
}
