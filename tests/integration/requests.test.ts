import { describe, it, expect, beforeEach, vi, afterEach } from 'vitest';
import { q, q1 } from '@/lib/db';
import { createHold, ensureCheckout, reconcileExpired, getAvailability, markPaidManually, applySessionState, type BookingRow } from '@/lib/booking';
import { acceptRequest, rejectRequest, acceptAllRequests, cancelBooking, markContacted } from '@/lib/admin';
import { saveManualPayment } from '@/lib/settings';
import { POST as createBooking } from '@/app/api/bookings/route';
import { resetDb, slotAt, input, sim, status } from './helpers';

/** Reserva en dos fases: pre-reserva sin cobro → aceptación → pago (Bizum/transferencia o tarjeta). */

async function postBooking(body: unknown) {
  const r = await createBooking(new Request('http://localhost/api/bookings', { method: 'POST', body: JSON.stringify(body), headers: { 'x-forwarded-for': '10.0.0.' + Math.floor(Math.random() * 250) } }));
  return { status: r.status, json: await r.json() };
}

const CP: Record<string, string> = { pucol: '46530', 'el-puig': '46540', rafelbunyol: '46138', massamagrell: '46130', museros: '46136' };
const inp = async (loc: string, hhmm: string, o: Record<string, unknown> = {}) => input((await slotAt(loc, hhmm)).id, { postalCode: CP[loc], ...o });
const row = async (id: string) => (await q1<BookingRow & { payment_method: string }>('select * from bookings where id=$1', [id]))!;
const mails = (id: string) => q<{ kind: string; text_body: string; subject: string }>('select kind, text_body, subject from email_outbox where booking_id=$1 order by created_at', [id]);

