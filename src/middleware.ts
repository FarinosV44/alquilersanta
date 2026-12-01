import { NextRequest, NextResponse } from 'next/server';

const LANGS = ['es', 'ca'];

/** Raíz → idioma recordado (cookie) o castellano. Al visitar /es o /ca se recuerda la elección. */
export function middleware(req: NextRequest) {
  const { pathname, search } = req.nextUrl;
  if (pathname === '/') {
    const pref = req.cookies.get('pnc_lang')?.value;
    const lang = pref && LANGS.includes(pref) ? pref : 'es';
    return NextResponse.redirect(new URL(`/${lang}${search}`, req.url), 307);
  }
  const seg = pathname.split('/')[1];
  if (LANGS.includes(seg)) {
    const res = NextResponse.next();
    if (req.cookies.get('pnc_lang')?.value !== seg) {
      res.cookies.set('pnc_lang', seg, { path: '/', maxAge: 60 * 60 * 24 * 365, sameSite: 'lax' });
    }
    return res;
  }
  return NextResponse.next();
}

export const config = { matcher: ['/', '/es/:path*', '/ca/:path*'] };
