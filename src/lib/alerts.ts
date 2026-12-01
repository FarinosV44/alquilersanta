import { q } from './db';
import { config } from './config';

/** Alertas operativas verificables: quedan en BD (panel → Alertas) y, si hay ALERT_EMAIL, se avisa por email. */
export async function raiseAlert(level: 'info' | 'warning' | 'critical', code: string, message: string, bookingId?: string) {
  await q('insert into alerts(level, code, message, booking_id) values ($1,$2,$3,$4)', [level, code, message, bookingId ?? null]);
  // Sin datos personales en logs: solo código e identificador interno.
  console.warn(`[alerta:${level}] ${code} booking=${bookingId ?? '-'}`);
  if (level === 'critical' && config.alertEmail) {
    const { sendRaw } = await import('./email');
    await sendRaw(config.alertEmail, `[Papá Noel en Casa] Alerta ${code}`, `${message}\nReserva: ${bookingId ?? '-'}`).catch(() => {});
  }
}