describe('pre-reserva sin cobro', () => {
  beforeEach(async () => {
    await resetDb('request');
  });

  it('la familia envía la pre-reserva: no hay pago, el turno queda ocupado y recibe el acuse', async () => {
    const s = await slotAt('pucol', '20:00');
    const r = await postBooking(input(s.id));
    expect(r.status).toBe(200);
    expect(r.json.status).toBe('requested');
    expect(r.json.checkoutUrl).toBeUndefined();
    const b = (await q1<{ id: string }>('select id from bookings order by created_at desc limit 1'))!;
    const bk = await row(b.id);
    expect(bk.status).toBe('requested');
    expect(bk.stripe_session_id).toBeNull();
    const m = await mails(b.id);
    expect(m.map((x) => x.kind)).toEqual(['request_received']);
    expect(m[0].text_body).toContain('24 horas');
    expect(m[0].text_body).toContain('18 de diciembre');
    const a = await getAvailability('pucol');
    if (a.status === 'not_found') throw new Error();
    expect(a.bookingMode).toBe('request');
    expect(a.days[0].slots.find((x) => x.id === s.id)!.state).toBe('full');
    // Otro intento sobre el mismo turno: ocupado.
    const again = await postBooking(input(s.id));
    expect(again.status).toBe(409);
    expect(again.json.error).toBe('slot_unavailable');
  });

  it('repetir el envío (doble clic) no duplica la pre-reserva ni el email', async () => {
    const s = await slotAt('pucol', '20:15');
    const body = input(s.id);
    const [a, b] = await Promise.all([postBooking(body), postBooking(body)]);
    expect(a.json.token).toBe(b.json.token);
    expect((await q1<{ n: number }>("select count(*)::int as n from bookings"))!.n).toBe(1);
    expect((await q1<{ n: number }>("select count(*)::int as n from email_outbox where kind='request_received'"))!.n).toBe(1);
  });

  it('aceptar con Bizum/transferencia: email con instrucciones, sin enlace de tarjeta y sin caducidad automática', async () => {
    await saveManualPayment({ bizum_phone: '600 000 111', iban: 'ES00 0000 0000 0000 0000 0000', holder: 'Praetoria Tecnológica SL', note: '' });
    const { booking } = await createHold(await inp('el-puig', '19:00'));
    await markContacted(null, booking.id);
    await acceptRequest(null, booking.id);
    const b = await row(booking.id);
    expect(b.status).toBe('pending');
    expect(b.payment_method).toBe('manual');
    expect(b.contacted_at).not.toBeNull();
    const hours = (new Date(b.hold_expires_at).getTime() - new Date(b.accepted_at!).getTime()) / 3600_000;
    expect(Math.round(hours)).toBe(48);
    const m = (await mails(booking.id)).find((x) => x.kind === 'request_accepted')!;
    expect(m.text_body).toContain('Bizum al 600 000 111');
    expect(m.text_body).toContain('ES00 0000');
    expect(m.text_body).toMatch(/PN-[0-9A-F]{6}/);
    expect(await ensureCheckout(b)).toEqual({ error: 'payment_unavailable' });
    // Pasado el plazo, la reconciliación no la libera: decide la organización.
    await reconcileExpired({}, new Date(new Date(b.hold_expires_at).getTime() + 3600_000));
    expect(await status(booking.id)).toBe('pending');
  });

  it('registrar el pago por Bizum: pagada, intérprete asignado, factura y confirmación', async () => {
    const { booking } = await createHold(await inp('museros', '21:00'));
    await acceptRequest(null, booking.id);
    expect(await markPaidManually(null, booking.id, 'bizum')).toBe('paid');
    const b = await row(booking.id);
    expect(b.status).toBe('paid');
    expect(b.payment_method).toBe('bizum');
    expect(b.assigned_user_id).not.toBeNull();
    expect((await q1<{ n: number }>('select count(*)::int as n from invoices where booking_id=$1', [booking.id]))!.n).toBe(1);
    expect((await mails(booking.id)).map((x) => x.kind)).toContain('confirmation');
    // Idempotente
    expect(await markPaidManually(null, booking.id, 'bizum')).toBe('already');
    expect((await q1<{ n: number }>('select count(*)::int as n from invoices where booking_id=$1', [booking.id]))!.n).toBe(1);
  });

  it('con Bizum la factura es real si los datos del emisor están completos, aunque Stripe siga en pruebas; la devolución no pasa por Stripe', async () => {
    const { getIssuer, saveIssuer } = await import('@/lib/settings');
    const { booking } = await createHold(await inp('museros', '21:15'));
    await markPaidManually(null, booking.id, 'transfer');
    let inv = (await q1<{ data: { sample: boolean; payment: string } }>('select data from invoices where booking_id=$1', [booking.id]))!;
    expect(inv.data.sample).toBe(true); // faltan NIF y demás datos
    expect(inv.data.payment).toBe('Pago anticipado por transferencia bancaria');

    await saveIssuer({ ...(await getIssuer()), nif: 'B00000000', postal_code: '46540', city: 'El Puig de Santa Maria', email: 'hola@parenoel.es', phone: '600000000', validated: true });
    const second = await createHold(await inp('museros', '21:30'));
    await markPaidManually(null, second.booking.id, 'bizum');
    inv = (await q1<{ data: { sample: boolean; payment: string } }>('select data from invoices where booking_id=$1', [second.booking.id]))!;
    expect(inv.data.sample).toBe(false);
    expect(inv.data.payment).toBe('Pago anticipado por Bizum');

    const admin = (await q1<{ id: string }>("select id from users where role='admin' limit 1"))!.id;
    expect((await cancelBooking(admin, second.booking.id, { refund: true, reason: 'Fuerza mayor' })).status).toBe('refunded');
    const rect = (await q1<{ data: { payment: string; total_cents: number } }>("select data from invoices where booking_id=$1 and kind='corrective'", [second.booking.id]))!;
    expect(rect.data.payment).toBe('Devolución por Bizum');
    expect(rect.data.total_cents).toBeLessThan(0);
  });

  it('rechazar: libera el turno, avisa a la familia y programa el borrado de datos', async () => {
    const { booking } = await createHold(await inp('rafelbunyol', '22:00'));
    await rejectRequest(null, booking.id, 'Sin personal');
    expect(await status(booking.id)).toBe('rejected');
    expect((await mails(booking.id)).map((x) => x.kind)).toContain('request_rejected');
    const p = await q1<{ purge_after: Date | null }>('select purge_after from booking_private where booking_id=$1', [booking.id]);
    expect(p!.purge_after).not.toBeNull();
    const again = await createHold(await inp('rafelbunyol', '22:00'));
    expect(again.booking.status).toBe('requested');
  });

  it('anular una pre-reserva desde el panel no pasa por la pasarela', async () => {
    const { booking } = await createHold(await inp('rafelbunyol', '22:15'));
    const admin = (await q1<{ id: string }>("select id from users where role='admin' limit 1"))!.id;
    expect((await cancelBooking(admin, booking.id, { refund: false, reason: 'Duplicada' })).status).toBe('cancelled');
  });

  it('aceptar con tarjeta: enlace de pago; si la sesión caduca dentro del plazo se abre otra, no se pierde la plaza', async () => {
    await q("update campaigns set payment_method='stripe'");
    const { booking } = await createHold(await inp('massamagrell', '23:00'));
    await acceptRequest(null, booking.id);
    let b = await row(booking.id);
    expect(b.payment_method).toBe('stripe');
    const co = await ensureCheckout(b);
    expect('url' in co).toBe(true);
    b = await row(booking.id);
    const first = b.stripe_session_id!;
    const expired = await sim.expireSession(first);
    expect(await applySessionState(b.id, expired, 'webhook')).toBe('session_reset');
    b = await row(booking.id);
    expect(b.status).toBe('pending');
    expect(b.stripe_session_id).toBeNull();
    expect('url' in (await ensureCheckout(b))).toBe(true);
    expect((await row(booking.id)).stripe_session_id).not.toBe(first);
  });

  it('aceptar en bloque acepta solo las pre-reservas', async () => {
    const a = await createHold(input((await slotAt('pucol', '19:00')).id));
    const b = await createHold(input((await slotAt('pucol', '19:15')).id));
    await rejectRequest(null, b.booking.id, '');
    const r = await acceptAllRequests(null);
    expect(r).toEqual({ ok: 1, failed: 0 });
    expect(await status(a.booking.id)).toBe('pending');
    expect(await status(b.booking.id)).toBe('rejected');
  });
});

