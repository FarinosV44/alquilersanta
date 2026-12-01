import es, { type Dict } from './es';
import ca from './ca';

export const LANGS = ['es', 'ca'] as const;
export type Lang = (typeof LANGS)[number];
export const DEFAULT_LANG: Lang = 'es';

const dicts: Record<Lang, Dict> = { es, ca };

export function isLang(v: unknown): v is Lang {
  return typeof v === 'string' && (LANGS as readonly string[]).includes(v);
}

export function getDict(lang: Lang): Dict {
  return dicts[lang];
}

/** Sustituye {clave} por valores. */
export function fmt(s: string, vars: Record<string, string | number> = {}) {
  return s.replace(/\{(\w+)\}/g, (_, k) => (k in vars ? String(vars[k]) : `{${k}}`));
}

export const htmlLang: Record<Lang, string> = { es: 'es-ES', ca: 'ca-ES-valencia' };
export const hreflang: Record<Lang, string> = { es: 'es-ES', ca: 'ca-ES' };

export function localityName(l: { name: string; name_ca?: string | null }, lang: Lang) {
  return lang === 'ca' && l.name_ca ? l.name_ca : l.name;
}

export type { Dict };
