import { PDFDocument, StandardFonts, rgb, degrees, type PDFFont, type PDFPage } from 'pdf-lib';
import type { Tx } from './db';
import { q1 } from './db';
import { getIssuer, issuerMissing, type Issuer } from './settings';
import { localHHMM, localDateISO, DEFAULT_TZ } from './time';
import { splitVat } from './money';
import { config } from './config';

/**
 * Facturación propia (decisión documentada en docs/DECISIONES.md): Stripe solo cobra. Así hay una única factura
 * por venta, numeración correlativa propia y rectificativas enlazadas. Tipos:
 *  - simplified: factura simplificada (art. 4 y 7 RD 1619/2012, importe ≤ 400 €), emitida al confirmarse el cobro anticipado.
 *  - full: factura completa por canje de la simplificada cuando la familia aporta datos fiscales (art. 15).
 *  - corrective: rectificativa por cancelación con devolución.
 */
export type InvoiceKind = 'simplified' | 'full' | 'corrective';

export type InvoiceData = {
  title: string;
  sample: boolean;
  issuer: Pick<Issuer, 'legal_name' | 'trade_name' | 'nif' | 'address_line' | 'postal_code' | 'city' | 'province' | 'registry' | 'email' | 'phone' | 'vat_note'>;
  recipient: { name: string; email?: string; tax_id?: string; address?: string };
  operation_date: string; // fecha de prestación del servicio
  concept: string;
  base_cents: number;
  vat_rate_bp: number;
  vat_cents: number;
  total_cents: number;
  payment: string;
  notes: string[];
  rectifies?: { code: string; issued_at: string; reason: string };
};

const SERIES_SUFFIX: Record<InvoiceKind, string> = { simplified: '', full: 'F', corrective: 'R' };

async function nextNumber(c: Tx, series: string) {
  await c.query('insert into invoice_series(series) values ($1) on conflict do nothing', [series]);
  const r = await c.query<{ n: number }>(
    'update invoice_series set next_number = next_number + 1 where series = $1 returning next_number - 1 as n',
    [series],
  );
  return r.rows[0].n;
}

async function bookingContext(c: Tx, bookingId: string) {
  const r = await c.query(
    `select b.*, s.starts_at, l.name as locality_name, c.timezone, to_char(d.service_date,'YYYY-MM-DD') as service_date
       from bookings b join slots s on s.id=b.slot_id join service_days d on d.id=s.service_day_id
       join localities l on l.id=d.locality_id join campaigns c on c.id=d.campaign_id where b.id=$1`,
    [bookingId],
  );
  return r.rows[0];
}

function conceptFor(b: any) {
  const mode = b.modality === 'carta' ? 'La visita de la carta' : 'La visita secreta';
  const [y, m, d] = b.service_date.split('-');
  const tz = b.timezone || DEFAULT_TZ;
  const real = localDateISO(new Date(b.starts_at), tz);
  const night = real === b.service_date ? `Nochebuena ${d}/${m}/${y}` : `Nochebuena ${d}/${m}/${y} (madrugada del ${real.split('-').reverse().join('/')})`;
  return `Visita de Papá Noel a domicilio, ${mode}. ${b.locality_name}, ${night}, turno de las ${localHHMM(new Date(b.starts_at), tz)} (15 min). Incluye reparto de regalos aportados por la familia${b.candies ? ' y caramelos' : ''}.`;
}

function issuerSnapshot(i: Issuer): InvoiceData['issuer'] {
  const { legal_name, trade_name, nif, address_line, postal_code, city, province, registry, email, phone, vat_note } = i;
  return { legal_name, trade_name, nif, address_line, postal_code, city, province, registry, email, phone, vat_note };
}

