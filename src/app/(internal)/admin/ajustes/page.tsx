import { requireUser } from '@/lib/auth-next';
import { AdminShell } from '@/components/AdminShell';
import { getIssuer, issuerMissing } from '@/lib/settings';
import { issuerAction } from '../actions';
import { config } from '@/lib/config';
import { q1 } from '@/lib/db';

export const dynamic = 'force-dynamic';

export default async function Ajustes({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  const user = await requireUser('admin', '/admin/ajustes');
  const flash = await searchParams;
  const i = await getIssuer();
  const missing = issuerMissing(i);
  const sample = await q1("select b.id from bookings b join invoices v on v.booking_id=b.id order by v.issued_at desc limit 1");
  const checks: [string, boolean][] = [
    ['Datos del emisor completos y validados', missing.length === 0],
    ['Factura de muestra revisada por el titular', false],
    ['Email transaccional con dominio propio verificado (EMAIL_TRANSPORT=smtp)', config.emailTransport === 'smtp'],
    ['Stripe en modo real con webhook configurado (PAYMENTS_MODE=stripe)', config.paymentsMode === 'stripe'],
    ['Capacidad y personal asignado por localidad', false],
    ['Textos legales y política de cancelación validados', false],
    ['LIVE_PAYMENTS_ENABLED=true (interruptor maestro)', config.livePaymentsEnabled],
  ];
  return (
    <AdminShell user={user} current="/admin/ajustes" flash={flash}>
      <h1>Emisor de las facturas y paso a producción</h1>
      <div className="grid-2">
        <form action={issuerAction} className="card">
          <p><strong>{i.legal_name}</strong><br />{i.registry}</p>
          {missing.length > 0 && <p className="flash flash-error">Pendiente: {missing.join(', ')}. Las facturas salen como muestra y no se puede abrir la venta real.</p>}
          {[
            ['nif', 'NIF', i.nif],
            ['address_line', 'Domicilio (según BORME / documentación oficial)', i.address_line],
            ['postal_code', 'Código postal', i.postal_code],
            ['city', 'Municipio', i.city],
            ['province', 'Provincia', i.province],
            ['email', 'Email de atención', i.email],
            ['phone', 'Teléfono de contacto', i.phone],
            ['vat_note', 'Tratamiento fiscal / mención en factura (opcional)', i.vat_note],
          ].map(([k, label, v]) => (
            <div className="field" key={k}><label htmlFor={k}>{label}</label><input id={k} name={k} type="text" defaultValue={v} /></div>
          ))}
          <label className="check"><input type="checkbox" name="validated" value="1" defaultChecked={i.validated} /><span>El titular ha validado estos datos con la documentación oficial de la sociedad.</span></label>
          <button className="btn btn-red" type="submit">Guardar</button>
        </form>
        <section className="card">
          <h2 style={{ marginTop: 0 }}>Antes de abrir la venta real</h2>
          <ul style={{ listStyle: 'none', padding: 0 }}>
            {checks.map(([label, ok]) => (
              <li key={label} style={{ marginBottom: '.5rem' }}><span className={`badge b-${ok ? 'open' : 'needs_review'}`}>{ok ? 'listo' : 'pendiente'}</span> {label}</li>
            ))}
          </ul>
          <p className="fine">IVA aplicado: hipótesis de pruebas del 21 % (configurable por campaña). Validar el tratamiento fiscal con el titular.</p>
          {sample && <p>Última factura emitida: abre la reserva correspondiente en «Reservas» para descargarla.</p>}
        </section>
      </div>
    </AdminShell>
  );
}
