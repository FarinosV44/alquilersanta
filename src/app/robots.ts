import type { MetadataRoute } from 'next';
import { config } from '@/lib/config';

export const dynamic = 'force-dynamic';

export default function robots(): MetadataRoute.Robots {
  if (process.env.NOINDEX === 'true') return { rules: { userAgent: '*', disallow: '/' } };
  return {
    rules: { userAgent: '*', allow: '/', disallow: ['/admin', '/agenda', '/api/', '/dev/', '/es/reserva/', '/ca/reserva/'] },
    sitemap: `${config.appUrl}/sitemap.xml`,
  };
}
