'use server';

import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { login, logout, SESSION_COOKIE, hashPassword, revokeUser, audit, type User } from '@/lib/auth';
import { requireUser } from '@/lib/auth-next';
import { q } from '@/lib/db';
import * as A from '@/lib/admin';
import { saveIssuer, saveManualPayment, type Issuer } from '@/lib/settings';
import { markPaidManually } from '@/lib/booking';

function back(path: string, msg: { ok?: string; error?: string }): never {
  const p = new URLSearchParams();
  if (msg.ok) p.set('ok', msg.ok);
  if (msg.error) p.set('error', msg.error);
  revalidatePath(path.split('?')[0]);
  redirect(`${path}${path.includes('?') ? '&' : '?'}${p.toString()}`);
}

async function guard<T>(path: string, need: 'admin' | 'manage' | 'staff', fn: (u: User) => Promise<T>, ok: string | ((r: T) => string)) {
  const u = await requireUser(need, path);
  let r: T;
  try {
    r = await fn(u);
  } catch (e) {
    const m = e instanceof Error ? e.message : String(e);
    back(path, { error: m });
  }
  back(path, { ok: typeof ok === 'function' ? ok(r!) : ok });
}

const s = (fd: FormData, k: string) => String(fd.get(k) ?? '').trim();
const list = (v: string) => v.split(/[,\n]/).map((x) => x.trim()).filter(Boolean);
const eurToCents = (v: string) => Math.round(Number(v.replace(',', '.')) * 100);

// ---------------------------------------------------------------- sesión

export async function loginAction(fd: FormData) {
  const r = await login(s(fd, 'email'), s(fd, 'password'));
  const next = s(fd, 'next') || '/admin';
  if (!r) redirect(`/admin/login?error=1&next=${encodeURIComponent(next)}`);
  const c = await cookies();
  c.set(SESSION_COOKIE, r.token, { httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'lax', path: '/', maxAge: 12 * 3600 });
  redirect(r.user.role === 'interpreter' ? '/agenda' : next.startsWith('/') ? next : '/admin');
}

export async function logoutAction() {
  const c = await cookies();
  await logout(c.get(SESSION_COOKIE)?.value);
  c.delete(SESSION_COOKIE);
  redirect('/admin/login');
}

// ---------------------------------------------------------------- campañas, localidades, jornadas

export async function createCampaignAction(fd: FormData) {
  await guard('/admin', 'admin', (u) => A.createCampaign(u.id, { slug: s(fd, 'slug'), name: s(fd, 'name') }), 'Campaña creada (en borrador, venta cerrada).');
}

export async function updateCampaignAction(fd: FormData) {
  await guard(
    '/admin',
    'admin',
    (u) =>
      A.updateCampaign(u.id, s(fd, 'id'), {
        status: s(fd, 'status') || undefined,
        online_cutoff_minutes: fd.get('online_cutoff_minutes') ? Number(fd.get('online_cutoff_minutes')) : undefined,
        hold_minutes: fd.get('hold_minutes') ? Number(fd.get('hold_minutes')) : undefined,
        travel_buffer_minutes: fd.get('travel_buffer_minutes') ? Number(fd.get('travel_buffer_minutes')) : undefined,
        vat_rate_bp: fd.get('vat_rate') ? Math.round(Number(String(fd.get('vat_rate')).replace(',', '.')) * 100) : undefined,
      }),
    'Campaña actualizada.',
  );
}

export async function salesAction(fd: FormData) {
  const on = s(fd, 'enabled') === '1';
  await guard('/admin', 'admin', (u) => A.setSalesEnabled(u.id, s(fd, 'id'), on), on ? 'Venta online abierta.' : 'Venta online cerrada. Las reservas confirmadas se mantienen.');
}

export async function createLocalityAction(fd: FormData) {
  await guard(
    '/admin',
    'manage',
    (u) =>
      A.createLocality(u.id, {
        slug: s(fd, 'slug'),
        name: s(fd, 'name'),
        name_ca: s(fd, 'name_ca') || undefined,
        postal_codes: list(s(fd, 'postal_codes')),
        excluded_terms: list(s(fd, 'excluded_terms')),
      }),
    'Localidad creada. Añádele una jornada para generar su calendario.',
  );
}

export async function updateLocalityAction(fd: FormData) {
  const active = fd.get('active');
  await guard(
    '/admin',
    'manage',
    (u) =>
      A.updateLocality(u.id, s(fd, 'id'), {
        postal_codes: fd.has('postal_codes') ? list(s(fd, 'postal_codes')) : undefined,
        excluded_terms: fd.has('excluded_terms') ? list(s(fd, 'excluded_terms')) : undefined,
        active: active === null ? undefined : active === '1',
      }),
    active === '0' ? 'Localidad cerrada: no admite nuevas retenciones. Las reservas confirmadas se mantienen.' : 'Localidad actualizada.',
  );
}

