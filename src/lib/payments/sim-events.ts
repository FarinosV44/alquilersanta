import crypto from 'node:crypto';
import Stripe from 'stripe';
import { config } from '../config';
import type { CheckoutSession } from './gateway';

/** Construye un evento con el formato de Stripe y su cabecera Stripe-Signature válida (para la pasarela simulada y las pruebas). */
export function buildSignedEvent(type: string, session: CheckoutSession, opts: { id?: string; bookingId?: string } = {}) {
  const event = {
    id: opts.id || 'evt_sim_' + crypto.randomBytes(10).toString('hex'),
    object: 'event',
    type,
    created: Math.floor(Date.now() / 1000),
    livemode: false,
    data: {
      object: {
        object: 'checkout.session',
        ...session,
        metadata: { booking_id: opts.bookingId || session.client_reference_id },
      },
    },
  };
  const payload = JSON.stringify(event);
  const header = new Stripe('sk_test_placeholder').webhooks.generateTestHeaderString({ payload, secret: config.stripeWebhookSecret });
  return { payload, header, event };
}
