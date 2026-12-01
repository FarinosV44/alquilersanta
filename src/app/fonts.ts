import localFont from 'next/font/local';

/** Fraunces (titulares, tono de cuento) y Nunito Sans (texto, cálida y muy legible en móvil). Servidas desde el proyecto. */
export const display = localFont({
  src: './fonts/fraunces.woff2',
  variable: '--font-display',
  weight: '300 900',
  display: 'swap',
});

export const body = localFont({
  src: './fonts/nunito-sans.woff2',
  variable: '--font-body',
  weight: '300 900',
  display: 'swap',
});
