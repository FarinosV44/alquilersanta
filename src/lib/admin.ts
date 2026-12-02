import { q, q1, tx, type Tx } from './db';
import { config } from './config';
import { audit } from './auth';
import { generateSlots, type PriceTier } from './time';
import { COMMITTED, reconcileBooking, BookingError } from './booking';
import { gateway } from './payments';
import { issueCorrectiveInvoice, issueFullInvoice } from './invoice';
import { sendCancellationEmail, sendRequestEmail } from './email';
import { getIssuer, issuerMissing } from './settings';
import { raiseAlert } from './alerts';

export class AdminError extends Error {}

const slugRe = /^[a-z0-9]+(-[a-z0-9]+)*$/;

// ------------------------------------------------------------------ campañas

import { DEFAULT_TIERS } from './defaults';
export { DEFAULT_TIERS };

export async function createCampaign(actor: string | null, v: { slug: string; name: string; tiers?: PriceTier[] }) {
  if (!slugRe.test(v.slug)) throw new AdminError('Slug no válido (minúsculas, números y guiones)');
  const r = await q1('insert into campaigns(slug, name, price_tiers) values ($1,$2,$3) returning *', [v.slug, v.name, JSON.stringify(v.tiers || DEFAULT_TIERS)]);
  await audit(actor, 'create_campaign', 'campaign', r.id, v);
  return r;
}

export async function updateCampaign(
  actor: string,
  id: string,
  v: Partial<{ name: string; status: string; online_cutoff_minutes: number; hold_minutes: number; travel_buffer_minutes: number; vat_rate_bp: number; price_tiers: PriceTier[] }>,
) {
  const allowed = ['name', 'status', 'online_cutoff_minutes', 'hold_minutes', 'travel_buffer_minutes', 'vat_rate_bp', 'price_tiers'] as const;
  const sets: string[] = [];
  const vals: unknown[] = [id];
  for (const k of allowed) {
    if (v[k] === undefined) continue;
    vals.push(k === 'price_tiers' ? JSON.stringify(v[k]) : v[k]);
    sets.push(`${k} = $${vals.length}`);
  }
  if (v.hold_minutes !== undefined && v.hold_minutes < 30) throw new AdminError('La retención no puede ser inferior a 30 minutos (mínimo de Stripe Checkout)');
  if (!sets.length) return;
  await q(`update campaigns set ${sets.join(', ')} where id = $1`, vals);
  await audit(actor, 'update_campaign', 'campaign', id, v);
}

/** Abre o cierra la venta online de una campaña. Con cobros reales activos exige los datos del emisor validados. */
export async function setSalesEnabled(actor: string, campaignId: string, enabled: boolean) {
  if (enabled && config.livePaymentsEnabled) {
    const missing = issuerMissing(await getIssuer());
    if (missing.length) throw new AdminError('No se puede abrir la venta real. Falta: ' + missing.join(', '));
  }
  if (enabled) {
    const c = await q1<{ status: string }>('select status from campaigns where id=$1', [campaignId]);
    if (c?.status !== 'active') throw new AdminError('Activa la campaña antes de abrir la venta');
  }
  await q('update campaigns set sales_enabled = $2 where id = $1', [campaignId, enabled]);
  await audit(actor, enabled ? 'open_sales' : 'close_sales', 'campaign', campaignId);
}

// ------------------------------------------------------------------ localidades y jornadas

export async function createLocality(
  actor: string | null,
  v: { slug: string; name: string; name_ca?: string; postal_codes: string[]; excluded_terms?: string[]; coverage_notes?: string; sort_order?: number },
) {
  if (!slugRe.test(v.slug)) throw new AdminError('Slug no válido (minúsculas, números y guiones)');
  if (v.postal_codes.some((p) => !/^\d{5}$/.test(p))) throw new AdminError('Códigos postales no válidos');
  const r = await q1(
    `insert into localities(slug, name, name_ca, postal_codes, excluded_terms, coverage_notes, sort_order)
     values ($1,$2,$3,$4,$5,$6,$7) returning *`,
    [v.slug, v.name, v.name_ca || null, v.postal_codes, v.excluded_terms || [], v.coverage_notes || null, v.sort_order ?? 0],
  );
  await audit(actor, 'create_locality', 'locality', r.id, v);
  return r;
}

