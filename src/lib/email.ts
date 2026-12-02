import { q, q1 } from './db';
import { config } from './config';
import { getDict, fmt, type Lang } from './i18n';
import { bookingToken } from './tokens';
import { formatEur } from './money';
import { localHHMM, DEFAULT_TZ } from './time';
import { getIssuer, getManualPayment, bookingRef } from './settings';

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

async function transportSend(to: string, subject: string, html: string, text: string) {
  if (config.emailTransport === 'smtp') {
    const nodemailer = await import('nodemailer');
    const t = nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port: Number(process.env.SMTP_PORT || 587),
      secure: process.env.SMTP_SECURE === 'true',
      auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } : undefined,
      // Un servidor de correo caído no debe dejar colgada ninguna petición.
      connectionTimeout: 8000,
      greetingTimeout: 8000,
      socketTimeout: 15000,
    });
    await t.sendMail({ from: config.emailFrom, to, subject, html, text });
    return;
  }
  // Transporte 'log': el email queda en la bandeja de salida (panel → Emails) sin enviarse fuera.
}

export async function sendRaw(to: string, subject: string, text: string) {
  await q("insert into email_outbox(kind, to_email, subject, html, text_body) values ('alert', $1, $2, $3, $4)", [to, subject, `<pre>${esc(text)}</pre>`, text]);
  await transportSend(to, subject, `<pre>${esc(text)}</pre>`, text);
}

export async function buildConfirmationEmail(bookingId: string) {
  const b = await q1(
    `select b.*, s.starts_at, l.name as locality_name, l.name_ca, c.timezone, p.street, p.street_number, p.floor_door, p.postal_code, p.municipality, p.handover_point, p.gift_count
       from bookings b join slots s on s.id=b.slot_id join service_days d on d.id=s.service_day_id
       join localities l on l.id=d.locality_id join campaigns c on c.id=d.campaign_id
       left join booking_private p on p.booking_id=b.id where b.id=$1`,
    [bookingId],
  );
  if (!b) throw new Error('reserva inexistente');
  const lang = b.lang as Lang;
  const t = getDict(lang);
  const issuer = await getIssuer();
  const time = localHHMM(new Date(b.starts_at), b.timezone || DEFAULT_TZ);
  const link = `${config.appUrl}/${lang}/reserva/${bookingToken(b.id)}`;
  const modeName = b.modality === 'carta' ? t.modes.carta.name : t.modes.secreta.name;
  const locality = lang === 'ca' && b.name_ca ? b.name_ca : b.locality_name;
  const address = `${b.street} ${b.street_number}${b.floor_door ? ', ' + b.floor_door : ''}, ${b.postal_code} ${b.municipality}`;
  const dateLabel = lang === 'ca' ? '24 de desembre' : '24 de diciembre';
  const subject = fmt(t.email.subject, { date: dateLabel, time });
  const rows: [string, string][] = [
    [t.form.reviewSlot, `${locality} · ${dateLabel} · ${time}${b.starts_at && localHHMM(new Date(b.starts_at)) < '12:00' ? (lang === 'ca' ? ' (ja del 25)' : ' (ya del 25)') : ''}`],
    [t.form.reviewMode, modeName],
    [t.form.reviewAddress, address],
    [t.form.reviewHandover, t.form.handoverPoint[(b.handover_point || 'puerta') as 'puerta' | 'portal' | 'calle' | 'otro']],
    [t.form.reviewTotal, `${formatEur(b.price_cents, lang)} (${t.calendar.vatIncluded})`],
  ];
  const steps = t.booking.nextSteps;
  const text = [
    fmt(t.email.hello, { name: b.adult_name }),
    '',
    t.email.intro,
    ...rows.map(([k, v]) => `${k}: ${v}`),
    '',
    t.booking.nextStepsTitle + ':',
    ...steps.map((s, i) => `${i + 1}. ${s}`),
    '',
    `${t.email.linkText}: ${link}`,
    t.email.privateNote,
    '',
    t.email.bye,
    `${issuer.trade_name} · ${issuer.legal_name}`,
  ].join('\n');
  const html = `<!doctype html><html lang="${lang}"><body style="margin:0;background:#f7f1e8;font-family:Georgia,serif;color:#231c19">
  <div style="max-width:560px;margin:0 auto;padding:28px 20px">
    <p style="font-size:13px;letter-spacing:.08em;text-transform:uppercase;color:#8c1218;margin:0 0 6px">${esc(issuer.trade_name)}</p>
    <h1 style="font-size:24px;line-height:1.25;margin:0 0 16px">${esc(t.booking.paidTitle)}</h1>
    <p style="font-family:Arial,sans-serif;font-size:15px">${esc(fmt(t.email.hello, { name: b.adult_name }))}</p>
    <p style="font-family:Arial,sans-serif;font-size:15px">${esc(t.email.intro)}</p>
    <table style="width:100%;border-collapse:collapse;font-family:Arial,sans-serif;font-size:15px;background:#fff;border-radius:10px">
      ${rows.map(([k, v]) => `<tr><td style="padding:10px 14px;color:#6b605a;border-bottom:1px solid #eee">${esc(k)}</td><td style="padding:10px 14px;border-bottom:1px solid #eee"><strong>${esc(v)}</strong></td></tr>`).join('')}
    </table>
    <h2 style="font-size:18px;margin:24px 0 8px">${esc(t.booking.nextStepsTitle)}</h2>
    <ol style="font-family:Arial,sans-serif;font-size:15px;padding-left:20px">${steps.map((s) => `<li style="margin-bottom:6px">${esc(s)}</li>`).join('')}</ol>
    <p style="margin:26px 0"><a href="${link}" style="background:#8c1218;color:#fff;text-decoration:none;padding:14px 22px;border-radius:999px;font-family:Arial,sans-serif;font-weight:bold;display:inline-block">${esc(t.email.linkText)}</a></p>
    <p style="font-family:Arial,sans-serif;font-size:13px;color:#6b605a">${esc(t.email.privateNote)}</p>
    <p style="font-family:Arial,sans-serif;font-size:15px">${esc(t.email.bye)}<br>${esc(issuer.trade_name)}</p>
    <p style="font-family:Arial,sans-serif;font-size:11px;color:#8a7f78;margin-top:30px">${esc(issuer.legal_name)}${issuer.nif ? ' · NIF ' + esc(issuer.nif) : ''} · ${esc(issuer.registry)}</p>
  </div></body></html>`;
  return { to: b.email as string, subject, html, text };
}

