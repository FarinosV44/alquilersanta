import { Pool, PoolClient, QueryResultRow } from 'pg';
import { config } from './config';

const g = globalThis as unknown as { __pncPool?: Pool };

export function pool(): Pool {
  if (!g.__pncPool) {
    g.__pncPool = new Pool({
      connectionString: config.databaseUrl,
      max: Number(process.env.DB_POOL_MAX || 10),
      connectionTimeoutMillis: 8000, // si la base de datos no responde, fallar rápido en vez de colgar la página
      ssl: process.env.DB_SSL === 'true' ? { rejectUnauthorized: false } : undefined,
    });
  }
  return g.__pncPool;
}

export async function q<T extends QueryResultRow = any>(text: string, params: unknown[] = []): Promise<T[]> {
  const r = await pool().query<T>(text, params as any[]);
  return r.rows;
}

export async function q1<T extends QueryResultRow = any>(text: string, params: unknown[] = []): Promise<T | undefined> {
  const r = await q<T>(text, params);
  return r[0];
}

export type Tx = PoolClient;

export async function tx<T>(fn: (c: PoolClient) => Promise<T>): Promise<T> {
  const c = await pool().connect();
  try {
    await c.query('begin');
    const out = await fn(c);
    await c.query('commit');
    return out;
  } catch (e) {
    await c.query('rollback').catch(() => {});
    throw e;
  } finally {
    c.release();
  }
}

export async function closePool() {
  if (g.__pncPool) {
    await g.__pncPool.end();
    g.__pncPool = undefined;
  }
}
