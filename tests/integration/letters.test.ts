import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import sharp from 'sharp';
import { q, q1, closePool } from '@/lib/db';
import { processLetterImage, storeDraftLetter, deleteDraftLetter, UploadError } from '@/lib/uploads';
import { canReadLetter, type User } from '@/lib/auth';
import { storage } from '@/lib/storage';
import { createHold } from '@/lib/booking';
import { resetDb, slotAt, input, payAndNotify } from './helpers';
import { ensureCheckout } from '@/lib/booking';

async function photoWithGps() {
  return sharp({ create: { width: 1200, height: 1600, channels: 3, background: '#e8d9b0' } })
    .jpeg()
    .withExif({ IFD0: { Make: 'Apple', Model: 'iPhone 15', Artist: 'Familia' }, IFD3: { GPSLatitudeRef: 'N', GPSLatitude: '39/1 36/1 0/1' } })
    .toBuffer();
}

beforeAll(async () => {
  await resetDb();
});
afterAll(closePool);

describe('foto de la carta', () => {
  it('elimina EXIF/GPS y normaliza a JPEG', async () => {
    const src = await photoWithGps();
    expect((await sharp(src).metadata()).exif).toBeTruthy();
    const out = await processLetterImage(src);
    const meta = await sharp(out.data).metadata();
    expect(meta.format).toBe('jpeg');
    expect(meta.exif).toBeUndefined();
    expect(out.data.includes(Buffer.from('iPhone'))).toBe(false);
  });

  it('acepta PNG, WebP y AVIF/HEIF y rechaza archivos que no son imágenes aunque se llamen .jpg', async () => {
    for (const fmt of ['png', 'webp', 'avif'] as const) {
      const b = await sharp({ create: { width: 300, height: 400, channels: 3, background: '#fff' } })[fmt]().toBuffer();
      expect((await processLetterImage(b)).mime).toBe('image/jpeg');
    }
    await expect(processLetterImage(Buffer.from('%PDF-1.4 not an image'))).rejects.toBeInstanceOf(UploadError);
    await expect(processLetterImage(Buffer.from('<script>alert(1)</script>'))).rejects.toMatchObject({ code: 'upload_type' });
    await expect(processLetterImage(Buffer.alloc(13 * 1024 * 1024))).rejects.toMatchObject({ code: 'upload_size' });
  });

  it('el borrador solo se borra con su clave y se vincula a la reserva al reservar', async () => {
    const up = await storeDraftLetter(await photoWithGps());
    expect(up.thumb.startsWith('data:image/jpeg;base64,')).toBe(true);
    expect(await deleteDraftLetter(up.id, 'clave-incorrecta-xxxxxxxxxxxxxxxx')).toBe(false);
    const s = await slotAt('pucol', '20:00');
    const { booking } = await createHold(input(s.id, { uploads: [{ id: up.id, key: up.key }] }));
    expect((await q1('select booking_id from letter_files where id=$1', [up.id]))!.booking_id).toBe(booking.id);
    // otra familia no puede reutilizar el archivo
    const s2 = await slotAt('pucol', '20:15');
    await expect(createHold(input(s2.id, { uploads: [{ id: up.id, key: up.key }] }))).rejects.toMatchObject({ code: 'validation' });
  });

  it('solo dirección/coordinación o el intérprete asignado pueden ver la carta', async () => {
    const up = await storeDraftLetter(await photoWithGps());
    const s = await slotAt('museros', '20:00');
    const { booking } = await createHold(input(s.id, { postalCode: '46136', uploads: [{ id: up.id, key: up.key }] }));
    const users = await q<User>('select id, email, name, phone, role, active from users');
    const by = (e: string) => users.find((u) => u.email === e)!;
    const assignedTo = by('interprete.museros@papanoel.test');
    const other = by('interprete.pucol@papanoel.test');
    // pendiente de pago: ni siquiera el intérprete la ve
    expect(await canReadLetter(assignedTo, up.id)).toBe(false);
    const co = await ensureCheckout(booking);
    expect('url' in co).toBe(true);
    const b = await q1('select stripe_session_id from bookings where id=$1', [booking.id]);
    await payAndNotify(b!.stripe_session_id);
    expect((await q1('select assigned_user_id from bookings where id=$1', [booking.id]))!.assigned_user_id).toBe(assignedTo.id);
    expect(await canReadLetter(assignedTo, up.id)).toBe(true);
    expect(await canReadLetter(other, up.id)).toBe(false);
    expect(await canReadLetter(by('coordinacion@papanoel.test'), up.id)).toBe(true);
    expect(await canReadLetter(null, up.id)).toBe(false);
    // el archivo está fuera de /public
    const row = await q1('select storage_key from letter_files where id=$1', [up.id]);
    expect(row!.storage_key.startsWith('letters/')).toBe(true);
    expect((await storage().get(row!.storage_key)).length).toBeGreaterThan(1000);
  });
});
