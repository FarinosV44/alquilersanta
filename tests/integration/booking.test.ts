import { describe, it, expect, beforeEach, afterAll } from 'vitest';
import { q, q1, closePool } from '@/lib/db';
import { createHold, ensureCheckout, reconcileExpired, getAvailability, BookingError, type BookingRow } from '@/lib/booking';
import { handleStripeWebhook } from '@/lib/webhook';
import { buildSignedEvent } from '@/lib/payments/sim-events';
import { simFaults } from '@/lib/payments/simulated';
import { renderInvoicePdf, latestInvoices } from '@/lib/invoice';
import * as A from '@/lib/admin';
import { resetDb, slotAt, input, holdAndCheckout, payAndNotify, status, sim, setCapacity, addInterpreters } from './helpers';

const FUTURE = () => new Date(Date.now() + 40 * 60_000); // pasada la retención de 31 min

beforeEach(async () => {
  delete process.env.APP_NOW;
  simFaults.failAfterCreate = 0;
  simFaults.failBeforeCreate = 0;
  await resetDb();
});
afterAll(async () => {
  delete process.env.APP_NOW;
  await closePool();
});

describe('retención atómica', () => {
  it('dos compradores a la vez por el último turno: solo uno lo consigue', async () => {
    const s = await slotAt('pucol', '19:00');
    expect(s.capacity).toBe(1);
    const results = await Promise.allSettled([createHold(input(s.id, { email: 'a@a.es' })), createHold(input(s.id, { email: 'b@b.es' }))]);
    const ok = results.filter((r) => r.status === 'fulfilled');
    const ko = results.filter((r) => r.status === 'rejected') as PromiseRejectedResult[];
    expect(ok).toHaveLength(1);
    expect(ko).toHaveLength(1);
    expect((ko[0].reason as BookingError).code).toBe('slot_unavailable');
    expect((await q1('select count(*)::int n from bookings where slot_id=$1', [s.id]))!.n).toBe(1);
  });

  it('veinte compradores a la vez con capacidad 3: exactamente 3 retenciones', async () => {
    const s = await slotAt('museros', '22:00');
    await addInterpreters(s.id, 2);
    await setCapacity(s.id, 3);
    const results = await Promise.allSettled(Array.from({ length: 20 }, (_, i) => createHold(input(s.id, { email: `p${i}@x.es`, postalCode: '46136' }))));
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(3);
  });

  it('doble clic (mismo intento) devuelve la misma reserva y una única sesión de Checkout', async () => {
    const s = await slotAt('pucol', '20:00');
    const inp = input(s.id);
    const [a, b] = await Promise.all([createHold(inp), createHold(inp)]);
    expect(a.booking.id).toBe(b.booking.id);
    const [c1, c2] = await Promise.all([ensureCheckout(a.booking), ensureCheckout(b.booking)]);
    expect('url' in c1 && 'url' in c2).toBe(true);
    expect((await q1('select count(*)::int n from sim_checkout_sessions'))!.n).toBe(1);
  });

  it('congela el precio: cambiar la tarifa no altera reservas ni sesiones activas', async () => {
    const s = await slotAt('pucol', '22:15');
    const { booking } = await holdAndCheckout(s.id);
    await A.updateSlots('00000000-0000-0000-0000-000000000000' as any, [s.id], { price_cents: 9999 }).catch(() => {});
    await q('update slots set price_cents=9999 where id=$1', [s.id]);
    const sess = await q1('select amount_total from sim_checkout_sessions where id=$1', [booking.stripe_session_id]);
    expect(sess!.amount_total).toBe(9976);
    expect((await q1<BookingRow>('select * from bookings where id=$1', [booking.id]))!.price_cents).toBe(9976);
  });
});

