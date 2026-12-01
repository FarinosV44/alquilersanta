import { NextResponse } from 'next/server';
import { z } from 'zod';
import { findBookingByToken } from '@/lib/booking';
import { q } from '@/lib/db';

const schema = z.object({
  taxId: z.string().trim().toUpperCase().regex(/^[A-Z0-9]{8,10}$/),
  legalName: z.string().trim().min(2).max(160),
  address: z.string().trim().min(8).max(300),
});

/** Solicitud de factura completa: los datos fiscales se guardan aparte del domicilio de la visita. */
export async function POST(req: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const b = await findBookingByToken(token);
  if (!b || b.status !== 'paid') return NextResponse.json({ error: 'not_found' }, { status: 404 });
  const p = schema.safeParse(await req.json().catch(() => ({})));
  if (!p.success) return NextResponse.json({ error: 'validation' }, { status: 422 });
  await q(
    `insert into booking_fiscal(booking_id, tax_id, legal_name, address) values ($1,$2,$3,$4)
     on conflict (booking_id) do update set tax_id=excluded.tax_id, legal_name=excluded.legal_name, address=excluded.address, requested_at=now(), processed_at=null`,
    [b.id, p.data.taxId, p.data.legalName, p.data.address],
  );
  return NextResponse.json({ ok: true });
}