export async function updateLocality(actor: string, id: string, v: { name?: string; name_ca?: string | null; postal_codes?: string[]; excluded_terms?: string[]; coverage_notes?: string | null; active?: boolean }) {
  if (v.postal_codes?.some((p) => !/^\d{5}$/.test(p))) throw new AdminError('Códigos postales no válidos');
  await q(
    `update localities set name = coalesce($2, name), name_ca = coalesce($3, name_ca), postal_codes = coalesce($4, postal_codes),
            excluded_terms = coalesce($5, excluded_terms), coverage_notes = coalesce($6, coverage_notes), active = coalesce($7, active)
      where id = $1`,
    [id, v.name ?? null, v.name_ca ?? null, v.postal_codes ?? null, v.excluded_terms ?? null, v.coverage_notes ?? null, v.active ?? null],
  );
  await audit(actor, v.active === false ? 'close_locality' : v.active === true ? 'open_locality' : 'update_locality', 'locality', id, v);
}

/**
 * Da de alta una jornada (fecha comercial) para una localidad y genera sus turnos con las tarifas de la campaña.
 * Los turnos nacen con capacidad 0: no se venden hasta que se aprueba capacidad y se asigna personal.
 */
export async function addServiceDay(
  actor: string | null,
  v: { campaignId: string; localityId: string; serviceDate: string; windowStart?: string; windowEnd?: string; capacity?: number },
) {
  return tx(async (c) => {
    const camp = (await c.query('select * from campaigns where id=$1', [v.campaignId])).rows[0];
    if (!camp) throw new AdminError('Campaña inexistente');
    const day = (
      await c.query(
        'insert into service_days(campaign_id, locality_id, service_date) values ($1,$2,$3) on conflict (campaign_id, locality_id, service_date) do update set open = service_days.open returning *',
        [v.campaignId, v.localityId, v.serviceDate],
      )
    ).rows[0];
    const slots = generateSlots({
      serviceDate: v.serviceDate,
      windowStart: v.windowStart || '19:00',
      windowEnd: v.windowEnd || '00:00',
      slotMinutes: camp.slot_minutes,
      tiers: camp.price_tiers,
      timeZone: camp.timezone,
    });
    for (const s of slots) {
      await c.query(
        'insert into slots(service_day_id, starts_at, ends_at, price_cents, capacity) values ($1,$2,$3,$4,$5) on conflict (service_day_id, starts_at) do nothing',
        [day.id, s.startsAt, s.endsAt, s.priceCents, v.capacity ?? 0],
      );
    }
    await c.query('insert into audit_log(user_id, action, entity, entity_id, details) values ($1,$2,$3,$4,$5)', [
      actor,
      'add_service_day',
      'service_day',
      day.id,
      JSON.stringify({ ...v, slots: slots.length }),
    ]);
    return { day, slots: slots.length };
  });
}

export async function setDayOpen(actor: string, dayId: string, open: boolean) {
  await q('update service_days set open = $2 where id = $1', [dayId, open]);
  await audit(actor, open ? 'open_day' : 'close_day', 'service_day', dayId);
}

// ------------------------------------------------------------------ turnos

async function slotUsage(c: Tx, slotId: string) {
  const r = await c.query(
    `select (select count(*) from bookings where slot_id=$1 and status in ${COMMITTED})::int as committed,
            (select count(*) from slot_coverage sc join users u on u.id=sc.user_id and u.active where sc.slot_id=$1)::int as staff`,
    [slotId],
  );
  return r.rows[0] as { committed: number; staff: number };
}

/**
 * Cambios masivos en turnos. Cerrar o bloquear corta nuevas retenciones; nunca borra reservas.
 * La capacidad no puede bajar de lo comprometido (pagadas + retenciones activas) ni superar el personal asignado.
 * Un cambio de precio afecta solo a retenciones futuras: los importes de reservas y sesiones activas están congelados.
 */
