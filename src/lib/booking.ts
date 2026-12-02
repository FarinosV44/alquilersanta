import crypto from 'node:crypto';
import { z } from 'zod';
import { q, q1, tx, type Tx } from './db';
import { config } from './config';
import { splitVat } from './money';
import { gateway } from './payments';
import { GatewayError, type CheckoutSession } from './payments/gateway';
import { localHHMM, localDateISO, DEFAULT_TZ } from './time';
import { bookingToken } from './tokens';
import { raiseAlert } from './alerts';
import { issueSimplifiedInvoice } from './invoice';
import { sendBookingConfirmation } from './email';
import type { Lang } from './i18n';

/** Estados que ocupan capacidad. Una retención pendiente ocupa plaza hasta que se reconcilia con la pasarela. */
export const COMMITTED = `('requested','pending','paid','needs_review')`;

export type BookingMode = 'request' | 'direct';

export type PublicSlotState = 'available' | 'full' | 'held' | 'closed';

export type SlotRow = {
  id: string;
  starts_at: Date;
  ends_at: Date;
  price_cents: number;
  capacity: number;
  status: 'open' | 'closed' | 'blocked';
  day_open: boolean;
  locality_active: boolean;
  campaign_status: string;
  sales_enabled: boolean;
  online_cutoff_minutes: number;
  hold_minutes: number;
  vat_rate_bp: number;
  timezone: string;
  booking_mode: BookingMode;
  decision_date: string;
  payment_window_hours: number;
  locality_id: string;
  locality_name: string;
  locality_slug: string;
  postal_codes: string[];
  excluded_terms: string[];
  service_date: string;
};

const SLOT_SELECT = `
  select s.id, s.starts_at, s.ends_at, s.price_cents, s.capacity, s.status,
         d.open as day_open, l.active as locality_active, c.status as campaign_status, c.sales_enabled,
         c.online_cutoff_minutes, c.hold_minutes, c.vat_rate_bp, c.timezone,
         c.booking_mode, to_char(c.decision_date, 'YYYY-MM-DD') as decision_date, c.payment_window_hours,
         l.id as locality_id, l.name as locality_name, l.slug as locality_slug, l.postal_codes, l.excluded_terms,
         to_char(d.service_date, 'YYYY-MM-DD') as service_date
    from slots s
    join service_days d on d.id = s.service_day_id
    join localities l on l.id = d.locality_id
    join campaigns c on c.id = d.campaign_id`;

export type ClosedReason = 'slot_closed' | 'slot_past' | 'sales_closed' | null;

export function closedReason(s: SlotRow, now: Date): ClosedReason {
  if (s.status !== 'open' || !s.day_open || !s.locality_active || s.campaign_status !== 'active' || s.capacity <= 0) return 'slot_closed';
  if (!s.sales_enabled) return 'sales_closed';
  if (now.getTime() > new Date(s.starts_at).getTime() - s.online_cutoff_minutes * 60_000) return 'slot_past';
  return null;
}

export function publicState(s: SlotRow, paid: number, held: number, now: Date): PublicSlotState {
  if (closedReason(s, now)) return 'closed';
  if (paid >= s.capacity) return 'full';
  if (paid + held >= s.capacity) return 'held';
  return 'available';
}

// ------------------------------------------------------------------ disponibilidad pública

export type AvailabilityResult =
  | { status: 'not_found' }
  | {
      status: 'ok' | 'locality_closed';
      locality: { slug: string; name: string; name_ca: string | null };
      salesEnabled: boolean;
      vatRateBp: number;
      bookingMode: BookingMode;
      decisionDate: string;
      days: {
        serviceDate: string;
        slots: { id: string; startsAt: string; time: string; localDate: string; afterMidnight: boolean; priceCents: number; state: PublicSlotState }[];
      }[];
    };

