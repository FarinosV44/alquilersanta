/*
 * Datos semilla repetibles (idempotente). Crea la campaña Nochebuena 2026, las cinco localidades con sus
 * calendarios de 20 turnos (19:00–00:00) y, solo fuera de producción, personal e inventario de prueba con la venta abierta
 * en modo de prueba. En producción deja la campaña en borrador, venta cerrada y capacidad 0.
 */
import { q, q1, closePool } from '../src/lib/db';
import { hashPassword } from '../src/lib/auth';
import { addServiceDay, DEFAULT_TIERS } from '../src/lib/admin';
import { saveIssuer, getIssuer } from '../src/lib/settings';

export const LOCALITIES = [
  { slug: 'rafelbunyol', name: 'Rafelbunyol', name_ca: 'Rafelbunyol', postal_codes: ['46138'], sort_order: 1 },
  { slug: 'el-puig', name: 'El Puig de Santa Maria', name_ca: 'el Puig de Santa Maria', postal_codes: ['46540'], sort_order: 2 },
  { slug: 'massamagrell', name: 'Massamagrell', name_ca: 'Massamagrell', postal_codes: ['46130'], sort_order: 3 },
  { slug: 'pucol', name: 'Puçol', name_ca: 'Puçol', postal_codes: ['46530'], sort_order: 4 },
  { slug: 'museros', name: 'Museros', name_ca: 'Museros', postal_codes: ['46136'], sort_order: 5 },
];

export async function seed(opts: { staging?: boolean; password?: string } = {}) {
  const prod = process.env.NODE_ENV === 'production';
  const staging = opts.staging ?? !prod;
  await saveIssuer(await getIssuer()); // persiste los valores por defecto (sin NIF ni contacto inventados)

  let camp = await q1('select * from campaigns where slug = $1', ['nochebuena-2026']);
  if (!camp) {
    camp = await q1(
      `insert into campaigns(slug, name, status, sales_enabled, price_tiers) values ('nochebuena-2026','Nochebuena 2026',$1,$2,$3) returning *`,
      [staging ? 'active' : 'draft', staging, JSON.stringify(DEFAULT_TIERS)],
    );
  }

  const pw = opts.password || process.env.SEED_STAFF_PASSWORD || (prod ? '' : 'navidad-2026-local');
  const users: Record<string, string> = {};
  if (pw) {
    const people = [
      { email: 'admin@papanoel.test', name: 'Administración', role: 'admin' },
      { email: 'coordinacion@papanoel.test', name: 'Coordinación', role: 'coordinator' },
      ...(staging ? LOCALITIES.map((l) => ({ email: `interprete.${l.slug}@papanoel.test`, name: `Intérprete ${l.name}`, role: 'interpreter' })) : []),
    ];
    for (const p of people) {
      const u = await q1(
        `insert into users(email, name, role, password_hash) values ($1,$2,$3,$4)
         on conflict (email) do update set name = excluded.name returning id`,
        [p.email, p.name, p.role, hashPassword(pw)],
      );
      users[p.email] = u.id;
    }
  }

  for (const l of LOCALITIES) {
    let loc = await q1('select * from localities where slug=$1', [l.slug]);
    if (!loc) {
      loc = await q1('insert into localities(slug, name, name_ca, postal_codes, sort_order) values ($1,$2,$3,$4,$5) returning *', [
        l.slug, l.name, l.name_ca, l.postal_codes, l.sort_order,
      ]);
    }
    const { day } = await addServiceDay(null, { campaignId: camp.id, localityId: loc.id, serviceDate: '2026-12-24' });
    if (staging) {
      const interp = users[`interpreter.${l.slug}@papanoel.test`] || users[`interprete.${l.slug}@papanoel.test`];
      if (interp) {
        await q('insert into slot_coverage(slot_id, user_id) select id, $2 from slots where service_day_id=$1 on conflict do nothing', [day.id, interp]);
        await q('update slots set capacity = greatest(capacity, 1) where service_day_id=$1', [day.id]);
      }
    }
  }
  return { campaignId: camp.id, users };
}

if (require.main === module) {
  seed()
    .then((r) => {
      console.log('Semilla aplicada. Campaña', r.campaignId);
      if (Object.keys(r.users).length && process.env.NODE_ENV !== 'production')
        console.log('Usuarios de prueba (contraseña SEED_STAFF_PASSWORD o "navidad-2026-local"):\n ' + Object.keys(r.users).join('\n '));
      return closePool();
    })
    .catch((e) => {
      console.error(e);
      process.exit(1);
    });
}