export async function updateSlots(
  actor: string,
  slotIds: string[],
  v: { status?: 'open' | 'closed' | 'blocked'; block_reason?: string | null; price_cents?: number; capacity?: number },
) {
  if (v.price_cents !== undefined && (!Number.isInteger(v.price_cents) || v.price_cents <= 0)) throw new AdminError('Precio no válido');
  if (v.capacity !== undefined && (!Number.isInteger(v.capacity) || v.capacity < 0)) throw new AdminError('Capacidad no válida');
  return tx(async (c) => {
    const errors: string[] = [];
    for (const id of slotIds) {
      const s = (await c.query('select * from slots where id=$1 for update', [id])).rows[0];
      if (!s) continue;
      const u = await slotUsage(c, id);
      if (v.capacity !== undefined) {
        if (v.capacity < u.committed) {
          errors.push(`${new Date(s.starts_at).toISOString()}: la capacidad no puede bajar de ${u.committed} (comprometidas)`);
          continue;
        }
        if (v.capacity > u.staff) {
          errors.push(`${new Date(s.starts_at).toISOString()}: capacidad ${v.capacity} supera el personal asignado (${u.staff})`);
          continue;
        }
      }
      if (v.status === 'open') {
        const cap = v.capacity ?? s.capacity;
        if (cap <= 0) {
          errors.push(`${new Date(s.starts_at).toISOString()}: para abrir hace falta capacidad aprobada`);
          continue;
        }
      }
      await c.query(
        `update slots set status = coalesce($2, status), block_reason = case when $2::text is null then block_reason when $2 = 'blocked' then $3 else null end,
                price_cents = coalesce($4, price_cents), capacity = coalesce($5, capacity) where id = $1`,
        [id, v.status ?? null, v.block_reason ?? null, v.price_cents ?? null, v.capacity ?? null],
      );
    }
    await c.query('insert into audit_log(user_id, action, entity, entity_id, details) values ($1,$2,$3,$4,$5)', [
      actor,
      'update_slots',
      'slot',
      slotIds.length === 1 ? slotIds[0] : null,
      JSON.stringify({ ...v, slotIds, errors }),
    ]);
    return { errors };
  });
}

// ------------------------------------------------------------------ personal y solapes

type SlotInfo = { id: string; starts_at: Date; ends_at: Date; locality_id: string; locality_name: string; travel_buffer_minutes: number };

async function slotInfo(c: Tx, id: string) {
  return (
    await c.query<SlotInfo>(
      `select s.id, s.starts_at, s.ends_at, d.locality_id, l.name as locality_name, c.travel_buffer_minutes
         from slots s join service_days d on d.id=s.service_day_id join localities l on l.id=d.locality_id join campaigns c on c.id=d.campaign_id
        where s.id=$1`,
      [id],
    )
  ).rows[0];
}

/** Dos turnos de un mismo intérprete chocan si se solapan, o si están en localidades distintas sin el margen de desplazamiento. */
export function coverageConflict(a: SlotInfo, b: SlotInfo) {
  const buf = a.locality_id === b.locality_id ? 0 : Math.max(a.travel_buffer_minutes, b.travel_buffer_minutes) * 60_000;
  const as = new Date(a.starts_at).getTime();
  const ae = new Date(a.ends_at).getTime() + buf;
  const bs = new Date(b.starts_at).getTime();
  const be = new Date(b.ends_at).getTime() + buf;
  return as < be && bs < ae;
}

export async function addCoverage(actor: string, userId: string, slotIds: string[]) {
  return tx(async (c) => {
    // Serializa cambios de un mismo intérprete
    const u = (await c.query("select id, role, active from users where id=$1 for update", [userId])).rows[0];
    if (!u || !u.active || u.role !== 'interpreter') throw new AdminError('La persona no es un intérprete activo');
    const existing = (await c.query<{ slot_id: string }>('select slot_id from slot_coverage where user_id=$1', [userId])).rows.map((r) => r.slot_id);
    const mine: SlotInfo[] = [];
    for (const id of existing) mine.push(await slotInfo(c, id));
    const added: string[] = [];
    const conflicts: string[] = [];
    for (const id of slotIds) {
      if (existing.includes(id)) continue;
      const t = await slotInfo(c, id);
      if (!t) continue;
      const clash = mine.find((m) => m.id !== t.id && coverageConflict(m, t));
      if (clash) {
        conflicts.push(`${t.locality_name} ${new Date(t.starts_at).toISOString()} choca con ${clash.locality_name} ${new Date(clash.starts_at).toISOString()}`);
        continue;
      }
      await c.query('insert into slot_coverage(slot_id, user_id) values ($1,$2)', [id, userId]);
      mine.push(t);
      added.push(id);
    }
    await c.query('insert into audit_log(user_id, action, entity, entity_id, details) values ($1,$2,$3,$4,$5)', [
      actor,
      'add_coverage',
      'user',
      userId,
      JSON.stringify({ added: added.length, conflicts }),
    ]);
    return { added, conflicts };
  });
}

