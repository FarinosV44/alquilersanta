import fs from 'node:fs/promises';
import path from 'node:path';
import { config } from './config';

/**
 * Almacenamiento privado de cartas. Nunca se sirve desde /public ni con URLs públicas:
 * el acceso pasa por una ruta autenticada que comprueba rol y asignación.
 *  - local: carpeta fuera de /public (desarrollo y pruebas).
 *  - supabase: bucket privado de Supabase Storage con la service role key (solo servidor).
 */
export interface PrivateStorage {
  put(key: string, data: Buffer, contentType: string): Promise<void>;
  get(key: string): Promise<Buffer>;
  remove(key: string): Promise<void>;
}

class LocalStorage implements PrivateStorage {
  private file(key: string) {
    if (!/^[a-z0-9/_.-]+$/i.test(key) || key.includes('..')) throw new Error('clave inválida');
    return path.resolve(config.localStorageDir, key);
  }
  async put(key: string, data: Buffer) {
    const f = this.file(key);
    await fs.mkdir(path.dirname(f), { recursive: true });
    await fs.writeFile(f, data, { mode: 0o600 });
  }
  async get(key: string) {
    return fs.readFile(this.file(key));
  }
  async remove(key: string) {
    await fs.rm(this.file(key), { force: true });
  }
}

class SupabaseStorage implements PrivateStorage {
  private base = (process.env.SUPABASE_URL || '').replace(/\/$/, '');
  private bucket = process.env.SUPABASE_LETTERS_BUCKET || 'letters';
  private headers() {
    const k = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!this.base || !k) throw new Error('Faltan SUPABASE_URL o SUPABASE_SERVICE_ROLE_KEY');
    return { Authorization: `Bearer ${k}`, apikey: k };
  }
  async put(key: string, data: Buffer, contentType: string) {
    const r = await fetch(`${this.base}/storage/v1/object/${this.bucket}/${key}`, {
      method: 'POST',
      headers: { ...this.headers(), 'Content-Type': contentType, 'x-upsert': 'false' },
      body: new Uint8Array(data),
    });
    if (!r.ok) throw new Error(`Supabase Storage put ${r.status}`);
  }
  async get(key: string) {
    const r = await fetch(`${this.base}/storage/v1/object/${this.bucket}/${key}`, { headers: this.headers() });
    if (!r.ok) throw new Error(`Supabase Storage get ${r.status}`);
    return Buffer.from(await r.arrayBuffer());
  }
  async remove(key: string) {
    await fetch(`${this.base}/storage/v1/object/${this.bucket}/${key}`, { method: 'DELETE', headers: this.headers() });
  }
}

let inst: PrivateStorage | null = null;
export function storage(): PrivateStorage {
  if (!inst) inst = config.storageDriver === 'supabase' ? new SupabaseStorage() : new LocalStorage();
  return inst;
}
