import { q, q1 } from './db';
import type { PriceTier } from './time';
import { DEFAULT_LOCALITIES, DEFAULT_TIERS } from './defaults';

export type PublicLocality = { slug: string; name: string; name_ca: string | null; active: boolean };

function logDbError(where: string, e: unknown) {
  const err = e as { code?: string; message?: string };
  console.error(`[bd] ${where}: ${err?.code || ''} ${String(err?.message || e).slice(0, 160)}`);
}

/** Si la base de datos no responde, la portada se sigue mostrando con los datos por defecto de la campaña. */
export async function publicLocalities(): Promise<PublicLocality[]> {
  try {
    return await q<PublicLocality>(
      `select distinct l.slug, l.name, l.name_ca, l.active, l.sort_order from localities l
         join service_days d on d.locality_id = l.id join campaigns c on c.id = d.campaign_id and c.status = 'active'
        order by l.sort_order, l.name`,
    );
  } catch (e) {
    logDbError('localidades', e);
    return DEFAULT_LOCALITIES.map(({ slug, name, name_ca }) => ({ slug, name, name_ca, active: true }));
  }
}

export async function activeCampaignTiers(): Promise<PriceTier[]> {
  try {
    const c = await q1<{ price_tiers: PriceTier[] }>("select price_tiers from campaigns where status = 'active' order by created_at limit 1");
    return c?.price_tiers?.length ? c.price_tiers : DEFAULT_TIERS;
  } catch (e) {
    logDbError('tarifas', e);
    return DEFAULT_TIERS;
  }
}
