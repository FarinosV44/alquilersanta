import { NextResponse } from 'next/server';
import { findBookingByToken, reconcileBooking } from '@/lib/booking';
import { gateway } from '@/lib/payments';
import { applySessionState } from '@/lib/booking';

export const dynamic = 'force-dynamic';

/**
 * Estado de la reserva para la pantalla de retorno. La URL de retorno no confirma nada por sí misma:
 * si sigue pendiente, se consulta la sesión a la pasarela (verificación servidor-servidor) y se aplica su estado real.
 */
export async function GET(_req: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  let b = await findBookingByToken(token);
  if (!b) return NextResponse.json({ status: 'not_found' }, { status: 404 });
  if (b.status === 'pending') {
    try {
      if (b.stripe_session_id) {
        const s = await gateway().retrieveSession(b.stripe_session_id);
        if (s.status !== 'open') await applySessionState(b.id, s, 'return_url');
      } else {
        await reconcileBooking(b.id);
      }
    } catch {
      /* se reintentará en la siguiente consulta */
    }
    b = (await findBookingByToken(token))!;
  }
  return NextResponse.json(
    { status: b.status, holdExpiresAt: b.hold_expires_at, canRetry: b.status === 'pending' },
    { headers: { 'Cache-Control': 'no-store' } },
  );
}
