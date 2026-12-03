import type { PriceTier } from './time';

/** Valores por defecto de la campaña: usados por la semilla y como respaldo si la base de datos no responde. */
export const DEFAULT_TIERS: PriceTier[] = [
  { from: '19:00', to: '19:45', price_cents: 7254 },
  { from: '20:00', to: '21:45', price_cents: 7859 },
  { from: '22:00', to: '23:45', price_cents: 9976 },
];

export const DEFAULT_LOCALITIES = [
  { slug: 'rafelbunyol', name: 'Rafelbunyol', name_ca: 'Rafelbunyol', postal_codes: ['46138'], sort_order: 1 },
  { slug: 'el-puig', name: 'El Puig de Santa Maria', name_ca: 'el Puig de Santa Maria', postal_codes: ['46540'], sort_order: 2 },
  { slug: 'massamagrell', name: 'Massamagrell', name_ca: 'Massamagrell', postal_codes: ['46130'], sort_order: 3 },
  { slug: 'pucol', name: 'Puçol', name_ca: 'Puçol', postal_codes: ['46530'], sort_order: 4 },
  { slug: 'museros', name: 'Museros', name_ca: 'Museros', postal_codes: ['46136'], sort_order: 5 },
];
