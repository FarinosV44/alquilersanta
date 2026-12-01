import Stripe from 'stripe';
import { config } from '../config';
import type { CheckoutSession, CreateCheckoutInput, PaymentGateway } from './gateway';
import { GatewayError } from './gateway';

function toSession(s: Stripe.Checkout.Session): CheckoutSession {
  return {
    id: s.id,
    url: s.url,
    status: (s.status || 'open') as CheckoutSession['status'],
    payment_status: s.payment_status as CheckoutSession['payment_status'],
    amount_total: s.amount_total,
    currency: s.currency,
    payment_intent: typeof s.payment_intent === 'string' ? s.payment_intent : s.payment_intent?.id || null,
    expires_at: s.expires_at,
    client_reference_id: s.client_reference_id,
  };
}

export function assertStripeKeyAllowed(key: string) {
  if (!key) throw new Error('Falta STRIPE_SECRET_KEY');
  if (key.startsWith('sk_live_') || key.startsWith('rk_live_')) {
    if (!config.livePaymentsEnabled) throw new Error('Cobros reales desactivados: LIVE_PAYMENTS_ENABLED=false impide usar claves live');
  }
}

export class StripeGateway implements PaymentGateway {
  readonly name = 'stripe' as const;
  private stripe: Stripe;
  constructor(key = config.stripeSecretKey) {
    assertStripeKeyAllowed(key);
    this.stripe = new Stripe(key, { maxNetworkRetries: 2, timeout: 20_000 });
  }

  private wrap(e: unknown): never {
    const err = e as { type?: string; message?: string };
    // Errores de conexión/servidor: no sabemos si la operación llegó a Stripe.
    const uncertain = err?.type === 'StripeConnectionError' || err?.type === 'StripeAPIError' || !err?.type;
    throw new GatewayError(err?.message || 'Error de Stripe', uncertain);
  }

  async createCheckoutSession(i: CreateCheckoutInput) {
    try {
      const s = await this.stripe.checkout.sessions.create(
        {
          mode: 'payment',
          allowed_payment_method_types: ['card'], // confirmación inmediata (incluye Apple Pay y Google Pay): adecuada para inventario escaso
          line_items: [
            {
              quantity: 1,
              price_data: { currency: 'eur', unit_amount: i.amountCents, product_data: { name: i.description } },
            },
          ],
          customer_email: i.customerEmail,
          client_reference_id: i.bookingId,
          // Solo el identificador interno: nunca nombres de menores, carta, dirección ni enlaces a archivos.
          metadata: { booking_id: i.bookingId },
          payment_intent_data: { metadata: { booking_id: i.bookingId } },
          expires_at: Math.floor(i.expiresAt.getTime() / 1000),
          success_url: i.successUrl,
          cancel_url: i.cancelUrl,
          locale: i.locale === 'es' ? 'es' : 'auto',
          // Facturación propia (src/lib/invoice.ts): no activamos invoice_creation para no emitir dos facturas.
        },
        { idempotencyKey: i.idempotencyKey },
      );
      return toSession(s);
    } catch (e) {
      this.wrap(e);
    }
  }

  async retrieveSession(id: string) {
    try {
      return toSession(await this.stripe.checkout.sessions.retrieve(id));
    } catch (e) {
      this.wrap(e);
    }
  }

  async expireSession(id: string) {
    try {
      return toSession(await this.stripe.checkout.sessions.expire(id));
    } catch (e) {
      // Si ya no está abierta (pagada o expirada), Stripe responde 400: consultamos el estado real.
      const s = await this.retrieveSession(id);
      if (s.status !== 'open') return s;
      this.wrap(e);
    }
  }

  async refund(paymentIntent: string, amountCents: number, idempotencyKey: string) {
    try {
      const r = await this.stripe.refunds.create({ payment_intent: paymentIntent, amount: amountCents }, { idempotencyKey });
      return { id: r.id, status: r.status || 'pending' };
    } catch (e) {
      this.wrap(e);
    }
  }
}

export function stripeClientForWebhooks() {
  // La verificación de firma no necesita clave de API real.
  return new Stripe(config.stripeSecretKey || 'sk_test_placeholder');
}
