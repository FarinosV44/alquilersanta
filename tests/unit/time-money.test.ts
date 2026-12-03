import { describe, it, expect } from 'vitest';
import { generateSlots, localHHMM, localDateISO, zonedToUtc } from '@/lib/time';
import { splitVat } from '@/lib/money';
import { DEFAULT_TIERS } from '@/lib/admin';

describe('turnos de Nochebuena', () => {
  const slots = generateSlots({ serviceDate: '2026-12-24', windowStart: '19:00', windowEnd: '00:00', slotMinutes: 15, tiers: DEFAULT_TIERS });

  it('genera 20 turnos de 15 minutos de 19:00 a 23:45 y termina a medianoche', () => {
    expect(slots).toHaveLength(20);
    expect(slots[0].localStart).toBe('19:00');
    expect(slots.at(-1)!.localStart).toBe('23:45');
    expect(localHHMM(slots.at(-1)!.endsAt)).toBe('00:00');
    expect(slots.some((s) => s.afterMidnight)).toBe(false);
  });

  it('guarda instantes UTC correctos (CET = UTC+1)', () => {
    expect(slots[0].startsAt.toISOString()).toBe('2026-12-24T18:00:00.000Z');
    expect(slots.at(-1)!.startsAt.toISOString()).toBe('2026-12-24T22:45:00.000Z');
  });

  it('una ventana que cruza la medianoche sigue en la jornada comercial del día anterior', () => {
    const late = generateSlots({ serviceDate: '2026-12-24', windowStart: '23:30', windowEnd: '00:30', slotMinutes: 15, tiers: [{ from: '23:30', to: '00:15', price_cents: 5000 }] });
    expect(late.map((s) => s.localStart)).toEqual(['23:30', '23:45', '00:00', '00:15']);
    expect(late.filter((s) => s.afterMidnight)).toHaveLength(2);
    expect(localDateISO(late[2].startsAt)).toBe('2026-12-25');
  });

  it('aplica las tres tarifas finales con IVA (19:00 72,54 €, 20:00 78,59 €, 22:00 99,76 €)', () => {
    const by = (p: number) => slots.filter((s) => s.priceCents === p).length;
    expect(by(7254)).toBe(4);
    expect(by(7859)).toBe(8);
    expect(by(9976)).toBe(8);
    expect(slots.find((s) => s.localStart === '19:45')!.priceCents).toBe(7254);
    expect(slots.find((s) => s.localStart === '20:00')!.priceCents).toBe(7859);
    expect(slots.find((s) => s.localStart === '21:45')!.priceCents).toBe(7859);
    expect(slots.find((s) => s.localStart === '22:00')!.priceCents).toBe(9976);
    expect(slots.find((s) => s.localStart === '23:45')!.priceCents).toBe(9976);
    const avg = slots.reduce((a, s) => a + s.priceCents, 0) / slots.length;
    expect(avg).toBe(8584.8);
  });

  it('respeta el cambio de horario (verano)', () => {
    expect(zonedToUtc('2026-07-01', '20:00').toISOString()).toBe('2026-07-01T18:00:00.000Z');
  });
});

describe('IVA incluido', () => {
  it.each([
    [6495, 5368, 1127],
    [8245, 6814, 1431],
    [5995, 4955, 1040],
    // Tarifas vigentes: la base imponible es la tarifa anterior y el IVA del 21 % va encima.
    [7254, 5995, 1259],
    [7859, 6495, 1364],
    [9976, 8245, 1731],
  ])('total %i → base %i + cuota %i sin alterar el total', (total, base, vat) => {
    const r = splitVat(total, 2100);
    expect(r).toMatchObject({ baseCents: base, vatCents: vat, totalCents: total });
    expect(r.baseCents + r.vatCents).toBe(total);
  });
});
