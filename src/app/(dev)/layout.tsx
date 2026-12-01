import '../globals.css';
import { body } from '../fonts';

export const metadata = { robots: { index: false, follow: false } };

export default function DevLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="es" className={body.variable}>
      <body style={{ background: '#f6f8fa' }}>{children}</body>
    </html>
  );
}
