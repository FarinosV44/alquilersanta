import { notFound } from 'next/navigation';
import { config } from '@/lib/config';
import { SimulatedGateway } from '@/lib/payments/simulated';
import { formatEur } from '@/lib/money';
import { SimCheckoutButtons } from './SimCheckoutButtons';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Pago de prueba', robots: { index: false } };

export default async function SimCheckout({ params }: { params: Promise<{ id: string }> }) {
  if (config.paymentsMode !== 'simulated' || config.livePaymentsEnabled) notFound();
  const { id } = await params;
  const s = await new SimulatedGateway().retrieveSession(id).catch(() => null);
  if (!s) notFound();
  return (
        <main className="wrap narrow" style={{ padding: '2rem 0' }}>
          <div className="panel">
            <p className="notice notice-warn">Pasarela de pago simulada (modo de prueba). Ningún dato de tarjeta se envía ni se cobra.</p>
            <h1 style={{ fontFamily: 'system-ui', fontSize: '1.4rem' }}>Papá Noel en Casa</h1>
            <p style={{ fontSize: '2rem', fontWeight: 700, margin: '.2rem 0 1rem' }}>{formatEur(s.amount_total || 0)}</p>
            <p>Estado de la sesión: <strong data-testid="sim-status">{s.status}</strong> · caduca {new Date(s.expires_at * 1000).toLocaleTimeString('es-ES', { timeZone: 'Europe/Madrid' })}</p>
            <p className="fine">Equivale a la tarjeta de prueba 4242 4242 4242 4242 de Stripe.</p>
            <SimCheckoutButtons id={id} open={s.status === 'open'} />
          </div>
        </main>
  );
}
