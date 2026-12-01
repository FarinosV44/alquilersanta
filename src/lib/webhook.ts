import { q, q1 } from './db';
import { config } from './config';
import { stripeClientForWebhooks } from './payments/stripe';
import type { CheckoutSession } from './payments/gateway';
import { applySessionState, confirmPaid } from './booking';
import { raiseAlert } from './alerts';

export class WebhookError extends Error {
  constructor(message: string, public status: number) {
    super(message);
  }
}

function sessionFromEvent(obj: any): CheckoutSession {
  return {
    id: obj.id,
    url: obj.url ?? null,
    status: obj.status,
    payment_status: obj.payment_status,
    amount_total: obj.amount_total,
    currency: obj.currency,
    payment_intent: typeof obj.payment_intent === 'string' ? obj.payment_intent : obj.payment_intent?.id ?? null,
    expires_at: obj.expires_at,
    client_reference_id: obj.client_reference_id ?? null,
  };
}

/**
 * Procesa un evento de Stripe. Verifica la firma con el cuerpo crudo, registra el id del evento para
 * idempotencia y aplica reglas tolerantes a eventos duplicados, tardíos o desordenados.
 */
export async function handleStripeWebhook(rawBody: string, signature: string | null) {
  if (!signature) throw new WebhookError('falta firma', 400);
  let event: any;
  try {
    event = stripeClientForWebhooks().webhooks.constructEvent(rawBody, signature, config.stripeWebhookSecret);
  } catch {
    throw new WebhookError('firma no válida', 400);
  }

  const ins = await q('insert into stripe_events(id, type) values ($1,$2) on conflict (id) do nothing returning id', [event.id, event.type]);
  if (!ins.length) {
    const prev = await q1<{ processed_at: Date | null }>('select processed_at from stripe_events where id=$1', [event.id]);
    if (prev?.processed_at) return { duplicate: true, result: 'duplicate' };
    // Evento recibido antes pero no terminado (caída a mitad): se reprocesa; la confirmación es idempotente.
  }

  let result = 'ignored';
  const obj = event.data?.object || {};
  const bookingId: string | undefined = obj.metadata?.booking_id || obj.client_reference_id || undefined;

  try {
    switch (event.type) {
      case 'checkout.session.completed':
      case 'checkout.session.async_payment_succeeded': {
        if (!bookingId) {
          await raiseAlert('critical', 'webhook_without_booking', `Evento ${event.id} sin booking_id`);
          result = 'no_booking';
          break;
        }
        const s = sessionFromEvent(obj);
        result = s.payment_status === 'paid' ? await confirmPaid(bookingId, s, 'webhook') : 'awaiting_payment';
        break;
      }
      case 'checkout.session.expired': {
        if (bookingId) result = await applySessionState(bookingId, sessionFromEvent(obj), 'webhook');
        break;
      }
      case 'checkout.session.async_payment_failed': {
        // Solo tarjeta: no debería ocurrir. Se deja constancia; la retención se libera al expirar la sesión.
        await raiseAlert('warning', 'async_payment_failed', `Pago asíncrono fallido ${obj.id}`, bookingId);
        result = 'logged';
        break;
      }
      case 'charge.refunded': {
        const pi = typeof obj.payment_intent === 'string' ? obj.payment_intent : obj.payment_intent?.id;
        if (pi) {
          const r = await q("update bookings set status='refunded', updated_at=now() where stripe_payment_intent=$1 and status <> 'refunded' returning id", [pi]);
          result = r.length ? 'refunded' : 'noop';
        }
        break;
      }
    }
    await q('update stripe_events set processed_at = now(), result = $2 where id = $1', [event.id, result]);
  } catch (e) {
    await q('update stripe_events set result = $2 where id = $1', [event.id, 'error: ' + String((e as Error).message).slice(0, 200)]);
    throw e; // 500 → Stripe reintenta
  }
  return { duplicate: false, result };
}