async function insertInvoice(c: Tx, bookingId: string, kind: InvoiceKind, data: InvoiceData, rectifies?: string) {
  const issuer = await getIssuer();
  const series = issuer.invoice_series + SERIES_SUFFIX[kind];
  const n = await nextNumber(c, series);
  const code = `${series}-${String(n).padStart(5, '0')}`;
  const r = await c.query(
    `insert into invoices(booking_id, kind, series, number, code, data, rectifies_invoice_id, issued_at)
     values ($1,$2,$3,$4,$5,$6,$7,$8) returning *`,
    [bookingId, kind, series, n, code, JSON.stringify(data), rectifies ?? null, config.now()],
  );
  return r.rows[0];
}

/** Idempotente: si ya existe la simplificada de la reserva, la devuelve. */
export async function issueSimplifiedInvoice(c: Tx, bookingId: string) {
  const existing = await c.query("select * from invoices where booking_id = $1 and kind = 'simplified'", [bookingId]);
  if (existing.rows[0]) return existing.rows[0];
  const b = await bookingContext(c, bookingId);
  const issuer = await getIssuer();
  const data: InvoiceData = {
    title: 'Factura simplificada',
    // Con Bizum o transferencia la factura es real en cuanto los datos del emisor están completos y validados.
    // Con tarjeta, además, hace falta Stripe en real (LIVE_PAYMENTS_ENABLED): un pago de prueba nunca factura de verdad.
    sample: issuerMissing(issuer).length > 0 || (isCardPayment(b.payment_method) && !config.livePaymentsEnabled),
    issuer: issuerSnapshot(issuer),
    recipient: { name: b.adult_name, email: b.email },
    operation_date: localDateISO(new Date(b.starts_at), b.timezone || DEFAULT_TZ), // fecha real de prestación
    concept: conceptFor(b),
    base_cents: b.base_cents,
    vat_rate_bp: b.vat_rate_bp,
    vat_cents: b.vat_cents,
    total_cents: b.price_cents,
    payment: paymentLabel(b.payment_method),
    notes: ['IVA incluido.', 'Factura de cobro anticipado: el servicio se presta en la fecha de operación indicada.'],
  };
  if (issuer.vat_note) data.notes.push(issuer.vat_note);
  return insertInvoice(c, bookingId, 'simplified', data);
}

const isCardPayment = (pm: string | null) => !pm || pm === 'stripe' || pm === 'manual';

function paymentLabel(pm: string | null) {
  if (pm === 'bizum') return 'Pago anticipado por Bizum';
  if (pm === 'transfer') return 'Pago anticipado por transferencia bancaria';
  return 'Pago anticipado con tarjeta (Stripe)';
}

function refundLabel(originalPayment: string) {
  if (/Bizum/.test(originalPayment)) return 'Devolución por Bizum';
  if (/transferencia/.test(originalPayment)) return 'Devolución por transferencia bancaria';
  return 'Devolución a la tarjeta de pago (Stripe)';
}

/** Canje por factura completa con datos fiscales del destinatario. */
export async function issueFullInvoice(c: Tx, bookingId: string) {
  const prev = await c.query("select * from invoices where booking_id = $1 and kind = 'full'", [bookingId]);
  if (prev.rows[0]) return prev.rows[0];
  const simp = (await c.query("select * from invoices where booking_id = $1 and kind = 'simplified'", [bookingId])).rows[0];
  const fiscal = (await c.query('select * from booking_fiscal where booking_id = $1', [bookingId])).rows[0];
  if (!simp || !fiscal) throw new Error('Falta factura simplificada o datos fiscales');
  const base: InvoiceData = simp.data;
  const data: InvoiceData = {
    ...base,
    title: 'Factura',
    recipient: { name: fiscal.legal_name, tax_id: fiscal.tax_id, address: fiscal.address, email: base.recipient.email },
    notes: [...base.notes, `Sustituye a la factura simplificada ${simp.code} (canje, art. 15 RD 1619/2012).`],
  };
  const inv = await insertInvoice(c, bookingId, 'full', data);
  await c.query('update booking_fiscal set processed_at = now() where booking_id = $1', [bookingId]);
  return inv;
}

