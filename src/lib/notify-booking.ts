import { q1 } from './db';
import { notifyOwner } from './notify';
import { formatEur } from './money';
import { localHHMM, DEFAULT_TZ } from './time';
import { COMMITTED } from './booking';

/** Aviso de pre-reserva nueva con el pulso de la campaña (cuántos turnos van ocupados). */
export async function notifyNewRequest(bookingId: string) {
  const b = await q1(
    `select b.modality, b.price_cents, s.starts_at, l.name as locality, c.timezone, c.id as campaign_id
       from bookings b join slots s on s.id=b.slot_id join service_days d on d.id=s.service_day_id
       join localities l on l.id=d.locality_id join campaigns c on c.id=d.campaign_id where b.id=$1`,
    [bookingId],
  );
  if (!b) return;
  const tot = await q1<{ taken: number; capacity: number; amount: number }>(
    `select (select count(*) from bookings x join slots s2 on s2.id=x.slot_id join service_days d2 on d2.id=s2.service_day_id
              where d2.campaign_id=$1 and x.status in ${COMMITTED})::int as taken,
            (select coalesce(sum(s3.capacity),0) from slots s3 join service_days d3 on d3.id=s3.service_day_id
              where d3.campaign_id=$1 and s3.status='open')::int as capacity,
            (select coalesce(sum(x.price_cents),0) from bookings x join slots s2 on s2.id=x.slot_id join service_days d2 on d2.id=s2.service_day_id
              where d2.campaign_id=$1 and x.status in ${COMMITTED})::int as amount`,
    [b.campaign_id],
  );
  const time = localHHMM(new Date(b.starts_at), b.timezone || DEFAULT_TZ);
  await notifyOwner({
    title: `Nueva pre-reserva: ${b.locality} ${time}`,
    body:
      `${b.modality === 'carta' ? 'Visita de la carta' : 'Visita secreta'} · ${formatEur(b.price_cents)}\n` +
      `Ocupados: ${tot?.taken ?? '?'} de ${tot?.capacity ?? '?'} turnos · ${formatEur(tot?.amount ?? 0)} en juego\n` +
      'Confírmala en menos de 24 h.',
    path: `/admin/reservas/${bookingId}`,
    tags: ['santa', 'bell'],
  });
}
