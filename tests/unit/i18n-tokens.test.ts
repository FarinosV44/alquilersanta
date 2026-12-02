import { describe, it, expect } from 'vitest';
import es from '@/lib/i18n/es';
import ca from '@/lib/i18n/ca';
import { bookingToken, verifyBookingToken } from '@/lib/tokens';
import { checkCoverage, normalize } from '@/lib/booking';
import { arrivalMessage, whatsappLink } from '@/lib/handover';

function shape(o: unknown, p = ''): string[] {
  if (Array.isArray(o)) return [`${p}[${o.length}]`, ...o.flatMap((x, i) => shape(x, `${p}[${i}]`))];
  if (o && typeof o === 'object') return Object.entries(o).flatMap(([k, v]) => shape(v, `${p}.${k}`));
  return [p];
}

describe('textos en castellano y valenciano', () => {
  it('tienen exactamente las mismas claves', () => {
    expect(shape(ca)).toEqual(shape(es));
  });
  it('usan los textos de portada del issue #1', () => {
    expect(es.hero.title).toBe('¿Y si esta Nochebuena Papá Noel llamara a vuestra puerta?');
    expect(ca.hero.title).toBe('I si esta Nit de Nadal el Pare Noel tocara a la vostra porta?');
    expect(es.hero.cta).toBe('Ver horarios');
    expect(ca.hero.cta).toBe('Vore els horaris');
    expect(ca.calendar.chooseLocality).toBe('Tria el teu poble');
    expect(Object.values(ca.calendar.status)).toEqual(['Disponible', 'Reservat', 'En procés de reserva', 'Tancat']);
  });
  it('conservan los marcadores {variables} en ambos idiomas', () => {
    const vars = (d: unknown) => shape(d).length && JSON.stringify(d).match(/\{\w+\}/g)?.sort();
    expect(vars(ca)).toEqual(vars(es));
  });
});

describe('token opaco de reserva', () => {
  it('verifica el propio y rechaza manipulados', () => {
    const id = '0b9c1a1e-1111-4222-8333-944445555666';
    const t = bookingToken(id);
    expect(verifyBookingToken(t)).toBe(id);
    expect(verifyBookingToken(t.slice(0, -1) + (t.endsWith('A') ? 'B' : 'A'))).toBeNull();
    expect(verifyBookingToken('0b9c1a1e-1111-4222-8333-944445555667.' + t.split('.')[1])).toBeNull();
  });
});

describe('cobertura', () => {
  const loc = { postal_codes: ['46530'], excluded_terms: ['Urbanización Montíboli'] };
  it('acepta CP de la localidad', () => expect(checkCoverage(loc, { postalCode: '46530', street: 'Calle Mayor' })).toBeNull());
  it('rechaza CP de otro municipio', () => expect(checkCoverage(loc, { postalCode: '46540', street: 'Calle Mayor' })).toBe('postal'));
  it('rechaza zonas excluidas aunque el CP coincida (sin depender solo del CP)', () =>
    expect(checkCoverage(loc, { postalCode: '46530', street: 'urbanizacion montiboli, 3' })).toBe('excluded'));
  it('normaliza acentos', () => expect(normalize('  Puçol  Àvila ')).toBe('pucol avila'));
});

describe('aviso de llegada para recoger los regalos en mano', () => {
  it('prepara el WhatsApp en el idioma de la reserva', () => {
    expect(arrivalMessage('es', 'Laura Martí', 'portal')).toBe('Hola, Laura. Papá Noel está llegando (unos 5 minutos). Os esperamos en el portal para recoger los regalos sin que los peques lo vean.');
    expect(arrivalMessage('ca', 'Laura Martí', 'puerta')).toContain('El Pare Noel està arribant');
  });
  it('normaliza el móvil español para wa.me', () => {
    expect(whatsappLink('611 222 333', 'hola')).toBe('https://wa.me/34611222333?text=hola');
    expect(whatsappLink('+34611222333', 'a b')).toBe('https://wa.me/34611222333?text=a%20b');
    expect(whatsappLink('0034611222333', 'x')).toBe('https://wa.me/34611222333?text=x');
  });
});
