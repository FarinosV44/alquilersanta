import { describe, it, expect, beforeEach, vi } from 'vitest';

const sent: { endpoint: string; payload: string }[] = [];
let failWith: number | null = null;
vi.mock('web-push', () => ({
  default: {
    generateVAPIDKeys: () => ({ publicKey: 'BPUB', privateKey: 'PRIV' }),
    sendNotification: async (sub: { endpoint: string }, payload: string) => {
      if (failWith) throw Object.assign(new Error('gone'), { statusCode: failWith });
      sent.push({ endpoint: sub.endpoint, payload });
      return { statusCode: 201 };
    },
  },
}));

import { q, q1 } from '@/lib/db';
import { vapidKeys, saveSubscription, pushToAdmins } from '@/lib/webpush';
import { notifyNewRequest } from '@/lib/notify-booking';
import { createHold } from '@/lib/booking';
import { resetDb, slotAt, input } from './helpers';

const sub = (n: number) => ({ endpoint: `https://push.example/${n}`, keys: { p256dh: 'p' + n, auth: 'a' + n } });

describe('avisos push del panel', () => {
  beforeEach(async () => {
    await resetDb('request');
    sent.length = 0;
    failWith = null;
  });

  it('genera y guarda las claves una sola vez', async () => {
    const a = await vapidKeys();
    expect(a.publicKey).toBeTruthy();
    expect((await q1<{ n: number }>("select count(*)::int as n from settings where key='vapid'"))!.n).toBe(1);
  });

  it('cada pre-reserva llega a los dispositivos de administración, no a los de otros roles', async () => {
    const admin = (await q1<{ id: string }>("select id from users where role='admin' limit 1"))!.id;
    const interp = (await q1<{ id: string }>("select id from users where role='interpreter' limit 1"))!.id;
    await saveSubscription(admin, sub(1), 'Android');
    await saveSubscription(interp, sub(2), 'iPhone');
    const { booking } = await createHold(input((await slotAt('pucol', '20:00')).id));
    await notifyNewRequest(booking.id);
    expect(sent.map((s) => s.endpoint)).toEqual(['https://push.example/1']);
    const p = JSON.parse(sent[0].payload);
    expect(p.title).toContain('Puçol');
    expect(p.url).toBe(`/admin/reservas/${booking.id}`);
    expect(p.body).not.toContain('Marta');
  });

  it('si el navegador ya no acepta la suscripción (410), se borra', async () => {
    const admin = (await q1<{ id: string }>("select id from users where role='admin' limit 1"))!.id;
    await saveSubscription(admin, sub(3), null);
    failWith = 410;
    expect(await pushToAdmins({ title: 't', body: 'b' })).toEqual({ sent: 0, failed: 1 });
    expect((await q('select 1 from push_subscriptions')).length).toBe(0);
  });

  it('rechaza suscripciones sin https o sin claves', async () => {
    const admin = (await q1<{ id: string }>("select id from users where role='admin' limit 1"))!.id;
    await expect(saveSubscription(admin, { endpoint: 'http://x', keys: { p256dh: 'a', auth: 'b' } }, null)).rejects.toThrow();
  });
});