describe('pago y webhook', () => {
  it('pago correcto: confirma, asigna intérprete, emite una factura y envía un email', async () => {
    const s = await slotAt('pucol', '20:30');
    const { booking } = await holdAndCheckout(s.id);
    const { result } = await payAndNotify(booking.stripe_session_id!);
    expect(result.result).toBe('paid');
    const b = (await q1<BookingRow>('select * from bookings where id=$1', [booking.id]))!;
    expect(b.status).toBe('paid');
    expect(b.assigned_user_id).toBeTruthy();
    const invs = await latestInvoices(b.id);
    expect(invs).toHaveLength(1);
    expect(invs[0].data).toMatchObject({ total_cents: 7859, base_cents: 6495, vat_cents: 1364, vat_rate_bp: 2100, sample: true });
    expect(invs[0].data.issuer.legal_name).toBe('Praetoria Tecnológica Sociedad Limitada');
    expect(invs[0].data.issuer.nif).toBe('');
    const pdf = await renderInvoicePdf(invs[0]);
    expect(Buffer.from(pdf).subarray(0, 5).toString()).toBe('%PDF-');
    const mail = await q('select * from email_outbox where booking_id=$1', [b.id]);
    expect(mail).toHaveLength(1);
    expect(mail[0].status).toBe('sent');
    expect(mail[0].text_body).toContain('/es/reserva/');
    expect(mail[0].text_body).not.toContain('Querido Papá Noel'); // la carta nunca viaja por email
  });

  it('evento duplicado: se ignora y no duplica factura ni email', async () => {
    const s = await slotAt('pucol', '20:45');
    const { booking } = await holdAndCheckout(s.id);
    const { ev } = await payAndNotify(booking.stripe_session_id!);
    const again = await handleStripeWebhook(ev.payload, ev.header);
    expect(again.duplicate).toBe(true);
    // Mismo pago con otro id de evento (reintento de Stripe con evento nuevo): idempotente por reserva
    const ev2 = buildSignedEvent('checkout.session.completed', ev.event.data.object as any);
    expect((await handleStripeWebhook(ev2.payload, ev2.header)).result).toBe('already');
    expect((await q1("select count(*)::int n from invoices where booking_id=$1", [booking.id]))!.n).toBe(1);
    expect((await q1("select count(*)::int n from email_outbox where booking_id=$1", [booking.id]))!.n).toBe(1);
  });

  it('rechaza webhooks sin firma válida', async () => {
    const s = await slotAt('pucol', '21:00');
    const { booking } = await holdAndCheckout(s.id);
    const done = await sim.completeSession(booking.stripe_session_id!);
    const ev = buildSignedEvent('checkout.session.completed', done!);
    await expect(handleStripeWebhook(ev.payload, 't=1,v1=deadbeef')).rejects.toThrow('firma');
    await expect(handleStripeWebhook(ev.payload.replace('7859', '1'), ev.header)).rejects.toThrow('firma');
    expect(await status(booking.id)).toBe('pending');
  });

  it('importe que no coincide: queda en revisión con alerta crítica', async () => {
    const s = await slotAt('pucol', '21:15');
    const { booking } = await holdAndCheckout(s.id);
    const done = await sim.completeSession(booking.stripe_session_id!);
    const ev = buildSignedEvent('checkout.session.completed', { ...done!, amount_total: 100 });
    await handleStripeWebhook(ev.payload, ev.header);
    expect(await status(booking.id)).toBe('needs_review');
    expect((await q1("select count(*)::int n from alerts where code='payment_needs_review'"))!.n).toBe(1);
  });

  it('eventos desordenados: un expired posterior a completed no libera la plaza', async () => {
    const s = await slotAt('pucol', '21:30');
    const { booking } = await holdAndCheckout(s.id);
    const { session } = await payAndNotify(booking.stripe_session_id!);
    const ev = buildSignedEvent('checkout.session.expired', { ...session, status: 'expired' });
    await handleStripeWebhook(ev.payload, ev.header);
    expect(await status(booking.id)).toBe('paid');
  });
});

