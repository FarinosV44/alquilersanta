import { NextResponse } from 'next/server';
import { getAvailability } from '@/lib/booking';

export const dynamic = 'force-dynamic';

/** Disponibilidad pública: turnos, estado y precio calculados en servidor. Sin datos de clientes. */
export async function GET(_req: Request, { params }: { params: Promise<{ locality: string }> }) {
  const { locality } = await params;
  try {
    const r = await getAvailability(locality);
    if (r.status === 'not_found') return NextResponse.json({ status: 'not_found' }, { status: 404 });
    return NextResponse.json(r, { headers: { 'Cache-Control': 'no-store' } });
  } catch {
    return NextResponse.json({ status: 'error' }, { status: 500 });
  }
}
