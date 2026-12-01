import { q, q1 } from './db';
import type { PriceTier } from './time';

export type PublicLocality = { slug: string; name: string; name_ca: string | null; active: boolean };

export async function publicLocalities(): Promise<PublicLocality[]> {
  return q<PublicLocality>(
    `select distinct l.slug, l.name, l.name_ca, l.active, l.sort_order from localities l
       join service_days d on d.locality_id = l.id join campaigns c on c.id = d.campaign_id and c.status = 'active'
      order by l.sort_order, l.name`,
  );
}

export async function activeCampaignTiers(): Promise<PriceTier[]> {
  const c = await q1<{ price_tiers: PriceTier[] }>("select price_tiers from campaigns where status = 'active' order by created_at limit 1");
  return c?.price_tiers || [];
}
