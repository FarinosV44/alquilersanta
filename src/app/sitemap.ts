import type { MetadataRoute } from 'next';
import { config } from '@/lib/config';

export const dynamic = 'force-dynamic';

const PAGES = ['', '/reservar', '/legal/condiciones', '/legal/aviso-legal', '/legal/privacidad', '/legal/cookies'];

export default function sitemap(): MetadataRoute.Sitemap {
  const base = config.appUrl.replace(/\/$/, '');
  return PAGES.map((p) => ({
    url: `${base}/es${p}`,
    changeFrequency: p ? 'monthly' : 'daily',
    priority: p === '' ? 1 : p === '/reservar' ? 0.9 : 0.3,
    alternates: { languages: { es: `${base}/es${p}`, ca: `${base}/ca${p}` } },
  }));
}