export async function getAvailability(localitySlug: string, now = config.now()): Promise<AvailabilityResult> {
  const loc = await q1<{ id: string; slug: string; name: string; name_ca: string | null; active: boolean }>(
    'select id, slug, name, name_ca, active from localities where slug = $1',
    [localitySlug],
  );
  if (!loc) return { status: 'not_found' };

  // Libera retenciones vencidas de esta localidad antes de mostrar el estado (máx. unas pocas por petición).
  await reconcileExpired({ limit: 5, localityId: loc.id }).catch(() => {});

  const rows = await q<SlotRow & { paid: number; held: number }>(
    `${SLOT_SELECT.replace('\n    from slots s', ', cnt.paid, cnt.held\n    from slots s')}
       cross join lateral (select count(*) filter (where b.status in ('requested','paid','needs_review'))::int as paid,
                                  count(*) filter (where b.status = 'pending')::int as held
                             from bookings b where b.slot_id = s.id) cnt
      where l.id = $1 and c.status = 'active'
      order by d.service_date, s.starts_at`,
    [loc.id],
  );
  const days = new Map<string, any[]>();
  let anySales = false;
  let vatRateBp = 2100;
  let bookingMode: BookingMode = 'request';
  let decisionDate = '2026-12-15';
  for (const r of rows) {
    vatRateBp = r.vat_rate_bp;
    bookingMode = r.booking_mode;
    decisionDate = r.decision_date;
    if (r.sales_enabled) anySales = true;
    const tz = r.timezone || DEFAULT_TZ;
    const localDate = localDateISO(new Date(r.starts_at), tz);
    const list = days.get(r.service_date) || [];
    list.push({
      id: r.id,
      startsAt: new Date(r.starts_at).toISOString(),
      time: localHHMM(new Date(r.starts_at), tz),
      localDate,
      afterMidnight: localDate !== r.service_date,
      priceCents: r.price_cents,
      state: publicState(r, r.paid, r.held, now),
    });
    days.set(r.service_date, list);
  }
  return {
    status: loc.active ? 'ok' : 'locality_closed',
    locality: { slug: loc.slug, name: loc.name, name_ca: loc.name_ca },
    salesEnabled: anySales,
    vatRateBp,
    bookingMode,
    decisionDate,
    days: [...days.entries()].map(([serviceDate, slots]) => ({ serviceDate, slots })),
  };
}

// ------------------------------------------------------------------ validación de la reserva

const phoneRe = /^(\+34|0034)?[6789]\d{8}$/;

export const holdInputSchema = z
  .object({
    slotId: z.string().uuid(),
    attemptKey: z.string().min(16).max(80),
    lang: z.enum(['es', 'ca']),
    modality: z.enum(['carta', 'secreta']),
    adultName: z.string().trim().min(3).max(120),
    email: z.string().trim().toLowerCase().email().max(200),
    phone: z
      .string()
      .transform((s) => s.replace(/[\s.-]/g, ''))
      .refine((s) => phoneRe.test(s), 'phone'),
    street: z.string().trim().min(2).max(160),
    streetNumber: z.string().trim().min(1).max(20),
    floorDoor: z.string().trim().max(60).optional().default(''),
    postalCode: z.string().trim().regex(/^\d{5}$/),
    accessNotes: z.string().trim().max(600).optional().default(''),
    coverageAck: z.literal(true),
    childrenNames: z.string().trim().max(200).optional().default(''),
    positiveNotes: z.string().trim().max(800).optional().default(''),
    message: z.string().trim().max(4000).optional().default(''),
    uploads: z.array(z.object({ id: z.string().uuid(), key: z.string().min(20).max(100) })).max(3).optional().default([]),
    candies: z.boolean(),
    handoverPoint: z.enum(['puerta', 'portal', 'calle', 'otro']).optional().default('puerta'),
    handoverNotes: z.string().trim().max(300).optional().default(''),
    giftCount: z.coerce.number().int().min(1).max(40).optional().nullable(),
    giftsAck: z.literal(true),
    presenceAck: z.literal(true),
    accessAck: z.boolean().optional().default(false),
    termsAck: z.literal(true),
  })
  .superRefine((v, ctx) => {
    if (v.modality === 'carta' && !v.childrenNames) ctx.addIssue({ code: 'custom', path: ['childrenNames'], message: 'nameNeeded' });
    if (v.modality === 'secreta' && !v.accessAck) ctx.addIssue({ code: 'custom', path: ['accessAck'], message: 'required' });
    if (v.handoverPoint === 'otro' && !v.handoverNotes) ctx.addIssue({ code: 'custom', path: ['handoverNotes'], message: 'required' });
  });

export type HoldInput = z.infer<typeof holdInputSchema>;

