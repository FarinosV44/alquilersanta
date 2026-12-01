import { findBookingByToken } from '@/lib/booking';
import { latestInvoices, renderInvoicePdf } from '@/lib/invoice';

export const dynamic = 'force-dynamic';

/** Descarga privada de la factura: la propiedad se verifica con el token opaco de la reserva. */
export async function GET(req: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const b = await findBookingByToken(token);
  if (!b) return new Response('No encontrada', { status: 404 });
  const invs = await latestInvoices(b.id);
  const wanted = new URL(req.url).searchParams.get('id');
  const inv = wanted ? invs.find((i) => i.id === wanted) : invs.filter((i) => i.kind !== 'corrective').at(-1);
  if (!inv) return new Response('Factura no disponible', { status: 404 });
  const pdf = await renderInvoicePdf(inv);
  return new Response(Buffer.from(pdf), {
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="factura-${inv.code}.pdf"`,
      'Cache-Control': 'private, no-store',
      'X-Robots-Tag': 'noindex',
    },
  });
}
