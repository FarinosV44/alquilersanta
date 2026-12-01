import { cookies } from 'next/headers';
import { SESSION_COOKIE, userFromToken, can } from '@/lib/auth';
import { getInvoice, renderInvoicePdf } from '@/lib/invoice';

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await userFromToken((await cookies()).get(SESSION_COOKIE)?.value);
  if (!can(user, 'manage')) return new Response('No autorizado', { status: 401 });
  const inv = await getInvoice(id);
  if (!inv) return new Response('No encontrada', { status: 404 });
  const pdf = await renderInvoicePdf(inv);
  return new Response(Buffer.from(pdf), { headers: { 'Content-Type': 'application/pdf', 'Content-Disposition': `inline; filename="factura-${inv.code}.pdf"`, 'Cache-Control': 'private, no-store' } });
}
