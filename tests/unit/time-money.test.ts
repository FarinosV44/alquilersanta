import { describe, it, expect } from 'vitest';
import { generateSlots, localHHMM, localDateISO, zonedToUtc } from '@/lib/time';
import { splitVat } from '@/lib/money';
import { DEFAULT_TIERS } from '@/lib/admin';

describe('turnos de Nochebuena', () => {
  const slots = generateSlots({ serviceDate: '2026-12-24', windowStart: '20:00', windowEnd: '01:30', slotMinutes: 15, tiers: DEFAULT_TIERS });

  it('genera 22 turnos de 15 minutos de 20:00 a 01:15', () => {
    expect(slots).toHaveLength(22);
    expect(slots[0].localStart).toBe('20:00');
    expect(slots.at(-1)!.localStart).toBe('01:15');
    expect(localHHMM(slots.at(-1)!.endsAt)).toBe('01:30');
  });

  it('guarda instantes UTC correctos (CET = UTC+1)', () => {
    expect(slots[0].startsAt.toISOString()).toBe('2026-12-24T19:00:00.000Z');
    expect(slots.at(-1)!.startsAt.toISOString()).toBe('2026-12-25T00:15:00.000Z');
  });

  it('los turnos desde medianoche son del 25 pero siguen en la jornada comercial del 24', () => {
    const after = slots.filter((s) => s.afterMidnight);
    expect(after.map((s) => s.localStart)).toEqual(['00:00', '00:15', '00:30', '00:45', '01:00', '01:15']);
    expect(localDateISO(after[0].startsAt)).toBe('2026-12-25');
  });

  it('aplica las tres tarifas finales y la media es 69,95 €', () => {
    const by = (p: number) => slots.filter((s) => s.priceCents === p).length;
    expect(by(6495)).toBe(8);
    expect(by(8245)).toBe(8);
    expect(by(5995)).toBe(6);
    expect(slots.find((s) => s.localStart === '21:45')!.priceCents).toBe(6495);
    expect(slots.find((s) => s.localStart === '22:00')!.priceCents).toBe(8245);
    expect(slots.find((s) => s.localStart === '23:45')!.priceCents).toBe(8245);
    expect(slots.find((s) => s.localStart === '00:00')!.priceCents).toBe(5995);
    const avg = slots.reduce((a, s) => a + s.priceCents, 0) / slots.length;
    expect(avg).toBe(6995);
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
  ])('total %i → base %i + cuota %i sin alterar el total', (total, base, vat) => {
    const r = splitVat(total, 2100);
    expect(r).toMatchObject({ baseCents: base, vatCents: vat, totalCents: total });
    expect(r.baseCents + r.vatCents).toBe(total);
  });
});
