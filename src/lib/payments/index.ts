import { config } from '../config';
import type { PaymentGateway } from './gateway';
import { SimulatedGateway } from './simulated';
import { StripeGateway } from './stripe';

let override: PaymentGateway | null = null;
let cached: PaymentGateway | null = null;

export function gateway(): PaymentGateway {
  if (override) return override;
  if (!cached) cached = config.paymentsMode === 'stripe' ? new StripeGateway() : new SimulatedGateway();
  return cached;
}

/** Solo pruebas. */
export function setGatewayForTests(g: PaymentGateway | null) {
  override = g;
}
