/** Contrato mínimo de pasarela que usa el motor de reservas. Implementado por Stripe y por la pasarela simulada. */
export type CheckoutSession = {
  id: string;
  url: string | null;
  status: 'open' | 'complete' | 'expired';
  payment_status: 'paid' | 'unpaid' | 'no_payment_required';
  amount_total: number | null;
  currency: string | null;
  payment_intent: string | null;
  expires_at: number; // epoch s
  client_reference_id: string | null;
};

export type CreateCheckoutInput = {
  bookingId: string;
  amountCents: number;
  description: string;
  customerEmail: string;
  expiresAt: Date;
  idempotencyKey: string;
  successUrl: string;
  cancelUrl: string;
  locale: 'es' | 'auto';
};

export interface PaymentGateway {
  readonly name: 'stripe' | 'simulated';
  createCheckoutSession(input: CreateCheckoutInput): Promise<CheckoutSession>;
  retrieveSession(id: string): Promise<CheckoutSession>;
  /** Expira una sesión abierta. Devuelve la sesión resultante (puede estar `complete` si el pago ganó la carrera). */
  expireSession(id: string): Promise<CheckoutSession>;
  refund(paymentIntent: string, amountCents: number, idempotencyKey: string): Promise<{ id: string; status: string }>;
}

export class GatewayError extends Error {
  constructor(message: string, public readonly uncertain: boolean) {
    super(message);
  }
}