export async function addDayAction(fd: FormData) {
  await guard(
    '/admin',
    'manage',
    (u) =>
      A.addServiceDay(u.id, {
        campaignId: s(fd, 'campaign_id'),
        localityId: s(fd, 'locality_id'),
        serviceDate: s(fd, 'service_date'),
        windowStart: s(fd, 'window_start') || '19:00',
        windowEnd: s(fd, 'window_end') || '00:00',
      }),
    (r) => `Jornada lista con ${r.slots} turnos (capacidad 0 hasta aprobarla).`,
  );
}

export async function dayOpenAction(fd: FormData) {
  const path = `/admin/jornada/${s(fd, 'id')}`;
  await guard(path, 'manage', (u) => A.setDayOpen(u.id, s(fd, 'id'), s(fd, 'open') === '1'), 'Jornada actualizada.');
}

// ---------------------------------------------------------------- turnos y personal

export async function slotsAction(fd: FormData) {
  const day = s(fd, 'day_id');
  const path = `/admin/jornada/${day}`;
  const ids = fd.getAll('slot').map(String);
  const op = s(fd, 'op');
  await guard(
    path,
    'manage',
    async (u) => {
      if (!ids.length) throw new Error('Selecciona al menos un turno');
      if (op === 'coverage') {
        const r = await A.addCoverage(u.id, s(fd, 'user_id'), ids);
        if (r.conflicts.length) throw new Error(`Añadidos ${r.added.length}. Solapes rechazados: ${r.conflicts.join(' | ')}`);
        return `Intérprete añadido a ${r.added.length} turnos.`;
      }
      if (op === 'uncoverage') {
        for (const id of ids) await A.removeCoverage(u.id, s(fd, 'user_id'), id);
        return 'Intérprete retirado de los turnos.';
      }
      const v: Parameters<typeof A.updateSlots>[2] = {};
      if (op === 'open') v.status = 'open';
      if (op === 'close') v.status = 'closed';
      if (op === 'block') {
        v.status = 'blocked';
        v.block_reason = s(fd, 'reason') || 'Desplazamiento';
      }
      if (op === 'price') v.price_cents = eurToCents(s(fd, 'price'));
      if (op === 'capacity') v.capacity = Number(s(fd, 'capacity'));
      if (op === 'expire') {
        for (const id of ids) await A.expireActiveSessions(u.id, id);
        return 'Sesiones activas expiradas en Stripe (las ya pagadas se conservan).';
      }
      const r = await A.updateSlots(u.id, ids, v);
      if (r.errors.length) throw new Error(`Algunos turnos no se cambiaron: ${r.errors.join(' | ')}`);
      return 'Turnos actualizados.';
    },
    (m) => m,
  );
}

export async function createUserAction(fd: FormData) {
  await guard(
    '/admin/personal',
    'admin',
    async (u) => {
      const pw = s(fd, 'password');
      if (pw.length < 10) throw new Error('La contraseña debe tener al menos 10 caracteres');
      const role = s(fd, 'role');
      if (!['admin', 'coordinator', 'interpreter'].includes(role)) throw new Error('Rol no válido');
      const r = await q('insert into users(email, name, phone, role, password_hash) values ($1,$2,$3,$4,$5) returning id', [
        s(fd, 'email').toLowerCase(),
        s(fd, 'name'),
        s(fd, 'phone') || null,
        role,
        hashPassword(pw),
      ]);
      await audit(u.id, 'create_user', 'user', r[0].id, { role });
    },
    'Persona dada de alta.',
  );
}

export async function userStatusAction(fd: FormData) {
  const id = s(fd, 'id');
  const on = s(fd, 'active') === '1';
  await guard(
    '/admin/personal',
    'admin',
    async (u) => {
      if (on) {
        await q('update users set active = true where id = $1', [id]);
        await audit(u.id, 'reactivate_user', 'user', id);
      } else await revokeUser(id, u.id);
    },
    on ? 'Acceso reactivado.' : 'Acceso revocado y sesiones cerradas.',
  );
}

// ---------------------------------------------------------------- reservas