describe('caducidad, abandono, pago fallido y reintentos', () => {
  it('pago rechazado y abandono: la sesión vence y la reconciliación libera la capacidad', async () => {
    const s = await slotAt('pucol', '23:00');
    const { booking } = await holdAndCheckout(s.id);
    // Tarjeta rechazada: en Checkout la sesión sigue abierta; la familia abandona.
    await expect(createHold(input(s.id, { email: 'otra@x.es' }))).rejects.toMatchObject({ code: 'slot_unavailable' });
    const avail = await getAvailability('pucol');
    expect(avail.status === 'ok' && avail.days[0].slots.find((x) => x.id === s.id)!.state).toBe('held');
    process.env.APP_NOW = FUTURE().toISOString();
    const r = await reconcileExpired({}, FUTURE());
    expect(r[booking.id]).toBe('released');
    expect(await status(booking.id)).toBe('expired');
    expect((await q1('select status from sim_checkout_sessions where id=$1', [booking.stripe_session_id]))!.status).toBe('expired');
    delete process.env.APP_NOW;
    const second = await createHold(input(s.id, { email: 'otra@x.es' }));
    expect(second.booking.status).toBe('pending');
  });

  it('si el pago gana la carrera a la expiración, se conserva la plaza', async () => {
    const s = await slotAt('pucol', '23:15');
    const { booking } = await holdAndCheckout(s.id);
    await sim.completeSession(booking.stripe_session_id!); // pagado, webhook aún no llegado
    const r = await reconcileExpired({}, FUTURE());
    expect(r[booking.id]).toBe('paid');
    expect(await status(booking.id)).toBe('paid');
  });

  it('confirmación tardía tras liberar: recupera la plaza si queda; si no, revisión y alerta', async () => {
    const s = await slotAt('pucol', '23:30');
    const { booking } = await holdAndCheckout(s.id);
    const done = await sim.completeSession(booking.stripe_session_id!);
    await q("update bookings set status='expired' where id=$1", [booking.id]); // liberada por error externo
    const ev = buildSignedEvent('checkout.session.completed', done!);
    expect((await handleStripeWebhook(ev.payload, ev.header)).result).toBe('paid');
    expect((await q1("select count(*)::int n from alerts where code='late_payment'"))!.n).toBe(1);

    const s2 = await slotAt('pucol', '23:45');
    const first = await holdAndCheckout(s2.id);
    const done2 = await sim.completeSession(first.booking.stripe_session_id!);
    await q("update bookings set status='expired' where id=$1", [first.booking.id]);
    const other = await holdAndCheckout(s2.id, { email: 'z@z.es' }); // alguien ocupa la plaza liberada
    expect(other.booking.status).toBe('pending');
    const ev2 = buildSignedEvent('checkout.session.completed', done2!);
    expect((await handleStripeWebhook(ev2.payload, ev2.header)).result).toBe('needs_review');
    expect((await q1("select count(*)::int n from alerts where code='payment_needs_review' and level='critical'"))!.n).toBe(1);
  });

  it('reintento tras error del servidor al crear Checkout: misma sesión gracias a la idempotencia', async () => {
    const s = await slotAt('pucol', '19:15');
    const { booking } = await createHold(input(s.id));
    simFaults.failAfterCreate = 1;
    const r1 = await ensureCheckout(booking);
    expect(r1).toEqual({ error: 'payment_unavailable' });
    expect(await status(booking.id)).toBe('pending'); // la retención se mantiene
    const again = await createHold(input(s.id, { attemptKey: booking.attempt_key }));
    expect(again.reused).toBe(true);
    const r2 = await ensureCheckout(again.booking);
    expect('url' in r2).toBe(true);
    expect((await q1('select count(*)::int n from sim_checkout_sessions'))!.n).toBe(1);
  });

  it('error incierto sin sesión registrada: se reconcilia antes de liberar', async () => {
    const s = await slotAt('pucol', '19:30');
    const { booking } = await createHold(input(s.id));
    simFaults.failAfterCreate = 1; // la sesión existe en la pasarela pero no la conocemos
    await ensureCheckout(booking);
    expect((await q1<BookingRow>('select * from bookings where id=$1', [booking.id]))!.stripe_session_id).toBeNull();
    const r = await reconcileExpired({}, FUTURE());
    expect(r[booking.id]).toBe('released');
    const sess = await q('select * from sim_checkout_sessions where booking_id=$1', [booking.id]);
    expect(sess).toHaveLength(1);
    expect(sess[0].status).toBe('expired'); // expirada en la pasarela antes de liberar
  });
});

