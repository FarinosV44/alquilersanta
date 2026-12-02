import { config } from './config';
import { pushToAdmins } from './webpush';

/**
 * Aviso push al móvil del responsable, sin proveedor de email:
 *  - Notificaciones del panel (Web Push): se activan desde «Comercialización» en cada móvil u ordenador.
 *  - ntfy (app gratuita para Android e iPhone): NTFY_TOPIC y, si se usa servidor propio, NTFY_URL.
 *  - Telegram (opcional): TELEGRAM_BOT_TOKEN y TELEGRAM_CHAT_ID.
 * El texto no lleva nombre, teléfono ni dirección: el tema de ntfy es un canal que solo protege su nombre.
 * Nunca bloquea ni rompe la reserva: si falla, se registra y sigue.
 */
export async function notifyOwner(msg: { title: string; body: string; path?: string; tags?: string[] }) {
  const click = msg.path ? `${config.appUrl}${msg.path}` : undefined;
  const jobs: Promise<unknown>[] = [pushToAdmins({ title: msg.title, body: msg.body, path: msg.path, tag: msg.path })];
  const topic = process.env.NTFY_TOPIC;
  if (topic) {
    const base = (process.env.NTFY_URL || 'https://ntfy.sh').replace(/\/$/, '');
    const headers: Record<string, string> = { Title: encodeHeader(msg.title), Priority: 'high' };
    if (msg.tags?.length) headers.Tags = msg.tags.join(',');
    if (click) headers.Click = click;
    if (process.env.NTFY_TOKEN) headers.Authorization = `Bearer ${process.env.NTFY_TOKEN}`;
    jobs.push(timed(fetch(`${base}/${encodeURIComponent(topic)}`, { method: 'POST', headers, body: msg.body })));
  }
  const tg = process.env.TELEGRAM_BOT_TOKEN;
  const chat = process.env.TELEGRAM_CHAT_ID;
  if (tg && chat) {
    jobs.push(
      timed(
        fetch(`https://api.telegram.org/bot${tg}/sendMessage`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ chat_id: chat, text: `${msg.title}\n${msg.body}${click ? `\n${click}` : ''}`, disable_web_page_preview: true }),
        }),
      ),
    );
  }
  const res = await Promise.allSettled(jobs);
  for (const r of res) if (r.status === 'rejected') console.error('[aviso] no enviado:', String(r.reason).slice(0, 160));
}

/** Las cabeceras HTTP no admiten acentos: ntfy acepta el título codificado en RFC 2047. */
function encodeHeader(s: string) {
  return /^[\x20-\x7e]*$/.test(s) ? s : `=?UTF-8?B?${Buffer.from(s, 'utf8').toString('base64')}?=`;
}

async function timed(p: Promise<Response>, ms = 4000) {
  const r = await Promise.race([p, new Promise<never>((_, rej) => setTimeout(() => rej(new Error('timeout')), ms))]);
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r;
}
