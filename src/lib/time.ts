/** Utilidades de zona horaria sin dependencias. Persistimos UTC y presentamos en la zona de la campaña. */

export const DEFAULT_TZ = 'Europe/Madrid';

function partsInZone(date: Date, timeZone: string) {
  const f = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
  const o: Record<string, number> = {};
  for (const p of f.formatToParts(date)) if (p.type !== 'literal') o[p.type] = Number(p.value);
  return { y: o.year, m: o.month, d: o.day, h: o.hour, mi: o.minute, s: o.second };
}

/** Desfase (ms) de la zona respecto a UTC en un instante dado. */
function offsetMs(date: Date, timeZone: string) {
  const p = partsInZone(date, timeZone);
  const asUtc = Date.UTC(p.y, p.m - 1, p.d, p.h, p.mi, p.s);
  return asUtc - Math.floor(date.getTime() / 1000) * 1000;
}

/** Convierte una fecha/hora local de pared (YYYY-MM-DD, HH:MM) en un instante UTC. */
export function zonedToUtc(dateISO: string, hhmm: string, timeZone = DEFAULT_TZ): Date {
  const [y, m, d] = dateISO.split('-').map(Number);
  const [h, mi] = hhmm.split(':').map(Number);
  const guess = Date.UTC(y, m - 1, d, h, mi);
  let t = guess - offsetMs(new Date(guess), timeZone);
  t = guess - offsetMs(new Date(t), timeZone);
  return new Date(t);
}

export function localHHMM(date: Date, timeZone = DEFAULT_TZ) {
  const p = partsInZone(date, timeZone);
  return `${String(p.h).padStart(2, '0')}:${String(p.mi).padStart(2, '0')}`;
}

export function localDateISO(date: Date, timeZone = DEFAULT_TZ) {
  const p = partsInZone(date, timeZone);
  return `${p.y}-${String(p.m).padStart(2, '0')}-${String(p.d).padStart(2, '0')}`;
}

export function addDaysISO(dateISO: string, n: number) {
  const [y, m, d] = dateISO.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + n));
  return t.toISOString().slice(0, 10);
}

export function minutesOf(hhmm: string) {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}

export type PriceTier = { from: string; to: string; price_cents: number };

export type GeneratedSlot = { startsAt: Date; endsAt: Date; localStart: string; priceCents: number; afterMidnight: boolean };

/**
 * Genera los turnos de una jornada comercial. `windowStart`/`windowEnd` en hora local; si el fin es
 * anterior o igual al inicio, cruza la medianoche (los turnos de madrugada pertenecen a la fecha comercial).
 * Turno válido si empieza dentro de la ventana y termina como muy tarde en `windowEnd`.
 */
export function generateSlots(opts: {
  serviceDate: string;
  windowStart: string;
  windowEnd: string;
  slotMinutes: number;
  tiers: PriceTier[];
  timeZone?: string;
}): GeneratedSlot[] {
  const tz = opts.timeZone || DEFAULT_TZ;
  const start = minutesOf(opts.windowStart);
  let end = minutesOf(opts.windowEnd);
  if (end <= start) end += 24 * 60;
  const out: GeneratedSlot[] = [];
  for (let t = start; t + opts.slotMinutes <= end; t += opts.slotMinutes) {
    const afterMidnight = t >= 24 * 60;
    const mm = t % (24 * 60);
    const hhmm = `${String(Math.floor(mm / 60)).padStart(2, '0')}:${String(mm % 60).padStart(2, '0')}`;
    const dateISO = afterMidnight ? addDaysISO(opts.serviceDate, 1) : opts.serviceDate;
    const startsAt = zonedToUtc(dateISO, hhmm, tz);
    const endsAt = new Date(startsAt.getTime() + opts.slotMinutes * 60_000);
    out.push({ startsAt, endsAt, localStart: hhmm, priceCents: priceForStart(t, start, opts.tiers), afterMidnight });
  }
  return out;
}

/** Busca el tramo cuyo [from, to] (hora local de inicio, inclusive) contiene el minuto dado de la jornada. */
export function priceForStart(minuteOfService: number, windowStartMinute: number, tiers: PriceTier[]): number {
  const norm = (hhmm: string) => {
    let m = minutesOf(hhmm);
    if (m < windowStartMinute) m += 24 * 60; // tramo de madrugada
    return m;
  };
  for (const tier of tiers) {
    if (minuteOfService >= norm(tier.from) && minuteOfService <= norm(tier.to)) return tier.price_cents;
  }
  throw new Error(`Sin tarifa para el minuto ${minuteOfService}`);
}