/** Idempotente: una única confirmación por reserva (única por booking_id+kind). Reintenta si el envío anterior falló. */
export async function sendBookingConfirmation(bookingId: string) {
  const m = await buildConfirmationEmail(bookingId);
  await q(
    `insert into email_outbox(booking_id, kind, to_email, subject, html, text_body) values ($1,'confirmation',$2,$3,$4,$5)
     on conflict (booking_id, kind) do nothing`,
    [bookingId, m.to, m.subject, m.html, m.text],
  );
  const row = await q1<{ id: string; status: string }>("select id, status from email_outbox where booking_id=$1 and kind='confirmation'", [bookingId]);
  if (!row || row.status === 'sent') return row;
  try {
    await transportSend(m.to, m.subject, m.html, m.text);
    await q("update email_outbox set status='sent', sent_at=now(), error=null where id=$1", [row.id]);
  } catch (e) {
    await q("update email_outbox set status='failed', error=$2 where id=$1", [row.id, String((e as Error).message).slice(0, 500)]);
    throw e;
  }
  return row;
}

export async function sendCancellationEmail(bookingId: string, refunded: boolean) {
  const b = await q1('select * from bookings where id=$1', [bookingId]);
  if (!b) return;
  const t = getDict(b.lang as Lang);
  const subject = t.booking.refundedTitle;
  const text = `${fmt(t.email.hello, { name: b.adult_name })}\n\n${t.booking.refundedText}${refunded ? '' : ''}\n\n${config.appUrl}/${b.lang}/reserva/${bookingToken(b.id)}\n\n${t.email.bye}`;
  await q(
    `insert into email_outbox(booking_id, kind, to_email, subject, html, text_body) values ($1,'cancellation',$2,$3,$4,$5) on conflict (booking_id, kind) do nothing`,
    [bookingId, b.email, subject, `<pre style="font-family:Arial">${esc(text)}</pre>`, text],
  );
  try {
    await transportSend(b.email, subject, `<pre style="font-family:Arial">${esc(text)}</pre>`, text);
    await q("update email_outbox set status='sent', sent_at=now() where booking_id=$1 and kind='cancellation'", [bookingId]);
  } catch {
    await q("update email_outbox set status='failed' where booking_id=$1 and kind='cancellation'", [bookingId]);
  }
}

// ------------------------------------------------------------------ solicitudes (reserva en dos fases)

type RequestMailKind = 'request_received' | 'request_accepted' | 'request_rejected';

async function requestContext(bookingId: string) {
  const b = await q1(
    `select b.*, s.starts_at, l.name as locality_name, l.name_ca, c.timezone, to_char(c.decision_date,'YYYY-MM-DD') as decision_date
       from bookings b join slots s on s.id=b.slot_id join service_days d on d.id=s.service_day_id
       join localities l on l.id=d.locality_id join campaigns c on c.id=d.campaign_id where b.id=$1`,
    [bookingId],
  );
  if (!b) throw new Error('reserva inexistente');
  const lang = b.lang as Lang;
  const t = getDict(lang);
  const time = localHHMM(new Date(b.starts_at), b.timezone || DEFAULT_TZ);
  const locality = lang === 'ca' && b.name_ca ? b.name_ca : b.locality_name;
  const dateLabel = lang === 'ca' ? '24 de desembre' : '24 de diciembre';
  return { b, lang, t, time, locality, dateLabel, link: `${config.appUrl}/${lang}/reserva/${bookingToken(b.id)}` };
}

export function decisionLabel(iso: string, lang: Lang) {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d, 12)).toLocaleDateString(lang === 'ca' ? 'ca-ES' : 'es-ES', { day: 'numeric', month: 'long', timeZone: 'UTC' });
}

