import crypto from 'node:crypto';
import sharp from 'sharp';
import { q, q1 } from './db';
import { storage } from './storage';
import { randomToken } from './tokens';

export const MAX_UPLOAD_BYTES = 12 * 1024 * 1024;
export const MAX_LETTER_FILES = 3;
const ALLOWED = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif', 'image/avif']);

export class UploadError extends Error {
  constructor(public code: 'upload_type' | 'upload_size' | 'upload_count') {
    super(code);
  }
}

/** Detecta el tipo real por la firma del archivo (no por la extensión ni el Content-Type del navegador). */
export async function sniffMime(buf: Buffer): Promise<string | null> {
  const { fileTypeFromBuffer } = await import('file-type');
  const t = await fileTypeFromBuffer(buf);
  return t?.mime ?? null;
}

/**
 * Normaliza la foto de la carta: orienta según EXIF, convierte HEIC/HEIF a JPEG, limita a 2400 px
 * y reescribe el archivo sin metadatos (EXIF, GPS, XMP, ICC no esencial).
 */
export async function processLetterImage(input: Buffer) {
  if (input.length > MAX_UPLOAD_BYTES) throw new UploadError('upload_size');
  const mime = await sniffMime(input);
  if (!mime || !ALLOWED.has(mime)) throw new UploadError('upload_type');
  let src = input;
  if (mime === 'image/heic' || mime === 'image/heif') {
    try {
      // sharp precompilado no decodifica HEVC: conversión con libheif (WASM) a JPEG.
      const convert = (await import('heic-convert')).default as any;
      src = Buffer.from(await convert({ buffer: input, format: 'JPEG', quality: 0.9 }));
    } catch {
      throw new UploadError('upload_type');
    }
  }
  try {
    const img = sharp(src, { failOn: 'error' }).rotate().resize({ width: 2400, height: 2400, fit: 'inside', withoutEnlargement: true });
    const { data, info } = await img.jpeg({ quality: 85, mozjpeg: true }).toBuffer({ resolveWithObject: true });
    return { data, width: info.width, height: info.height, mime: 'image/jpeg' };
  } catch {
    throw new UploadError('upload_type');
  }
}

/** Guarda una carta todavía sin reserva. Devuelve id + clave de un solo uso que el navegador presenta al reservar. */
export async function storeDraftLetter(input: Buffer) {
  const img = await processLetterImage(input);
  const key = randomToken(24);
  const keyHash = crypto.createHash('sha256').update(key).digest('hex');
  const storageKey = `letters/${new Date().toISOString().slice(0, 10)}/${crypto.randomUUID()}.jpg`;
  await storage().put(storageKey, img.data, img.mime);
  const row = await q1<{ id: string }>(
    'insert into letter_files(upload_key_hash, storage_key, mime, bytes, width, height) values ($1,$2,$3,$4,$5,$6) returning id',
    [keyHash, storageKey, img.mime, img.data.length, img.width, img.height],
  );
  // Miniatura solo para la propia familia que la acaba de subir (vista previa, también de fotos HEIC).
  const thumb = await sharp(img.data).resize({ width: 320, height: 320, fit: 'inside' }).jpeg({ quality: 70 }).toBuffer();
  return { id: row!.id, key, width: img.width, height: img.height, thumb: `data:image/jpeg;base64,${thumb.toString('base64')}` };
}

export async function deleteDraftLetter(id: string, key: string) {
  const keyHash = crypto.createHash('sha256').update(key).digest('hex');
  const row = await q1<{ storage_key: string }>(
    'delete from letter_files where id=$1 and upload_key_hash=$2 and booking_id is null returning storage_key',
    [id, keyHash],
  );
  if (row) await storage().remove(row.storage_key);
  return !!row;
}

/** Limpieza: borradores sin reserva (>24 h) y cartas/domicilios de reservas no pagadas pasado su plazo. */
export async function purgeLetters() {
  const drafts = await q<{ id: string; storage_key: string }>(
    "delete from letter_files where booking_id is null and created_at < now() - interval '24 hours' returning id, storage_key",
  );
  const abandoned = await q<{ id: string; storage_key: string }>(
    `delete from letter_files lf using bookings b, booking_private p
      where lf.booking_id = b.id and p.booking_id = b.id and b.status in ('expired','cancelled') and p.purge_after < now()
      returning lf.id, lf.storage_key`,
  );
  await q(
    `update booking_private p set access_notes = null, handover_notes = null, children_first_names = null, positive_notes = null, message = null,
            street = '[borrado]', street_number = '-', floor_door = null
       from bookings b where b.id = p.booking_id and b.status in ('expired','cancelled') and p.purge_after < now() and p.street <> '[borrado]'`,
  );
  for (const f of [...drafts, ...abandoned]) await storage().remove(f.storage_key).catch(() => {});
  return { drafts: drafts.length, abandoned: abandoned.length };
}