export async function removeCoverage(actor: string, userId: string, slotId: string) {
  return tx(async (c) => {
    await c.query('select id from slots where id=$1 for update', [slotId]);
    const assigned = await c.query("select 1 from bookings where slot_id=$1 and assigned_user_id=$2 and status in ('paid','needs_review')", [slotId, userId]);
    if (assigned.rowCount) throw new AdminError('Tiene una visita asignada en ese turno: reasígnala antes');
    const u = await slotUsage(c, slotId);
    const s = (await c.query('select capacity from slots where id=$1', [slotId])).rows[0];
    if (u.staff - 1 < s.capacity) throw new AdminError(`Baja primero la capacidad del turno (hay ${s.capacity} y quedarían ${u.staff - 1} intérpretes)`);
    await c.query('delete from slot_coverage where slot_id=$1 and user_id=$2', [slotId, userId]);
    await c.query('insert into audit_log(user_id, action, entity, entity_id, details) values ($1,$2,$3,$4,$5)', [actor, 'remove_coverage', 'slot', slotId, JSON.stringify({ userId })]);
  });
}

/** Reasigna una visita (p. ej., intérprete no disponible). El nuevo intérprete debe cubrir el turno y estar libre en él. */
export async function reassignBooking(actor: string, bookingId: string, userId: string) {
  return tx(async (c) => {
    const b = (await c.query('select * from bookings where id=$1 for update', [bookingId])).rows[0];
    if (!b || !['paid', 'needs_review'].includes(b.status)) throw new AdminError('Solo se reasignan reservas pagadas');
    const cov = await c.query('select 1 from slot_coverage sc join users u on u.id=sc.user_id and u.active where sc.slot_id=$1 and sc.user_id=$2', [b.slot_id, userId]);
    if (!cov.rowCount) throw new AdminError('Ese intérprete no cubre el turno. Añádele el turno primero (se validan solapes).');
    const busy = await c.query("select 1 from bookings where slot_id=$1 and assigned_user_id=$2 and id<>$3 and status in ('paid','needs_review')", [b.slot_id, userId, bookingId]);
    if (busy.rowCount) throw new AdminError('Ese intérprete ya tiene otra visita en el mismo turno');
    await c.query('update bookings set assigned_user_id=$2, updated_at=now() where id=$1', [bookingId, userId]);
    await c.query('insert into audit_log(user_id, action, entity, entity_id, details) values ($1,$2,$3,$4,$5)', [actor, 'reassign', 'booking', bookingId, JSON.stringify({ from: b.assigned_user_id, to: userId })]);
  });
}

// ------------------------------------------------------------------ reservas: cancelación, reembolso, sesiones activas

/** Expira en la pasarela todas las sesiones activas de un turno (p. ej., tras cerrarlo). Si alguna ya estaba pagada, se conserva. */
export async function expireActiveSessions(actor: string, slotId: string) {
  const rows = await q<{ id: string }>("select id from bookings where slot_id=$1 and status='pending'", [slotId]);
  const out: Record<string, string> = {};
  for (const r of rows) out[r.id] = await reconcileBooking(r.id, config.now(), { force: true });
  await audit(actor, 'expire_sessions', 'slot', slotId, out);
  return out;
}

