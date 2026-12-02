import '../globals.css';
import { display, body } from '../fonts';

export const metadata = {
  title: 'Panel · Papá Noel en Casa',
  robots: { index: false, follow: false },
  // Instalable en el móvil: «Añadir a pantalla de inicio» abre directamente la comercialización.
  manifest: '/panel/manifest.webmanifest',
  icons: { icon: '/panel/icon-192.png', apple: '/panel/apple-touch-icon.png' },
  appleWebApp: { capable: true, title: 'Pare Noel', statusBarStyle: 'black-translucent' as const },
};
export const viewport = { width: 'device-width', initialScale: 1, themeColor: '#0f281c' };

export default function InternalLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="es" className={`${display.variable} ${body.variable}`}>
      <body className="admin">{children}</body>
    </html>
  );
}