export function normalize(s: string) {
  return s
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

/** Cobertura: municipio fijado por el calendario + CP de la lista + calle no excluida + confirmación del adulto. */
export function checkCoverage(slot: Pick<SlotRow, 'postal_codes' | 'excluded_terms'>, input: Pick<HoldInput, 'postalCode' | 'street'>) {
  if (slot.postal_codes.length && !slot.postal_codes.includes(input.postalCode)) return 'postal' as const;
  const street = normalize(input.street);
  if (slot.excluded_terms.some((t) => t && street.includes(normalize(t)))) return 'excluded' as const;
  return null;
}

export class BookingError extends Error {
  constructor(public code: string, public status = 400, public details?: unknown) {
    super(code);
  }
}

// ------------------------------------------------------------------ retención atómica

export type BookingRow = {
  id: string;
  slot_id: string;
  attempt_key: string;
  lang: Lang;
  modality: 'carta' | 'secreta';
  status: 'requested' | 'pending' | 'paid' | 'needs_review' | 'expired' | 'cancelled' | 'refunded' | 'rejected';
  price_cents: number;
  vat_rate_bp: number;
  base_cents: number;
  vat_cents: number;
  currency: string;
  hold_expires_at: Date;
  stripe_session_id: string | null;
  stripe_payment_intent: string | null;
  checkout_url: string | null;
  checkout_attempts: number;
  accepted_at: Date | null;
  contacted_at: Date | null;
  payment_method: 'stripe' | 'manual' | 'bizum' | 'transfer' | null;
  adult_name: string;
  email: string;
  phone: string;
  candies: boolean;
  assigned_user_id: string | null;
  paid_at: Date | null;
  created_at: Date;
};

async function countCommitted(c: Tx, slotId: string) {
  const r = await c.query(`select count(*)::int as n from bookings where slot_id = $1 and status in ${COMMITTED}`, [slotId]);
  return r.rows[0].n as number;
}

/**
 * Crea (o recupera, si se repite el mismo intento) una retención. El bloqueo FOR UPDATE de la fila del turno
 * serializa a todos los compradores de ese turno: el recuento y la inserción ocurren dentro de la misma transacción.
 */
export async function createHold(raw: unknown, now = config.now()): Promise<{ booking: BookingRow; reused: boolean }> {
  const parsed = holdInputSchema.safeParse(raw);
  if (!parsed.success) {
    throw new BookingError('validation', 422, parsed.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })));
  }
  const input = parsed.data;

  const prior = await q1<BookingRow>('select * from bookings where attempt_key = $1', [input.attemptKey]);
  if (prior) return { booking: prior, reused: true };

  const pre = await q1<SlotRow>(`${SLOT_SELECT} where s.id = $1`, [input.slotId]);
  if (!pre) throw new BookingError('slot_unavailable', 409);
  const cov = checkCoverage(pre, input);
  if (cov) throw new BookingError('coverage', 422, [{ path: cov === 'postal' ? 'postalCode' : 'street', message: cov }]);

  // Antes de bloquear: si hay retenciones vencidas en el turno, se reconcilian (puede llamar a la pasarela).
  await reconcileExpired({ limit: 10, slotId: input.slotId }, now).catch(() => {});

  try {
    const booking = await tx(async (c) => {
      const s = (await c.query<SlotRow>(`${SLOT_SELECT} where s.id = $1 for update of s`, [input.slotId])).rows[0];
      if (!s) throw new BookingError('slot_unavailable', 409);
      // Mismo intento que esperaba el bloqueo (doble clic): devolvemos la reserva ya creada.
      const same = (await c.query<BookingRow>('select * from bookings where attempt_key = $1', [input.attemptKey])).rows[0];
      if (same) return { ...same, __reused: true } as BookingRow & { __reused?: boolean };
      const reason = closedReason(s, now);
      if (reason) throw new BookingError(reason, 409);
      const used = await countCommitted(c, s.id);
      if (used >= s.capacity) throw new BookingError('slot_unavailable', 409);

      // Modo solicitud: no hay cobro ni retención con caducidad; la plaza queda ocupada hasta que se acepte o rechace.
      const requestMode = s.booking_mode === 'request';
      const holdMs = Math.max(30, s.hold_minutes) * 60_000 + 60_000; // Checkout exige ≥30 min; +1 min de margen
      const expires = requestMode ? new Date(s.starts_at) : new Date(now.getTime() + holdMs);
      const v = splitVat(s.price_cents, s.vat_rate_bp);
      const b = (
        await c.query<BookingRow>(
          `insert into bookings (slot_id, attempt_key, lang, modality, status, price_cents, vat_rate_bp, base_cents, vat_cents,
                                 hold_expires_at, adult_name, email, phone, candies, gifts_ack, presence_ack, terms_ack)
           values ($1,$2,$3,$4,$14,$5,$6,$7,$8,$9,$10,$11,$12,$13,true,true,true) returning *`,
          [s.id, input.attemptKey, input.lang, input.modality, v.totalCents, v.vatRateBp, v.baseCents, v.vatCents, expires,
           input.adultName, input.email, input.phone, input.candies, requestMode ? 'requested' : 'pending'],
        )
      ).rows[0];
      await c.query(
        `insert into booking_private (booking_id, street, street_number, floor_door, postal_code, municipality, access_notes,
                                      children_first_names, positive_notes, message, handover_point, handover_notes, gift_count)
         values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
        [b.id, input.street, input.streetNumber, input.floorDoor, input.postalCode, s.locality_name, input.accessNotes,
         input.modality === 'carta' ? input.childrenNames : null,
         input.modality === 'carta' ? input.positiveNotes : null,
         input.modality === 'carta' ? input.message : null,
         input.handoverPoint, input.handoverNotes || null, input.giftCount ?? null],
      );
      if (input.modality === 'carta') {
        for (const u of input.uploads) {
          const r = await c.query(
            'update letter_files set booking_id = $1 where id = $2 and booking_id is null and upload_key_hash = $3',
            [b.id, u.id, sha256(u.key)],
          );
          if (r.rowCount !== 1) throw new BookingError('validation', 422, [{ path: 'uploads', message: 'upload' }]);
        }
      }
      return b;
    });
    const reused = !!(booking as BookingRow & { __reused?: boolean }).__reused;
    delete (booking as BookingRow & { __reused?: boolean }).__reused;
    return { booking, reused };
  } catch (e: any) {
    // Doble clic simultáneo: la segunda inserción choca con attempt_key único → devolvemos la primera.
    if (e?.code === '23505' && String(e?.constraint || '').includes('attempt_key')) {
      const b = await q1<BookingRow>('select * from bookings where attempt_key = $1', [input.attemptKey]);
      if (b) return { booking: b, reused: true };
    }
    throw e;
  }
}

export function sha256(s: string) {
  return crypto.createHash('sha256').update(s).digest('hex');
}

/** Crea (o recupera por idempotencia) la sesión de Checkout de una retención pendiente. */
export async function ensureCheckout(b: BookingRow): Promise<{ url: string } | { error: 'payment_unavailable' | 'not_pending' }> {
  if (b.status !== 'pending') return { error: 'not_pending' };
  if (b.payment_method === 'manual') return { error: 'payment_unavailable' }; // se paga por Bizum o transferencia
  if (b.stripe_session_id && b.checkout_url) {
    const s = await gateway().retrieveSession(b.stripe_session_id).catch(() => null);
    if (s && s.status === 'open' && s.url) return { url: s.url };
    if (s) {
      await applySessionState(b.id, s);
      return { error: 'not_pending' };
    }
    return { error: 'payment_unavailable' };
  }
  const token = bookingToken(b.id);
  const slot = await q1<{ starts_at: Date; locality_name: string; timezone: string }>(
    `select s.starts_at, l.name as locality_name, c.timezone from slots s join service_days d on d.id=s.service_day_id
       join localities l on l.id=d.locality_id join campaigns c on c.id=d.campaign_id where s.id=$1`,
    [b.slot_id],
  );
  const desc = `Visita de Papá Noel (${b.modality === 'carta' ? 'la carta' : 'secreta'}) · ${slot?.locality_name} · 24/12/2026 ${slot ? localHHMM(new Date(slot.starts_at), slot.timezone) : ''}`;
  // La sesión vence 1 minuto antes que la retención: nunca puede pagarse una plaza ya liberada.
  // En una pre-reserva aceptada el plazo de pago puede superar las 24 h que permite Stripe: la sesión dura como
  // mucho 23 h y, si caduca antes que el plazo, se abre otra al volver a pulsar «Pagar».
  let expiresAt = new Date(new Date(b.hold_expires_at).getTime() - 60_000);
  if (b.accepted_at) expiresAt = new Date(Math.min(expiresAt.getTime(), config.now().getTime() + 23 * 3600_000));
  try {
    const s = await gateway().createCheckoutSession({
      bookingId: b.id,
      amountCents: b.price_cents,
      description: desc,
      customerEmail: b.email,
      expiresAt,
      idempotencyKey: checkoutKey(b),
      successUrl: `${config.appUrl}/${b.lang}/reserva/${token}?pago=ok`,
      cancelUrl: `${config.appUrl}/${b.lang}/reserva/${token}?pago=cancelado`,
      locale: b.lang === 'es' ? 'es' : 'auto',
    });
    await q('update bookings set stripe_session_id = $2, checkout_url = $3, updated_at = now() where id = $1 and stripe_session_id is null', [
      b.id,
      s.id,
      s.url,
    ]);
    if (!s.url) return { error: 'payment_unavailable' };
    return { url: s.url };
  } catch (e) {
    if (e instanceof GatewayError) {
      // La retención se conserva. Un reintento con la misma clave de idempotencia recupera la sesión si llegó a crearse.
      await raiseAlert('warning', 'checkout_create_failed', `No se pudo crear Checkout: ${e.message}`, b.id);
      return { error: 'payment_unavailable' };
    }
    throw e;
  }
}

export function checkoutKey(b: Pick<BookingRow, 'id' | 'checkout_attempts'>) {
  return b.checkout_attempts ? `checkout_${b.id}_${b.checkout_attempts}` : `checkout_${b.id}`;
}

// ------------------------------------------------------------------ confirmación y liberación

/** Aplica el estado real de una sesión (de webhook o de consulta a la pasarela) a la reserva. */
export async function applySessionState(bookingId: string, s: CheckoutSession, source = 'reconcile') {
  if (s.status === 'complete' && s.payment_status === 'paid') return confirmPaid(bookingId, s, source);
  if (s.status === 'expired') {
    // Reserva aceptada con plazo de pago aún vigente: caduca la sesión, no la reserva. Se podrá abrir otra.
    const r = await q(
      `update bookings set stripe_session_id = null, checkout_url = null, checkout_attempts = checkout_attempts + 1, updated_at = now()
        where id = $1 and status = 'pending' and accepted_at is not null and stripe_session_id = $2 and hold_expires_at > $3 returning id`,
      [bookingId, s.id, config.now()],
    );
    if (r.length) return 'session_reset';
    return releaseBooking(bookingId, 'checkout_expired', s.id);
  }
  return 'noop';
}

/**
 * Confirma un pago verificado. Idempotente. Compara identificador, importe, moneda y estado.
 * Si la plaza se había liberado (pago tardío), intenta recuperarla; si no hay capacidad, queda en revisión con alerta.
 */
export async function confirmPaid(bookingId: string, s: CheckoutSession, source: string): Promise<string> {
  const result = await tx(async (c) => {
    const pre = (await c.query<{ slot_id: string }>('select slot_id from bookings where id = $1', [bookingId])).rows[0];
    if (!pre) return { r: 'unknown_booking' as const };
    await c.query('select id from slots where id = $1 for update', [pre.slot_id]);
    const b = (await c.query<BookingRow>('select * from bookings where id = $1 for update', [bookingId])).rows[0];

    if (b.status === 'paid' || b.status === 'needs_review' || b.status === 'refunded') return { r: 'already' as const, b };

    const mismatch: string[] = [];
    if (b.stripe_session_id && b.stripe_session_id !== s.id) mismatch.push('session_id');
    if (s.amount_total !== b.price_cents) mismatch.push('amount');
    if ((s.currency || '').toLowerCase() !== b.currency) mismatch.push('currency');
    if (s.payment_status !== 'paid') mismatch.push('payment_status');

    let status: 'paid' | 'needs_review' = 'paid';
    let reason: string | null = null;
    if (mismatch.length) {
      status = 'needs_review';
      reason = 'discrepancia: ' + mismatch.join(', ');
    } else if (b.status !== 'pending') {
      // Pago tardío sobre una reserva liberada/cancelada: se recupera la plaza solo si queda capacidad.
      const cap = (await c.query<{ capacity: number }>('select capacity from slots where id = $1', [b.slot_id])).rows[0].capacity;
      const used = await countCommitted(c, b.slot_id);
      if (used >= cap) {
        status = 'needs_review';
        reason = `pago tardío sin capacidad (estado previo ${b.status})`;
      } else {
        reason = `pago tardío recuperado (estado previo ${b.status})`;
      }
    }

    // Asignación automática a un intérprete que cubra el turno y no tenga ya otra visita en él.
    const assigned = status === 'paid' ? await pickInterpreter(c, b.slot_id) : null;

    const upd = (
      await c.query<BookingRow>(
        `update bookings set status = $2, stripe_session_id = coalesce(stripe_session_id, $3), stripe_payment_intent = $4,
                paid_at = $5, review_reason = $6, assigned_user_id = coalesce(assigned_user_id, $7), updated_at = now()
          where id = $1 returning *`,
        [b.id, status, s.id, s.payment_intent, config.now(), reason, assigned],
      )
    ).rows[0];
    if (status === 'paid') await issueSimplifiedInvoice(c, upd.id);
    return { r: status, b: upd, reason, assigned };
  });

  if (result.r === 'unknown_booking') {
    await raiseAlert('critical', 'payment_unknown_booking', `Pago ${s.id} sin reserva asociada (${source})`);
    return result.r;
  }
  if (result.r === 'needs_review') {
    await raiseAlert('critical', 'payment_needs_review', `Cobro aceptado que requiere revisión: ${result.reason}`, bookingId);
  }
  if (result.r === 'paid') {
    if (!result.assigned) await raiseAlert('warning', 'no_interpreter', 'Reserva pagada sin intérprete libre asignado', bookingId);
    if (result.reason) await raiseAlert('warning', 'late_payment', result.reason, bookingId);
  }
  if (result.r === 'paid' || result.r === 'already') {
    // Envío idempotente (único por reserva y tipo): un reintento no duplica el email.
    await sendBookingConfirmation(bookingId).catch((e) => raiseAlert('warning', 'email_failed', String(e?.message || e), bookingId));
  }
  return result.r;
}

/** Intérprete que cubre el turno y no tiene ya otra visita en él (el de menos carga). */
async function pickInterpreter(c: Tx, slotId: string): Promise<string | null> {
  const free = await c.query<{ user_id: string }>(
    `select sc.user_id from slot_coverage sc join users u on u.id = sc.user_id and u.active
      where sc.slot_id = $1
        and not exists (select 1 from bookings x where x.slot_id = sc.slot_id and x.assigned_user_id = sc.user_id and x.status in ('paid','needs_review'))
      order by (select count(*) from bookings y where y.assigned_user_id = sc.user_id and y.status in ('paid','needs_review')), sc.created_at
      limit 1`,
    [slotId],
  );
  return free.rows[0]?.user_id || null;
}

/**
 * Registra un pago recibido fuera de la web (Bizum o transferencia). Vale para pre-reservas aceptadas o aún sin aceptar.
 * Emite la factura simplificada y envía la confirmación, igual que un pago con tarjeta.
 */
export async function markPaidManually(actor: string | null, bookingId: string, method: 'bizum' | 'transfer') {
  if (method !== 'bizum' && method !== 'transfer') throw new BookingError('validation');
  const r = await tx(async (c) => {
    const pre = (await c.query<{ slot_id: string }>('select slot_id from bookings where id = $1', [bookingId])).rows[0];
    if (!pre) throw new BookingError('not_found', 404);
    await c.query('select id from slots where id = $1 for update', [pre.slot_id]);
    const b = (await c.query<BookingRow>('select * from bookings where id = $1 for update', [bookingId])).rows[0];
    if (b.status === 'paid') return { already: true, assigned: b.assigned_user_id };
    if (b.status !== 'requested' && b.status !== 'pending') throw new BookingError('not_payable', 409, b.status);
    if (b.stripe_session_id) throw new BookingError('stripe_session_open', 409);
    const assigned = await pickInterpreter(c, b.slot_id);
    await c.query(
      `update bookings set status = 'paid', paid_at = $2, payment_method = $3, accepted_at = coalesce(accepted_at, $2),
              assigned_user_id = coalesce(assigned_user_id, $4), updated_at = now() where id = $1`,
      [bookingId, config.now(), method, assigned],
    );
    await issueSimplifiedInvoice(c, bookingId);
    await c.query('insert into audit_log(user_id, action, entity, entity_id, details) values ($1,$2,$3,$4,$5)', [
      actor, 'mark_paid_manual', 'booking', bookingId, JSON.stringify({ method }),
    ]);
    return { already: false, assigned };
  });
  if (!r.already && !r.assigned) await raiseAlert('warning', 'no_interpreter', 'Reserva pagada sin intérprete libre asignado', bookingId);
  await sendBookingConfirmation(bookingId).catch((e) => raiseAlert('warning', 'email_failed', String(e?.message || e), bookingId));
  return r.already ? 'already' : 'paid';
}

/** Libera una retención pendiente. Solo se llama tras comprobar con la pasarela que la sesión no está ni puede estar pagada. */
export async function releaseBooking(bookingId: string, reason: string, sessionId?: string): Promise<string> {
  const r = await q(
    `update bookings set status = 'expired', review_reason = $2, updated_at = now()
      where id = $1 and status = 'pending' and ($3::text is null or stripe_session_id is null or stripe_session_id = $3) returning id`,
    [bookingId, reason, sessionId ?? null],
  );
  if (r.length) {
    await schedulePurge(bookingId);
    return 'released';
  }
  return 'noop';
}

async function schedulePurge(bookingId: string) {
  // Cartas y domicilio de reservas no pagadas: se borran tras el plazo de retención acordado (por defecto 7 días).
  const days = Number(process.env.ABANDONED_RETENTION_DAYS || 7);
  await q("update booking_private set purge_after = now() + make_interval(days => $2) where booking_id = $1", [bookingId, days]);
}

/**
 * Reconciliación de una reserva pendiente con la pasarela. Nunca libera sin haber comprobado que la sesión
 * está expirada (o expirándola primero). Si la sesión no llegó a registrarse por un error incierto, la recupera
 * con la misma clave de idempotencia antes de decidir.
 */
export async function reconcileBooking(bookingId: string, now = config.now(), opts: { force?: boolean } = {}): Promise<string> {
  const b = await q1<BookingRow>('select * from bookings where id = $1', [bookingId]);
  if (!b || b.status !== 'pending') return 'noop';
  const expired = new Date(b.hold_expires_at) <= now;
  const g = gateway();

  let sessionId = b.stripe_session_id;
  if (!sessionId) {
    if (!expired && !opts.force) return 'noop';
    try {
      // Mismo idempotencyKey: si la sesión se creó pese al error, Stripe devuelve esa misma sesión.
      const s = await g.createCheckoutSession({
        bookingId: b.id,
        amountCents: b.price_cents,
        description: 'reconciliación',
        customerEmail: b.email,
        expiresAt: new Date(now.getTime() + 31 * 60_000),
        idempotencyKey: checkoutKey(b),
        successUrl: config.appUrl,
        cancelUrl: config.appUrl,
        locale: 'auto',
      });
      sessionId = s.id;
      await q('update bookings set stripe_session_id = $2 where id = $1 and stripe_session_id is null', [b.id, s.id]);
    } catch (e) {
      await raiseAlert('warning', 'reconcile_failed', `No se pudo reconciliar la retención sin sesión: ${(e as Error).message}`, b.id);
      return 'deferred';
    }
  }

  let s: CheckoutSession;
  try {
    s = await g.retrieveSession(sessionId);
    if (s.status === 'open') {
      if (!expired && !opts.force) return 'noop';
      s = await g.expireSession(sessionId); // si el pago gana la carrera, vuelve como complete
    }
  } catch (e) {
    await raiseAlert('warning', 'reconcile_failed', `Fallo de red al reconciliar: ${(e as Error).message}`, b.id);
    return 'deferred';
  }
  return applySessionState(b.id, s, 'reconcile');
}

export async function reconcileExpired(opts: { limit?: number; slotId?: string; localityId?: string } = {}, now = config.now()) {
  const rows = await q<{ id: string }>(
    `select b.id from bookings b
       join slots s on s.id = b.slot_id join service_days d on d.id = s.service_day_id
      where b.status = 'pending' and b.hold_expires_at <= $1
        and coalesce(b.payment_method, 'stripe') = 'stripe' -- los pagos por Bizum/transferencia no caducan solos: decide la organización
        and ($2::uuid is null or b.slot_id = $2) and ($3::uuid is null or d.locality_id = $3)
      order by b.hold_expires_at limit $4`,
    [now, opts.slotId ?? null, opts.localityId ?? null, opts.limit ?? 50],
  );
  const out: Record<string, string> = {};
  for (const r of rows) out[r.id] = await reconcileBooking(r.id, now);
  return out;
}

export async function findBookingByToken(token: string) {
  const { verifyBookingToken } = await import('./tokens');
  const id = verifyBookingToken(token);
  if (!id) return null;
  return (await q1<BookingRow>('select * from bookings where id = $1', [id])) || null;
}
