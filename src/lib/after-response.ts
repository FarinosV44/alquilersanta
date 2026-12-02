import { after } from 'next/server';

/**
 * Ejecuta un trabajo después de enviar la respuesta (avisos, emails). Fuera de una petición de Next.js
 * (pruebas, scripts) `after` no está disponible: entonces se ejecuta en el momento.
 */
export async function afterResponse(fn: () => Promise<void>) {
  try {
    after(fn);
  } catch {
    await fn();
  }
}
