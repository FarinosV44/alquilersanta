import webpush from 'web-push';
import { q, q1 } from './db';
import { config } from './config';

/**
 * Notificaciones push del navegador para administración (Android, ordenador e iPhone con el panel en la pantalla de inicio).
 * Las claves VAPID se generan solas la primera vez y se guardan en la base de datos: no hace falta configurar nada.
 */
type Vapid = { publicKey: string; privateKey: string };

let cached: Vapid | null = null;
export async function vapidKeys(): Promise<Vapid> {
  if (cached) return cached;
  if (process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY) {
    cached = { publicKey: process.env.VAPID_PUBLIC_KEY, privateKey: process.env.VAPID_PRIVATE_KEY };
    return cached;
  }
  const row = await q1<{ value: Vapid }>("select value from settings where key = 'vapid'");
  if (row?.value?.publicKey) return (cached = row.value);
  const k = webpush.generateVAPIDKeys();
  // Si dos procesos las generan a la vez, gana la primera guardada.
  await q("insert into settings(key, value) values ('vapid', $1) on conflict (key) do nothing", [JSON.stringify(k)]);
  const saved = await q1<{ value: Vapid }>("select value from settings where key = 'vapid'");
  return (cached = saved!.value);
}

export async function saveSubscription(userId: string, sub: { endpoint: string; keys: { p256dh: string; auth: string } }, userAgent: string | null) {
  if (!/^https:\/\//.test(sub.endpoint) || !sub.keys?.p256dh || !sub.keys?.auth) throw new Error('suscripción no válida');
  await q(
    `insert into push_subscriptions(user_id, endpoint, p256dh, auth, user_agent) values ($1,$2,$3,$4,$5)
     on conflict (endpoint) do update set user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth,
       user_agent = excluded.user_agent, failures = 0`,
    [userId, sub.endpoint, sub.keys.p256dh, sub.keys.auth, userAgent?.slice(0, 300) || null],
  );
}

export async function removeSubscription(userId: string, endpoint: string) {
  await q('delete from push_subscriptions where user_id = $1 and endpoint = $2', [userId, endpoint]);
}

/** Envía a todos los dispositivos de administración (o solo a los de un usuario). Nunca lanza. */
export async function pushToAdmins(msg: { title: string; body: string; path?: string; tag?: string }, onlyUserId?: string) {
  let subs: { id: string; endpoint: string; p256dh: string; auth: string }[] = [];
  try {
    subs = await q(
      `select p.id, p.endpoint, p.p256dh, p.auth from push_subscriptions p join users u on u.id = p.user_id
        where u.active and u.role = 'admin' and ($1::uuid is null or u.id = $1)`,
      [onlyUserId || null],
    );
  } catch (e) {
    console.error('[push] no se pudieron leer las suscripciones:', String(e).slice(0, 160));
    return { sent: 0, failed: 0 };
  }
  if (!subs.length) return { sent: 0, failed: 0 };
  const keys = await vapidKeys();
  const subject = process.env.VAPID_SUBJECT || (config.appUrl.startsWith('https://') ? config.appUrl : 'mailto:avisos@parenoel.es');
  const payload = JSON.stringify({ title: msg.title, body: msg.body, url: msg.path || '/admin/comercializacion', tag: msg.tag });
  let sent = 0;
  let failed = 0;
  await Promise.all(
    subs.map(async (s) => {
      try {
        await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, {
          vapidDetails: { subject, publicKey: keys.publicKey, privateKey: keys.privateKey },
          TTL: 24 * 3600,
          urgency: 'high',
          timeout: 5000,
        });
        sent++;
        await q('update push_subscriptions set last_ok_at = now(), failures = 0 where id = $1', [s.id]);
      } catch (e) {
        failed++;
        const code = (e as { statusCode?: number }).statusCode;
        // 404/410: el navegador ya no la acepta (desinstalada o permisos retirados).
        if (code === 404 || code === 410) await q('delete from push_subscriptions where id = $1', [s.id]);
        else await q('update push_subscriptions set failures = failures + 1 where id = $1', [s.id]);
        console.error('[push] fallo', code || '', String((e as Error).message).slice(0, 120));
      }
    }),
  );
  return { sent, failed };
}