export async function cancelBooking(actor: string, bookingId: string, opts: { refund: boolean; reason: string; releaseCapacity?: boolean }) {
  const b = await q1('select * from bookings where id=$1', [bookingId]);
  if (!b) throw new AdminError('Reserva inexistente');
  if (b.status === 'requested' || (b.status === 'pending' && b.payment_method === 'manual')) {
    // Sin sesión de pago en la pasarela: se cancela directamente.
    await q("update bookings set status='cancelled', cancelled_at=now(), review_reason=$2, updated_at=now() where id=$1", [bookingId, opts.reason]);
    await q("update booking_private set purge_after = now() + interval '7 days' where booking_id = $1", [bookingId]);
    await audit(actor, 'cancel_request', 'booking', bookingId, { reason: opts.reason });
    return { status: 'cancelled' };
  }
  if (b.status === 'pending') {
    const r = await reconcileBooking(bookingId, config.now(), { force: true });
    const after = await q1('select status from bookings where id=$1', [bookingId]);
    if (after?.status === 'expired') {
      await q("update bookings set status='cancelled', cancelled_at=now(), review_reason=$2 where id=$1", [bookingId, opts.reason]);
      await audit(actor, 'cancel_pending', 'booking', bookingId, { reason: opts.reason });
      return { status: 'cancelled' };
    }
    if (after?.status !== 'paid') throw new AdminError(`No se pudo cancelar todavía (${r}). Reintenta en unos segundos.`);
    // El pago ganó la carrera: seguimos como pagada.
  }
  const cur = await q1('select * from bookings where id=$1', [bookingId]);
  if (!['paid', 'needs_review'].includes(cur.status)) throw new AdminError('Estado no cancelable: ' + cur.status);
  let refundId: string | null = null;
  // Pagos por Bizum o transferencia: la devolución la hace el titular por el mismo medio; aquí se registra y se factura.
  const manualPaid = cur.payment_method === 'bizum' || cur.payment_method === 'transfer';
  if (opts.refund && !manualPaid) {
    if (!cur.stripe_payment_intent) throw new AdminError('Sin identificador de pago para reembolsar');
    const r = await gateway().refund(cur.stripe_payment_intent, cur.price_cents, `refund_${bookingId}`);
    refundId = r.id;
  }
  await tx(async (c) => {
    await c.query(
      `update bookings set status=$2, cancelled_at=now(), review_reason=$3, assigned_user_id = null, updated_at=now() where id=$1`,
      [bookingId, opts.refund ? 'refunded' : 'cancelled', opts.reason],
    );
    if (opts.refund) await issueCorrectiveInvoice(c, bookingId, cur.price_cents, opts.reason);
    await c.query('insert into audit_log(user_id, action, entity, entity_id, details) values ($1,$2,$3,$4,$5)', [
      actor,
      opts.refund ? 'cancel_refund' : 'cancel_paid',
      'booking',
      bookingId,
      JSON.stringify({ reason: opts.reason, refundId }),
    ]);
  });
  await sendCancellationEmail(bookingId, opts.refund).catch((e) => raiseAlert('warning', 'email_failed', String(e), bookingId));
  return { status: opts.refund ? 'refunded' : 'cancelled', refundId };
}

export async function markReviewed(actor: string, bookingId: string) {
  // Una reserva en revisión que se acepta pasa a pagada (factura + email) si hay intérprete libre; si no, se cancela con reembolso.
  const b = await q1('select * from bookings where id=$1', [bookingId]);
  if (b?.status !== 'needs_review') throw new AdminError('No está en revisión');
  await tx(async (c) => {
    await c.query("update bookings set status='paid', review_reason = coalesce(review_reason,'') || ' · revisada', updated_at=now() where id=$1", [bookingId]);
    const { issueSimplifiedInvoice } = await import('./invoice');
    await issueSimplifiedInvoice(c, bookingId);
    await c.query('insert into audit_log(user_id, action, entity, entity_id) values ($1,$2,$3,$4)', [actor, 'mark_reviewed', 'booking', bookingId]);
  });
  const { sendBookingConfirmation } = await import('./email');
  await sendBookingConfirmation(bookingId);
}

export async function processFullInvoice(actor: string, bookingId: string) {
  const inv = await tx((c) => issueFullInvoice(c, bookingId));
  await audit(actor, 'issue_full_invoice', 'booking', bookingId, { code: inv.code });
  return inv;
}

export async function updateVisit(actorId: string, bookingId: string, v: { gifts_status?: string; visit_status?: string; staff_notes?: string }, onlyAssignedTo?: string) {
  const r = await q(
    `update bookings set gifts_status = coalesce($2, gifts_status), visit_status = coalesce($3, visit_status), staff_notes = coalesce($4, staff_notes), updated_at = now()
      where id = $1 and status in ('paid','needs_review') and ($5::uuid is null or assigned_user_id = $5) returning id`,
    [bookingId, v.gifts_status ?? null, v.visit_status ?? null, v.staff_notes ?? null, onlyAssignedTo ?? null],
  );
  if (!r.length) throw new BookingError('forbidden', 403);
  await audit(actorId, 'update_visit', 'booking', bookingId, v);
}

// ------------------------------------------------------------------ solicitudes (reserva en dos fases)

/**
 * Acepta una solicitud: pasa a «pendiente de pago» con el plazo de pago de la campaña y envía el email con el enlace.
 * El plazo nunca supera el corte de reserva online del turno.
 */