describe('reglas del calendario', () => {
  it('estados públicos, horario 19:00–23:45 y precio desde el servidor', async () => {
    const a = await getAvailability('el-puig');
    if (a.status !== 'ok') throw new Error();
    const slots = a.days[0].slots;
    expect(a.days[0].serviceDate).toBe('2026-12-24');
    expect(slots).toHaveLength(20);
    expect(slots.filter((x) => x.afterMidnight)).toHaveLength(0);
    expect(slots[0].time).toBe('19:00');
    expect(slots.at(-1)!.time).toBe('23:45');
    expect(slots.every((x) => x.state === 'available')).toBe(true);
    expect(JSON.stringify(a)).not.toMatch(/email|adult|street/);
  });

  it('rechaza turnos cerrados, vencidos, de localidad cerrada o con la venta cerrada', async () => {
    const s = await slotAt('massamagrell', '20:00');
    await q("update slots set status='closed' where id=$1", [s.id]);
    await expect(createHold(input(s.id, { postalCode: '46130' }))).rejects.toMatchObject({ code: 'slot_closed' });

    const s2 = await slotAt('massamagrell', '20:15');
    await expect(createHold(input(s2.id, { postalCode: '46130' }), new Date('2026-12-24T18:30:00Z'))).rejects.toMatchObject({ code: 'slot_past' });

    await q("update localities set active=false where slug='massamagrell'");
    await expect(createHold(input(s2.id, { postalCode: '46130' }))).rejects.toMatchObject({ code: 'slot_closed' });
    expect((await getAvailability('massamagrell')).status).toBe('locality_closed');

    await q('update campaigns set sales_enabled=false');
    const s3 = await slotAt('museros', '20:00');
    await expect(createHold(input(s3.id, { postalCode: '46136' }))).rejects.toMatchObject({ code: 'sales_closed' });
  });

  it('valida la cobertura del domicilio', async () => {
    const s = await slotAt('rafelbunyol', '20:00');
    await expect(createHold(input(s.id, { postalCode: '46530' }))).rejects.toMatchObject({ code: 'coverage' });
    await q("update localities set excluded_terms='{Diseminado}' where slug='rafelbunyol'");
    await expect(createHold(input(s.id, { postalCode: '46138', street: 'Diseminado norte' }))).rejects.toMatchObject({ code: 'coverage' });
    expect((await createHold(input(s.id, { postalCode: '46138' }))).booking.status).toBe('pending');
  });

  it('guarda el punto de entrega de los regalos en mano y exige indicaciones si es «otro sitio»', async () => {
    const s = await slotAt('rafelbunyol', '19:00');
    const r = await createHold(input(s.id, { postalCode: '46138', handoverPoint: 'portal', handoverNotes: 'Bajo al portal', giftCount: 4 }));
    const p = await q1('select handover_point, handover_notes, gift_count from booking_private where booking_id=$1', [r.booking.id]);
    expect(p).toEqual({ handover_point: 'portal', handover_notes: 'Bajo al portal', gift_count: 4 });
    const s2 = await slotAt('rafelbunyol', '19:15');
    await expect(createHold(input(s2.id, { postalCode: '46138', handoverPoint: 'otro', handoverNotes: '' }))).rejects.toMatchObject({ code: 'validation' });
    const d = await createHold(input(s2.id, { postalCode: '46138' }));
    expect((await q1('select handover_point from booking_private where booking_id=$1', [d.booking.id]))!.handover_point).toBe('puerta');
  });

  it('valida datos obligatorios por modalidad', async () => {
    const s = await slotAt('rafelbunyol', '20:15');
    await expect(createHold(input(s.id, { postalCode: '46138', childrenNames: '' }))).rejects.toMatchObject({ code: 'validation' });
    await expect(createHold(input(s.id, { postalCode: '46138', modality: 'secreta', childrenNames: '', accessAck: false }))).rejects.toMatchObject({ code: 'validation' });
    const ok = await createHold(input(s.id, { postalCode: '46138', modality: 'secreta', childrenNames: 'no se guarda', accessAck: true }));
    const priv = await q1('select children_first_names, message from booking_private where booking_id=$1', [ok.booking.id]);
    expect(priv).toEqual({ children_first_names: null, message: null }); // en la secreta solo lo imprescindible
  });
});

