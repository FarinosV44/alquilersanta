import crypto from 'node:crypto';
import { q, q1 } from '../db';
import { config } from '../config';
import type { CheckoutSession, CreateCheckoutInput, PaymentGateway } from './gateway';
import { GatewayError } from './gateway';

/**
 * Pasarela simulada con el mismo contrato que Stripe Checkout (idempotencia, expiración, estados).
 * Solo para desarrollo, pruebas automáticas y demostraciones sin claves. Los "pagos" se confirman
 * enviando al webhook real un evento firmado con STRIPE_WEBHOOK_SECRET (ver app/dev/checkout).
 */
export const simFaults = {
  /** El siguiente create registra la sesión pero lanza un error incierto (como un timeout tras llegar a Stripe). */
  failAfterCreate: 0,
  /** El siguiente create lanza un error antes de registrar nada. */
  failBeforeCreate: 0,
};

type Row = {
  id: string;
  idempotency_key: string;
  booking_id: string;
  amount_total: number;
  currency: string;
  status: CheckoutSession['status'];
  payment_status: 'paid' | 'unpaid';
  payment_intent: string | null;
  expires_at: Date;
};

function toSession(r: Row): CheckoutSession {
  return {
    id: r.id,
    url: r.status === 'open' ? `${config.appUrl}/dev/checkout/${r.id}` : null,
    status: r.status,
    payment_status: r.payment_status,
    amount_total: r.amount_total,
    currency: r.currency,
    payment_intent: r.payment_intent,
    expires_at: Math.floor(new Date(r.expires_at).getTime() / 1000),
    client_reference_id: r.booking_id,
  };
}

export class SimulatedGateway implements PaymentGateway {
  readonly name = 'simulated' as const;

  async createCheckoutSession(i: CreateCheckoutInput) {
    if (simFaults.failBeforeCreate > 0) {
      simFaults.failBeforeCreate--;
      throw new GatewayError('fallo simulado antes de crear', true);
    }
    if (i.expiresAt.getTime() - config.now().getTime() < 30 * 60_000 - 5_000) {
      throw new GatewayError('expires_at debe ser al menos 30 minutos en el futuro', false);
    }
    const existing = await q1<Row>('select * from sim_checkout_sessions where idempotency_key = $1', [i.idempotencyKey]);
    let row = existing;
    if (!row) {
      const id = 'cs_test_sim_' + crypto.randomBytes(12).toString('hex');
      row = (await q1<Row>(
        `insert into sim_checkout_sessions(id, idempotency_key, booking_id, amount_total, currency, status, payment_status, expires_at)
         values ($1,$2,$3,$4,'eur','open','unpaid',$5)
         on conflict (idempotency_key) do update set idempotency_key = excluded.idempotency_key
         returning *`,
        [id, i.idempotencyKey, i.bookingId, i.amountCents, i.expiresAt],
      ))!;
    }
    if (simFaults.failAfterCreate > 0) {
      simFaults.failAfterCreate--;
      throw new GatewayError('timeout simulado tras crear la sesión', true);
    }
    return toSession(row);
  }

  async retrieveSession(id: string) {
    const r = await q1<Row>('select * from sim_checkout_sessions where id = $1', [id]);
    if (!r) throw new GatewayError('sesión inexistente', false);
    // Igual que Stripe: una sesión abierta vencida pasa a expirada.
    if (r.status === 'open' && new Date(r.expires_at) <= config.now()) {
      return toSession((await q1<Row>("update sim_checkout_sessions set status='expired' where id=$1 and status='open' returning *", [id])) || r);
    }
    return toSession(r);
  }

  async expireSession(id: string) {
    const r = await q1<Row>("update sim_checkout_sessions set status = 'expired' where id = $1 and status = 'open' returning *", [id]);
    return r ? toSession(r) : this.retrieveSession(id);
  }

  /** Marca la sesión como pagada (lo hace la pantalla simulada de Checkout). Devuelve null si ya no estaba abierta. */
  async completeSession(id: string) {
    const pi = 'pi_sim_' + crypto.randomBytes(10).toString('hex');
    const r = await q1<Row>(
      "update sim_checkout_sessions set status='complete', payment_status='paid', payment_intent=$2 where id=$1 and status='open' and expires_at > $3 returning *",
      [id, pi, config.now()],
    );
    return r ? toSession(r) : null;
  }

  async refund(paymentIntent: string, _amount: number, _key: string) {
    await q('update sim_checkout_sessions set refunded = true where payment_intent = $1', [paymentIntent]);
    return { id: 're_sim_' + crypto.randomBytes(8).toString('hex'), status: 'succeeded' };
  }
}