/** Rectificativa por devolución (total o parcial). */
export async function issueCorrectiveInvoice(c: Tx, bookingId: string, refundCents: number, reason: string) {
  const prev = await c.query("select * from invoices where booking_id = $1 and kind = 'corrective'", [bookingId]);
  if (prev.rows[0]) return prev.rows[0];
  const orig =
    (await c.query("select * from invoices where booking_id = $1 and kind = 'full'", [bookingId])).rows[0] ||
    (await c.query("select * from invoices where booking_id = $1 and kind = 'simplified'", [bookingId])).rows[0];
  if (!orig) return null;
  const base: InvoiceData = orig.data;
  const v = splitVat(refundCents, base.vat_rate_bp);
  const data: InvoiceData = {
    ...base,
    title: orig.kind === 'full' ? 'Factura rectificativa' : 'Factura simplificada rectificativa',
    base_cents: -v.baseCents,
    vat_cents: -v.vatCents,
    total_cents: -v.totalCents,
    payment: refundLabel(base.payment),
    notes: ['IVA incluido.', `Rectificación por diferencias (art. 15 RD 1619/2012): ${reason}.`],
    rectifies: { code: orig.code, issued_at: new Date(orig.issued_at).toISOString().slice(0, 10), reason },
  };
  return insertInvoice(c, bookingId, 'corrective', data, orig.id);
}

export async function latestInvoices(bookingId: string) {
  const { q } = await import('./db');
  return q<{ id: string; kind: InvoiceKind; code: string; issued_at: Date; data: InvoiceData }>(
    'select id, kind, code, issued_at, data from invoices where booking_id = $1 order by issued_at, number',
    [bookingId],
  );
}

export async function getInvoice(id: string) {
  return q1<{ id: string; booking_id: string; kind: InvoiceKind; code: string; issued_at: Date; data: InvoiceData }>(
    'select * from invoices where id = $1',
    [id],
  );
}

// ------------------------------------------------------------------ PDF

const eur = (c: number) => new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR' }).format(c / 100);
const dmy = (iso: string) => iso.slice(0, 10).split('-').reverse().join('/');

function wrap(text: string, font: PDFFont, size: number, max: number) {
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let cur = '';
  for (const w of words) {
    const t = cur ? cur + ' ' + w : w;
    if (font.widthOfTextAtSize(t, size) > max && cur) {
      lines.push(cur);
      cur = w;
    } else cur = t;
  }
  if (cur) lines.push(cur);
  return lines;
}