export async function bookingAction(fd: FormData) {
  const id = s(fd, 'id');
  const op = s(fd, 'op');
  const path = s(fd, 'return') || `/admin/reservas/${id}`;
  await guard(
    path,
    'manage',
    async (u) => {
      if (op === 'reassign') await A.reassignBooking(u.id, id, s(fd, 'user_id'));
      else if (op === 'cancel_refund') await A.cancelBooking(u.id, id, { refund: true, reason: s(fd, 'reason') || 'Cancelación' });
      else if (op === 'cancel') await A.cancelBooking(u.id, id, { refund: false, reason: s(fd, 'reason') || 'Cancelación sin devolución' });
      else if (op === 'reviewed') await A.markReviewed(u.id, id);
      else if (op === 'full_invoice') await A.processFullInvoice(u.id, id);
      else if (op === 'accept') await A.acceptRequest(u.id, id);
      else if (op === 'reject') await A.rejectRequest(u.id, id, s(fd, 'reason'));
      else if (op === 'contacted') await A.markContacted(u.id, id);
      else if (op === 'paid_bizum' || op === 'paid_transfer') {
        try {
          await markPaidManually(u.id, id, op === 'paid_bizum' ? 'bizum' : 'transfer');
        } catch (e) {
          const code = (e as { code?: string }).code;
          if (code === 'stripe_session_open') throw new Error('Tiene una sesión de pago con tarjeta abierta: cancélala antes de registrar el pago a mano.');
          if (code === 'not_payable') throw new Error('Esta reserva no está pendiente de pago.');
          throw e;
        }
      }
      else throw new Error('Acción desconocida');
    },
    'Hecho.',
  );
}

export async function resolveAlertAction(fd: FormData) {
  await guard('/admin', 'manage', async () => q('update alerts set resolved_at = now() where id = $1', [Number(fd.get('id'))]), 'Alerta marcada como resuelta.');
}

// ---------------------------------------------------------------- agenda

export async function visitAction(fd: FormData) {
  const id = s(fd, 'id');
  await guard(
    '/agenda',
    'staff',
    (u) =>
      A.updateVisit(
        u.id,
        id,
        { gifts_status: s(fd, 'gifts_status') || undefined, visit_status: s(fd, 'visit_status') || undefined, staff_notes: fd.has('staff_notes') ? s(fd, 'staff_notes') : undefined },
        u.role === 'interpreter' ? u.id : undefined,
      ),
    'Visita actualizada.',
  );
}

// ---------------------------------------------------------------- ajustes del emisor

export async function issuerAction(fd: FormData) {
  await guard(
    '/admin/ajustes',
    'admin',
    async (u) => {
      const patch: Partial<Issuer> = {
        nif: s(fd, 'nif').toUpperCase(),
        address_line: s(fd, 'address_line'),
        postal_code: s(fd, 'postal_code'),
        city: s(fd, 'city'),
        province: s(fd, 'province'),
        email: s(fd, 'email'),
        phone: s(fd, 'phone'),
        vat_note: s(fd, 'vat_note'),
        validated: s(fd, 'validated') === '1',
      };
      await saveIssuer(patch);
      await audit(u.id, 'update_issuer', 'settings', 'issuer', { ...patch });
    },
    'Datos del emisor guardados.',
  );
}

// ---------------------------------------------------------------- pre-reservas y comercialización

export async function acceptAllAction(fd: FormData) {
  await guard('/admin/comercializacion', 'admin', (u) => A.acceptAllRequests(u.id, s(fd, 'locality_id') || undefined), (r) =>
    `Aceptadas ${r.ok} pre-reservas${r.failed ? ` (${r.failed} no se pudieron aceptar: revisa su estado)` : ''}. Se ha enviado a cada familia cómo pagar.`,
  );
}

export async function bookingModeAction(fd: FormData) {
  await guard(
    '/admin/comercializacion',
    'admin',
    (u) =>
      A.updateBookingMode(u.id, s(fd, 'id'), {
        booking_mode: s(fd, 'booking_mode') as 'request' | 'direct',
        decision_date: s(fd, 'decision_date'),
        payment_window_hours: Number(s(fd, 'payment_window_hours')),
        payment_method: s(fd, 'payment_method') as 'manual' | 'stripe',
      }),
    'Modo de reserva actualizado.',
  );
}

export async function manualPaymentAction(fd: FormData) {
  await guard(
    '/admin/comercializacion',
    'admin',
    async (u) => {
      const iban = s(fd, 'iban').replace(/\s+/g, '').toUpperCase();
      if (iban && !/^[A-Z]{2}\d{2}[A-Z0-9]{10,30}$/.test(iban)) throw new Error('IBAN no válido');
      const pretty = iban.replace(/(.{4})/g, '$1 ').trim();
      await saveManualPayment({ bizum_phone: s(fd, 'bizum_phone'), iban: pretty, holder: s(fd, 'holder'), note: s(fd, 'note') });
      await audit(u.id, 'update_manual_payment', 'settings', 'manual_payment');
    },
    'Datos de pago guardados.',
  );
}