export async function acceptRequest(actor: string | null, bookingId: string, now = config.now()) {
  const r = await q1<{ id: string }>(
    `update bookings b set status = 'pending', accepted_at = $2::timestamptz, payment_method = c.payment_method,
            hold_expires_at = least($2::timestamptz + make_interval(hours => c.payment_window_hours), s.starts_at - make_interval(mins => c.online_cutoff_minutes)),
            updated_at = now()
       from slots s join service_days d on d.id = s.service_day_id join campaigns c on c.id = d.campaign_id
      where b.id = $1 and b.slot_id = s.id and b.status = 'requested'
        and s.starts_at - make_interval(mins => c.online_cutoff_minutes) > $2::timestamptz + interval '1 hour'
      returning b.id`,
    [bookingId, now],
  );
  if (!r) {
    const b = await q1<{ status: string }>('select status from bookings where id = $1', [bookingId]);
    if (!b) throw new AdminError('Reserva inexistente');
    if (b.status !== 'requested') throw new AdminError(`Esta reserva ya no está en solicitud (estado: ${b.status})`);
    throw new AdminError('Ya no queda tiempo para que pague antes del turno');
  }
  await audit(actor, 'accept_request', 'booking', bookingId);
  await sendRequestEmail(bookingId, 'request_accepted').catch((e) => raiseAlert('warning', 'email_failed', String(e?.message || e), bookingId));
  return bookingId;
}

export async function rejectRequest(actor: string | null, bookingId: string, reason: string) {
  const r = await q1<{ id: string }>(
    `update bookings set status = 'rejected', rejected_at = now(), review_reason = $2, updated_at = now()
      where id = $1 and status = 'requested' returning id`,
    [bookingId, reason || null],
  );
  if (!r) throw new AdminError('Esta reserva ya no está en solicitud');
  const days = Number(process.env.ABANDONED_RETENTION_DAYS || 7);
  await q('update booking_private set purge_after = now() + make_interval(days => $2) where booking_id = $1', [bookingId, days]);
  await audit(actor, 'reject_request', 'booking', bookingId, { reason });
  await sendRequestEmail(bookingId, 'request_rejected').catch((e) => raiseAlert('warning', 'email_failed', String(e?.message || e), bookingId));
}

/** Acepta todas las solicitudes (opcionalmente de una localidad). Devuelve cuántas se aceptaron y cuántas fallaron. */
export async function acceptAllRequests(actor: string | null, localityId?: string) {
  const rows = await q<{ id: string }>(
    `select b.id from bookings b join slots s on s.id=b.slot_id join service_days d on d.id=s.service_day_id
      where b.status = 'requested' and ($1::uuid is null or d.locality_id = $1) order by b.created_at`,
    [localityId || null],
  );
  let ok = 0;
  let failed = 0;
  for (const r of rows) {
    try {
      await acceptRequest(actor, r.id);
      ok++;
    } catch {
      failed++;
    }
  }
  return { ok, failed };
}

export async function markContacted(actor: string | null, bookingId: string) {
  const r = await q1("update bookings set contacted_at = coalesce(contacted_at, now()), updated_at = now() where id = $1 and status in ('requested','pending','paid') returning id", [bookingId]);
  if (!r) throw new AdminError('Reserva no encontrada o ya cerrada');
  await audit(actor, 'mark_contacted', 'booking', bookingId);
}

export async function updateBookingMode(
  actor: string,
  campaignId: string,
  v: { booking_mode: 'request' | 'direct'; decision_date: string; payment_window_hours: number; payment_method: 'manual' | 'stripe' },
) {
  if (!['request', 'direct'].includes(v.booking_mode)) throw new AdminError('Modo no válido');
  if (!['manual', 'stripe'].includes(v.payment_method)) throw new AdminError('Método de pago no válido');
  if (v.booking_mode === 'direct' && v.payment_method === 'manual') throw new AdminError('El pago al reservar solo es posible con Stripe');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v.decision_date)) throw new AdminError('Fecha de confirmación no válida');
  if (!(v.payment_window_hours >= 1 && v.payment_window_hours <= 240)) throw new AdminError('El plazo de pago debe estar entre 1 y 240 horas');
  await q('update campaigns set booking_mode=$2, decision_date=$3, payment_window_hours=$4, payment_method=$5 where id=$1', [
    campaignId, v.booking_mode, v.decision_date, v.payment_window_hours, v.payment_method,
  ]);
  await audit(actor, 'update_booking_mode', 'campaign', campaignId, v);
}