export async function buildRequestEmail(bookingId: string, kind: RequestMailKind) {
  const { b, lang, t, time, locality, dateLabel, link } = await requestContext(bookingId);
  const issuer = await getIssuer();
  const m = t.requestEmail[kind];
  const vars = {
    name: b.adult_name,
    date: dateLabel,
    time,
    locality,
    decision: decisionLabel(b.decision_date, lang),
    price: formatEur(b.price_cents, lang),
    deadline: new Date(b.hold_expires_at).toLocaleString(lang === 'ca' ? 'ca-ES' : 'es-ES', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Madrid' }),
  };
  const subject = fmt(m.subject, vars);
  let paras = m.body.map((p) => fmt(p, vars));
  let button = kind === 'request_rejected' ? null : fmt(m.button, vars);
  if (kind === 'request_accepted' && b.payment_method === 'manual') {
    // Bizum o transferencia: instrucciones en lugar del enlace de pago con tarjeta.
    paras = [paras[0], ...manualPaymentLines(lang, await getManualPayment(), { ...vars, ref: bookingRef(b.id) })];
    button = t.requestEmail.manual.button;
  }
  const text = [fmt(t.email.hello, vars), '', ...paras.flatMap((p) => [p, '']), button ? `${button}: ${link}` : '', t.email.privateNote, '', t.email.bye, `${issuer.trade_name} · ${issuer.legal_name}`]
    .filter((x, i, a) => !(x === '' && a[i - 1] === ''))
    .join('\n');
  const html = `<!doctype html><html lang="${lang}"><body style="margin:0;background:#f7f1e8;font-family:Georgia,serif;color:#231c19">
  <div style="max-width:560px;margin:0 auto;padding:28px 20px">
    <p style="font-size:13px;letter-spacing:.08em;text-transform:uppercase;color:#8c1218;margin:0 0 6px">${esc(issuer.trade_name)}</p>
    <h1 style="font-size:24px;line-height:1.25;margin:0 0 16px">${esc(subject)}</h1>
    <p style="font-family:Arial,sans-serif;font-size:15px">${esc(fmt(t.email.hello, vars))}</p>
    ${paras.map((p) => `<p style="font-family:Arial,sans-serif;font-size:15px;line-height:1.5">${esc(p)}</p>`).join('')}
    ${button ? `<p style="margin:26px 0"><a href="${link}" style="background:#8c1218;color:#fff;text-decoration:none;padding:14px 22px;border-radius:999px;font-family:Arial,sans-serif;font-weight:bold;display:inline-block">${esc(button)}</a></p>` : ''}
    <p style="font-family:Arial,sans-serif;font-size:13px;color:#6b605a">${esc(t.email.privateNote)}</p>
    <p style="font-family:Arial,sans-serif;font-size:15px">${esc(t.email.bye)}<br>${esc(issuer.trade_name)}</p>
    <p style="font-family:Arial,sans-serif;font-size:11px;color:#8a7f78;margin-top:30px">${esc(issuer.legal_name)}${issuer.nif ? ' · NIF ' + esc(issuer.nif) : ''} · ${esc(issuer.registry)}</p>
  </div></body></html>`;
  return { to: b.email as string, subject, html, text };
}

/** Idempotente por reserva y tipo, como la confirmación. */
export async function sendRequestEmail(bookingId: string, kind: RequestMailKind) {
  const m = await buildRequestEmail(bookingId, kind);
  await q(
    `insert into email_outbox(booking_id, kind, to_email, subject, html, text_body) values ($1,$2,$3,$4,$5,$6)
     on conflict (booking_id, kind) do nothing`,
    [bookingId, kind, m.to, m.subject, m.html, m.text],
  );
  const row = await q1<{ id: string; status: string }>('select id, status from email_outbox where booking_id=$1 and kind=$2', [bookingId, kind]);
  if (!row || row.status === 'sent') return row;
  try {
    await transportSend(m.to, m.subject, m.html, m.text);
    await q("update email_outbox set status='sent', sent_at=now(), error=null where id=$1", [row.id]);
  } catch (e) {
    await q("update email_outbox set status='failed', error=$2 where id=$1", [row.id, String((e as Error).message).slice(0, 500)]);
    throw e;
  }
  return row;
}

/** Líneas de instrucciones de pago por Bizum o transferencia, en el idioma de la reserva. */
export function manualPaymentLines(lang: Lang, mp: { bizum_phone: string; iban: string; holder: string; note: string }, vars: Record<string, string>) {
  const t = getDict(lang).requestEmail.manual;
  const ways: string[] = [];
  if (mp.bizum_phone) ways.push('• ' + fmt(t.bizum, { bizum: mp.bizum_phone }));
  if (mp.iban) ways.push('• ' + fmt(t.transfer, { iban: mp.iban, holder: mp.holder ? ` (${mp.holder})` : '' }));
  if (!ways.length) return [t.pending, t.after];
  return [fmt(t.pay, vars), ...ways, fmt(t.concept, vars), ...(mp.note ? [mp.note] : []), t.after];
}
