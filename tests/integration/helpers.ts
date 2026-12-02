import { q, q1 } from '@/lib/db';
import { migrate } from '../../scripts/migrate';
import { seed } from '../../scripts/seed';
import { SimulatedGateway } from '@/lib/payments/simulated';
import { buildSignedEvent } from '@/lib/payments/sim-events';
import { handleStripeWebhook } from '@/lib/webhook';
import { createHold, ensureCheckout, type BookingRow } from '@/lib/booking';
import crypto from 'node:crypto';

export async function resetDb(mode: 'direct' | 'request' = 'direct') {
  await migrate({ reset: true });
  const r = await seed({ staging: true, password: 'test-password-123' });
  // Las pruebas de pago con tarjeta usan el modo «pago al reservar»; las de pre-reserva, el modo por defecto.
  if (mode === 'direct') await q("update campaigns set booking_mode='direct', payment_method='stripe'");
  return r;
}

export async function slotAt(locality: string, hhmm: string) {
  return (await q1<{ id: string; price_cents: number; capacity: number }>(
    `select s.id, s.price_cents, s.capacity from slots s join service_days d on d.id=s.service_day_id join localities l on l.id=d.locality_id
      where l.slug=$1 and to_char(s.starts_at at time zone 'Europe/Madrid','HH24:MI')=$2`,
    [locality, hhmm],
  ))!;
}

export function input(slotId: string, o: Record<string, unknown> = {}) {
  return {
    slotId,
    attemptKey: crypto.randomUUID() + '-k',
    lang: 'es',
    modality: 'carta',
    adultName: 'Marta Prueba',
    email: 'marta@example.com',
    phone: '600111222',
    street: 'Carrer Major',
    streetNumber: '12',
    floorDoor: '2º 3ª',
    postalCode: '46530',
    accessNotes: '',
    coverageAck: true,
    childrenNames: 'Pau, Lucía',
    positiveNotes: 'Ha ayudado en casa',
    message: 'Querido Papá Noel...',
    uploads: [],
    candies: true,
    giftsAck: true,
    presenceAck: true,
    accessAck: false,
    termsAck: true,
    ...o,
  };
}

export const sim = new SimulatedGateway();

export async function holdAndCheckout(slotId: string, o: Record<string, unknown> = {}) {
  const { booking } = await createHold(input(slotId, o));
  const co = await ensureCheckout(booking);
  const b = (await q1<BookingRow>('select * from bookings where id=$1', [booking.id]))!;
  return { booking: b, co };
}

/** Simula que la familia paga en Checkout y Stripe envía el webhook firmado. */
export async function payAndNotify(sessionId: string, eventId?: string) {
  const s = await sim.completeSession(sessionId);
  if (!s) throw new Error('sesión no abierta');
  const ev = buildSignedEvent('checkout.session.completed', s, { id: eventId });
  return { session: s, result: await handleStripeWebhook(ev.payload, ev.header), ev };
}

export async function status(id: string) {
  return (await q1<{ status: string }>('select status from bookings where id=$1', [id]))!.status;
}

export async function setCapacity(slotId: string, n: number) {
  await q('update slots set capacity=$2 where id=$1', [slotId, n]);
}

export async function addInterpreters(slotId: string, n: number) {
  for (let i = 0; i < n; i++) {
    const u = await q1<{ id: string }>(
      "insert into users(email,name,role,password_hash) values ($1,$2,'interpreter','x') returning id",
      [`extra${crypto.randomUUID()}@t.test`, `Extra ${i}`],
    );
    await q('insert into slot_coverage(slot_id,user_id) values ($1,$2)', [slotId, u!.id]);
  }
}