describe('aviso al móvil', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    delete process.env.NTFY_TOPIC;
  });

  it('envía a ntfy el turno y el pulso de la campaña, sin datos personales', async () => {
    await resetDb('request');
    process.env.NTFY_TOPIC = 'pn-test-topic';
    const calls: { url: string; init: RequestInit }[] = [];
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      return new Response('ok');
    });
    const s = await slotAt('pucol', '20:30');
    const r = await postBooking(input(s.id, { adultName: 'Marta Secreta', phone: '611222333' }));
    expect(r.json.status).toBe('requested');
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe('https://ntfy.sh/pn-test-topic');
    const h = calls[0].init.headers as Record<string, string>;
    expect(h.Click).toMatch(/\/admin\/reservas\//);
    const body = String(calls[0].init.body);
    expect(body).toContain('Ocupados: 1 de 100');
    expect(body + h.Title).not.toContain('Marta');
    expect(body).not.toContain('611222333');
  });

  it('si ntfy falla, la pre-reserva se guarda igual', async () => {
    await resetDb('request');
    process.env.NTFY_TOPIC = 'pn-test-topic';
    vi.stubGlobal('fetch', async () => {
      throw new Error('sin red');
    });
    const s = await slotAt('pucol', '20:45');
    const r = await postBooking(input(s.id));
    expect(r.status).toBe(200);
    expect(r.json.status).toBe('requested');
  });
});
