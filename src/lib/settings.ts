import { q1, q } from './db';

/**
 * Datos del emisor. Los registrales proceden del issue #4 (BORME-A-2026-194-46, acto 447155).
 * NIF, domicilio fiscal completo, contacto y tratamiento fiscal quedan VACÍOS hasta que el titular los valide:
 * no se rellenan con valores ficticios. Mientras falten, la factura sale marcada como muestra y no se permiten cobros reales.
 */
export type Issuer = {
  legal_name: string;
  trade_name: string;
  nif: string;
  address_line: string; // domicilio tal como figura en BORME
  postal_code: string;
  city: string;
  province: string;
  registry: string;
  email: string;
  phone: string;
  vat_rate_bp: number;
  vat_note: string; // tratamiento fiscal / menciones obligatorias si procede
  invoice_series: string;
  validated: boolean; // el titular ha validado todos los datos anteriores
};

export const ISSUER_DEFAULTS: Issuer = {
  legal_name: 'Praetoria Tecnológica Sociedad Limitada',
  trade_name: 'Papá Noel en Casa',
  nif: '',
  address_line: 'C/ Pintor Francisco Ribalta, n.º 4 bis, NO A (Puig)',
  postal_code: '',
  city: '',
  province: 'Valencia',
  registry: 'Inscrita en el Registro Mercantil de Valencia, sección 8, hoja V-238112, inscripción 1',
  email: '',
  phone: '',
  vat_rate_bp: 2100,
  vat_note: '',
  invoice_series: 'PNC26',
  validated: false,
};

export async function getIssuer(): Promise<Issuer> {
  try {
    const row = await q1<{ value: Partial<Issuer> }>("select value from settings where key = 'issuer'");
    return { ...ISSUER_DEFAULTS, ...(row?.value || {}) };
  } catch (e) {
    console.error('[bd] emisor:', (e as { code?: string }).code || String(e).slice(0, 120));
    return { ...ISSUER_DEFAULTS };
  }
}

export async function saveIssuer(patch: Partial<Issuer>) {
  const cur = await getIssuer();
  const next = { ...cur, ...patch };
  await q(
    "insert into settings(key, value) values ('issuer', $1) on conflict (key) do update set value = excluded.value, updated_at = now()",
    [JSON.stringify(next)],
  );
  return next;
}

export function issuerMissing(i: Issuer): string[] {
  const m: string[] = [];
  if (!i.nif) m.push('NIF');
  if (!i.postal_code || !i.city) m.push('domicilio fiscal completo (CP y municipio)');
  if (!i.email) m.push('email de atención');
  if (!i.phone) m.push('teléfono de contacto');
  if (!i.validated) m.push('validación del titular');
  return m;
}

/** Datos para pagar por Bizum o transferencia. Los rellena el titular en el panel; vacíos no se muestran. */
export type ManualPayment = { bizum_phone: string; iban: string; holder: string; note: string };
export const MANUAL_PAYMENT_DEFAULTS: ManualPayment = { bizum_phone: '', iban: '', holder: '', note: '' };

export async function getManualPayment(): Promise<ManualPayment> {
  try {
    const row = await q1<{ value: Partial<ManualPayment> }>("select value from settings where key = 'manual_payment'");
    return { ...MANUAL_PAYMENT_DEFAULTS, ...(row?.value || {}) };
  } catch {
    return { ...MANUAL_PAYMENT_DEFAULTS };
  }
}

export async function saveManualPayment(v: ManualPayment) {
  await q(
    "insert into settings(key, value) values ('manual_payment', $1) on conflict (key) do update set value = excluded.value, updated_at = now()",
    [JSON.stringify(v)],
  );
}

/** Referencia corta para el concepto del Bizum o la transferencia. */
export function bookingRef(id: string) {
  return 'PN-' + id.replace(/-/g, '').slice(0, 6).toUpperCase();
}