describe('administración', () => {
  const admin = async () => (await q1<{ id: string }>("select id from users where role='admin'"))!.id;

  it('cierre administrativo con retención activa: no hay nuevas retenciones y el pago posterior se conserva', async () => {
    const s = await slotAt('museros', '21:00');
    await addInterpreters(s.id, 1);
    await setCapacity(s.id, 2);
    const { booking } = await holdAndCheckout(s.id, { postalCode: '46136' });
    const r = await A.updateSlots(await admin(), [s.id], { status: 'closed' });
    expect(r.errors).toHaveLength(0);
    await expect(createHold(input(s.id, { postalCode: '46136', email: 'n@n.es' }))).rejects.toMatchObject({ code: 'slot_closed' });
    await payAndNotify(booking.stripe_session_id!);
    expect(await status(booking.id)).toBe('paid');
    // cerrar la venta de la campaña no toca reservas confirmadas
    await A.setSalesEnabled(await admin(), (await q1('select id from campaigns'))!.id, false);
    expect(await status(booking.id)).toBe('paid');
  });

  it('expirar sesiones activas de un turno cerrado libera solo las no pagadas', async () => {
    const s = await slotAt('museros', '21:15');
    const { booking } = await holdAndCheckout(s.id, { postalCode: '46136' });
    await A.updateSlots(await admin(), [s.id], { status: 'closed' });
    const out = await A.expireActiveSessions(await admin(), s.id);
    expect(out[booking.id]).toBe('released');
  });

  it('la capacidad no baja de lo comprometido ni supera el personal; abrir exige capacidad', async () => {
    const s = await slotAt('museros', '21:30');
    await holdAndCheckout(s.id, { postalCode: '46136' });
    expect((await A.updateSlots(await admin(), [s.id], { capacity: 0 })).errors[0]).toMatch(/comprometidas/);
    expect((await A.updateSlots(await admin(), [s.id], { capacity: 2 })).errors[0]).toMatch(/personal/);
    const s2 = await slotAt('museros', '21:45');
    await q("update slots set capacity=0, status='closed' where id=$1", [s2.id]);
    expect((await A.updateSlots(await admin(), [s2.id], { status: 'open' })).errors[0]).toMatch(/capacidad aprobada/);
  });

  it('impide solapes del mismo intérprete entre localidades con margen de desplazamiento', async () => {
    const u = (await q1<{ id: string }>("select id from users where email='interprete.pucol@papanoel.test'"))!.id;
    const museros2000 = await slotAt('museros', '20:00');
    const museros2015 = await slotAt('museros', '20:15');
    const museros0115 = await slotAt('museros', '23:45');
    const r = await A.addCoverage(await admin(), u, [museros2000.id, museros2015.id, museros0115.id]);
    expect(r.added).toHaveLength(0); // ya cubre los 20 turnos de Puçol
    expect(r.conflicts).toHaveLength(3);

    await q('delete from slot_coverage where user_id=$1 and slot_id in (select s.id from slots s join service_days d on d.id=s.service_day_id join localities l on l.id=d.locality_id where l.slug=$2 and s.starts_at > $3)', [u, 'pucol', '2026-12-24T19:00:00Z']);
    // Cubre Puçol 20:00-20:15. Museros 20:15 queda dentro del margen de 15 min; 20:30 sí es posible.
    const r2 = await A.addCoverage(await admin(), u, [museros2015.id]);
    expect(r2.conflicts).toHaveLength(1);
    const museros2030 = await slotAt('museros', '20:30');
    const r3 = await A.addCoverage(await admin(), u, [museros2030.id]);
    expect(r3.added).toHaveLength(1);
  });

  it('cambio de intérprete y cancelación con reembolso, rectificativa y aviso', async () => {
    const s = await slotAt('el-puig', '22:30');
    const { booking } = await holdAndCheckout(s.id, { postalCode: '46540' });
    await payAndNotify(booking.stripe_session_id!);
    const other = (await q1<{ id: string }>("select id from users where email='interprete.pucol@papanoel.test'"))!.id;
    await expect(A.reassignBooking(await admin(), booking.id, other)).rejects.toThrow(/no cubre/);

    await A.cancelBooking(await admin(), booking.id, { refund: true, reason: 'Personal no disponible' });
    expect(await status(booking.id)).toBe('refunded');
    const invs = await latestInvoices(booking.id);
    expect(invs.map((i) => i.kind)).toEqual(['simplified', 'corrective']);
    expect(invs[1].data.total_cents).toBe(-9976);
    expect(invs[1].code).toMatch(/^PNC26R-/);
    expect((await q1("select count(*)::int n from email_outbox where booking_id=$1 and kind='cancellation'", [booking.id]))!.n).toBe(1);
    expect((await q1('select refunded from sim_checkout_sessions where id=$1', [booking.stripe_session_id]))!.refunded).toBe(true);
    // la plaza queda libre
    expect((await createHold(input(s.id, { postalCode: '46540', email: 'new@x.es' }))).booking.status).toBe('pending');
  });

  it('con cobros reales activos no se puede abrir la venta sin los datos del emisor', async () => {
    process.env.LIVE_PAYMENTS_ENABLED = 'true';
    try {
      const c = (await q1('select id from campaigns'))!.id;
      await expect(A.setSalesEnabled(await admin(), c, true)).rejects.toThrow(/NIF/);
    } finally {
      process.env.LIVE_PAYMENTS_ENABLED = 'false';
    }
  });
});
