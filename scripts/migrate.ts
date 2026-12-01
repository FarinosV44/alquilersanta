/* Aplica las migraciones SQL versionadas de db/migrations en orden. `--reset` borra el esquema (solo desarrollo/pruebas). */
import fs from 'node:fs';
import path from 'node:path';
import { pool, closePool } from '../src/lib/db';

export async function migrate(opts: { reset?: boolean } = {}) {
  const p = pool();
  if (opts.reset) {
    if (process.env.NODE_ENV === 'production') throw new Error('No se permite --reset en producción');
    await p.query('drop schema public cascade; create schema public;');
  }
  await p.query('create table if not exists schema_migrations (name text primary key, applied_at timestamptz not null default now())');
  const dir = path.join(__dirname, '..', 'db', 'migrations');
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.sql')).sort();
  const done = new Set((await p.query('select name from schema_migrations')).rows.map((r) => r.name));
  for (const f of files) {
    if (done.has(f)) continue;
    const sql = fs.readFileSync(path.join(dir, f), 'utf8');
    const c = await p.connect();
    try {
      await c.query('begin');
      await c.query(sql);
      await c.query('insert into schema_migrations(name) values ($1)', [f]);
      await c.query('commit');
      console.log('migración aplicada:', f);
    } catch (e) {
      await c.query('rollback');
      throw e;
    } finally {
      c.release();
    }
  }
}

if (require.main === module) {
  migrate({ reset: process.argv.includes('--reset') })
    .then(() => closePool())
    .catch((e) => {
      console.error(e);
      process.exit(1);
    });
}
