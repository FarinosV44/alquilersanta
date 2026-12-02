import { NextResponse } from 'next/server';
import { currentUser } from '@/lib/auth-next';
import { can, audit } from '@/lib/auth';
import { q } from '@/lib/db';
import { localHHMM } from '@/lib/time';
import { bookingRef } from '@/lib/settings';

export const dynamic = 'force-dynamic';

const STATUS: Record<string, string> = {
  requested: 'pre-reserva', pending: 'aceptada, pendiente de pago', paid: 'pagada', needs_review: 'en revisión',
  expired: 'caducada', cancelled: 'cancelada', refunded: 'reembolsada', rejected: 'rechazada',
};

/** Todas las reservas de la campaña en CSV (Excel en español: separador «;» y BOM). Solo administración. */
export async function GET() {
  const u = await currentUser();
  if (!u || !can(u, 'admin')) return NextResponse.json({ error: 'forbidden' }, { status: 403 });
  const rows = await q(
    `select b.id, b.status, b.lang, b.modality, b.adult_name, b.email, b.phone, b.price_cents, b.created_at, b.contacted_at, b.accepted_at, b.paid_at, b.payment_method,
            s.starts_at, l.name as locality, p.street, p.street_number, p.floor_door, p.postal_code
       from bookings b join slots s on s.id=b.slot_id join service_days d on d.id=s.service_day_id join localities l on l.id=d.locality_id
       left join booking_private p on p.booking_id=b.id
      order by b.created_at`,
  );
  const f = (d: unknown) => (d ? new Date(d as string).toLocaleString('es-ES', { timeZone: 'Europe/Madrid' }) : '');
  const head = ['Referencia', 'Estado', 'Recibida', 'Confirmada a la familia', 'Aceptada', 'Pagada', 'Forma de pago', 'Localidad', 'Hora', 'Visita', 'Importe', 'Nombre', 'Teléfono', 'Email', 'Dirección', 'CP', 'Idioma'];
  const lines = rows.map((r) => [
    bookingRef(r.id), STATUS[r.status] || r.status, f(r.created_at), f(r.contacted_at), f(r.accepted_at), f(r.paid_at), r.payment_method || '',
    r.locality, localHHMM(new Date(r.starts_at)), r.modality, (r.price_cents / 100).toFixed(2).replace('.', ','),
    r.adult_name, r.phone, r.email, [r.street, r.street_number, r.floor_door].filter(Boolean).join(' '), r.postal_code || '', r.lang,
  ]);
  const esc = (v: unknown) => {
    let s = String(v ?? '');
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; // evita fórmulas al abrir en Excel
    return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const csv = '﻿' + [head, ...lines].map((l) => l.map(esc).join(';')).join('\r\n');
  await audit(u.id, 'export_csv', 'bookings', null, { rows: rows.length });
  const day = new Date().toISOString().slice(0, 10);
  return new NextResponse(csv, {
    headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="papanoel-reservas-${day}.csv"`, 'Cache-Control': 'no-store' },
  });
}