export async function renderInvoicePdf(inv: { code: string; issued_at: Date | string; data: InvoiceData }): Promise<Uint8Array> {
  const d = inv.data;
  const pdf = await PDFDocument.create();
  pdf.setTitle(`${d.title} ${inv.code}`);
  pdf.setAuthor(d.issuer.legal_name);
  pdf.setCreator('Papá Noel en Casa');
  const page = pdf.addPage([595.28, 841.89]);
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const red = rgb(0.55, 0.07, 0.09);
  const ink = rgb(0.13, 0.11, 0.1);
  const grey = rgb(0.4, 0.38, 0.36);
  const L = 50;
  const W = 495;
  let y = 790;

  const text = (p: PDFPage, s: string, x: number, yy: number, size = 10, f = font, color = ink) => p.drawText(s, { x, y: yy, size, font: f, color });
  const right = (s: string, xr: number, yy: number, size = 10, f = font, color = ink) =>
    page.drawText(s, { x: xr - f.widthOfTextAtSize(s, size), y: yy, size, font: f, color });

  if (d.sample) {
    page.drawText('MUESTRA · SIN VALIDEZ FISCAL', { x: 90, y: 230, size: 34, font: bold, color: rgb(0.85, 0.2, 0.2), opacity: 0.18, rotate: degrees(35) });
  }

  text(page, d.title.toUpperCase(), L, y, 18, bold, red);
  right(`N.º ${inv.code}`, L + W, y, 12, bold);
  y -= 18;
  right(`Fecha de expedición: ${dmy(new Date(inv.issued_at).toISOString())}`, L + W, y, 9, font, grey);
  y -= 12;
  right(`Fecha de operación: ${dmy(d.operation_date)}`, L + W, y, 9, font, grey);

  // Emisor
  y -= 30;
  text(page, 'EMISOR', L, y, 8, bold, grey);
  text(page, 'DESTINATARIO', L + 270, y, 8, bold, grey);
  y -= 14;
  const issuerLines = [
    d.issuer.legal_name,
    `NIF: ${d.issuer.nif || 'PENDIENTE DE VALIDACIÓN'}`,
    d.issuer.address_line,
    [d.issuer.postal_code, d.issuer.city, d.issuer.province].filter(Boolean).join(' ') || 'Domicilio fiscal completo pendiente de validación',
    ...(d.issuer.email ? [d.issuer.email] : []),
    ...(d.issuer.phone ? [d.issuer.phone] : []),
  ];
  const recLines = [d.recipient.name, ...(d.recipient.tax_id ? [`NIF: ${d.recipient.tax_id}`] : []), ...(d.recipient.address ? wrap(d.recipient.address, font, 9.5, 220) : []), ...(d.recipient.email ? [d.recipient.email] : [])];
  let yi = y;
  issuerLines.forEach((s, i) => {
    for (const ln of wrap(s, i === 0 ? bold : font, 9.5, 250)) {
      text(page, ln, L, yi, 9.5, i === 0 ? bold : font);
      yi -= 13;
    }
  });
  let yr = y;
  recLines.forEach((s, i) => {
    text(page, s, L + 270, yr, 9.5, i === 0 ? bold : font);
    yr -= 13;
  });
  y = Math.min(yi, yr) - 20;

  if (d.rectifies) {
    for (const ln of wrap(`Rectifica la factura ${d.rectifies.code} de ${dmy(d.rectifies.issued_at)}. Motivo: ${d.rectifies.reason}.`, font, 9.5, W)) {
      text(page, ln, L, y, 9.5);
      y -= 13;
    }
    y -= 8;
  }

  // Tabla
  page.drawRectangle({ x: L, y: y - 4, width: W, height: 20, color: rgb(0.96, 0.93, 0.89) });
  text(page, 'Concepto', L + 8, y + 2, 9, bold);
  right('Importe (IVA incl.)', L + W - 8, y + 2, 9, bold);
  y -= 22;
  const cl = wrap(d.concept, font, 9.5, 340);
  right(eur(d.total_cents), L + W - 8, y, 9.5);
  for (const ln of cl) {
    text(page, ln, L + 8, y, 9.5);
    y -= 13;
  }
  y -= 10;
  page.drawLine({ start: { x: L, y }, end: { x: L + W, y }, thickness: 0.6, color: rgb(0.8, 0.77, 0.73) });
  y -= 18;

  const rate = new Intl.NumberFormat('es-ES', { maximumFractionDigits: 2 }).format(d.vat_rate_bp / 100) + ' %';
  const rows: [string, string, boolean][] = [
    ['Base imponible', eur(d.base_cents), false],
    [`IVA (${rate})`, eur(d.vat_cents), false],
    ['TOTAL', eur(d.total_cents), true],
  ];
  for (const [k, v, strong] of rows) {
    right(k, L + W - 120, y, strong ? 11 : 10, strong ? bold : font);
    right(v, L + W - 8, y, strong ? 11 : 10, strong ? bold : font);
    y -= strong ? 20 : 15;
  }

  y -= 10;
  text(page, `Forma de pago: ${d.payment}`, L, y, 9.5);
  y -= 16;
  for (const n of d.notes) {
    for (const ln of wrap(n, font, 9, W)) {
      text(page, ln, L, y, 9, font, grey);
      y -= 12;
    }
  }

  // Pie registral
  const foot = [d.issuer.legal_name + (d.issuer.nif ? ` · NIF ${d.issuer.nif}` : ''), d.issuer.registry];
  let fy = 50;
  for (const s of foot.reverse()) {
    for (const ln of wrap(s, font, 7.5, W).reverse()) {
      text(page, ln, L, fy, 7.5, font, grey);
      fy += 10;
    }
  }
  return pdf.save();
}
