import { NextResponse } from 'next/server';
import { q1 } from '@/lib/db';
import { config } from '@/lib/config';

export const dynamic = 'force-dynamic';

/**
 * Diagnóstico de despliegue sin datos sensibles: indica si hay base de datos configurada, si responde
 * y si las migraciones y la semilla están aplicadas. Nunca devuelve la cadena de conexión.
 */
export async function GET() {
  const out: Record<string, unknown> = {
    app: 'ok',
    databaseUrlConfigured: Boolean(process.env.DATABASE_URL || process.env.POSTGRES_URL),
    appSecretConfigured: Boolean(process.env.APP_SECRET && process.env.APP_SECRET.length >= 32),
    paymentsMode: config.paymentsMode,
    livePayments: config.livePaymentsEnabled,
  };
  try {
    await q1('select 1');
    out.database = 'ok';
    const m = await q1<{ n: number }>("select count(*)::int as n from schema_migrations").catch(() => null);
    out.migrations = m ? m.n : 'sin aplicar';
    const c = await q1<{ n: number }>("select count(*)::int as n from campaigns where status = 'active'").catch(() => null);
    out.activeCampaigns = c ? c.n : 'sin tablas';
  } catch (e) {
    const err = e as { code?: string; message?: string };
    out.database = 'error';
    out.databaseError = err.code || String(err.message || e).replace(/postgres(ql)?:\/\/\S+/g, '[url]').slice(0, 120);
  }
  return NextResponse.json(out, { status: out.database === 'ok' ? 200 : 503, headers: { 'Cache-Control': 'no-store' } });
}
