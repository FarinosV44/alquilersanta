import { requireUser } from '@/lib/auth-next';
import { q } from '@/lib/db';
import { AdminShell } from '@/components/AdminShell';
import { visitAction } from '../admin/actions';
import { localHHMM } from '@/lib/time';
import { arrivalMessage, whatsappLink, HANDOVER_LABEL_ES, type HandoverPoint } from '@/lib/handover';

export const dynamic = 'force-dynamic';

/** Agenda móvil del intérprete: solo sus visitas pagadas asignadas, con domicilio, guion, cartas y entrega de regalos en mano. */
export default async function Agenda({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string; u?: string }> }) {
  const user = await requireUser('staff', '/agenda');
  const sp = await searchParams;
  const manage = user.role !== 'interpreter';
  const interpreters = manage ? await q("select id, name from users where role='interpreter' order by name") : [];
  const who = manage ? sp.u || interpreters[0]?.id : user.id;
  const visits = who
    ? await q(
        `select b.id, b.lang, b.modality, b.candies, b.adult_name, b.phone, b.gifts_status, b.visit_status, b.staff_notes, b.status,
                s.starts_at, l.name as locality, p.street, p.street_number, p.floor_door, p.postal_code, p.municipality, p.access_notes,
                p.children_first_names, p.positive_notes, p.message, p.handover_point, p.handover_notes, p.gift_count,
                coalesce((select json_agg(lf.id order by lf.created_at) from letter_files lf where lf.booking_id=b.id), '[]') as letters
           from bookings b join slots s on s.id=b.slot_id join service_days d on d.id=s.service_day_id join localities l on l.id=d.locality_id
           join booking_private p on p.booking_id=b.id
          where b.assigned_user_id=$1 and b.status in ('paid','needs_review') order by s.starts_at`,
        [who],
      )
    : [];
  return (
    <AdminShell user={user} current="/agenda" flash={sp}>
      <h1>Agenda de visitas</h1>
      {manage && (
        <form className="inline-form" style={{ marginBottom: '1rem' }}>
          <label>Intérprete<select name="u" defaultValue={who}>{interpreters.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}</select></label>
          <button className="btn btn-ghost btn-s" type="submit">Ver</button>
        </form>
      )}
      {visits.length === 0 && <p className="card">No hay visitas asignadas todavía.</p>}
      {visits.map((v, idx) => {
        const addr = `${v.street} ${v.street_number}${v.floor_door ? ', ' + v.floor_door : ''}, ${v.postal_code} ${v.municipality}`;
        const next = visits[idx + 1];
        return (
          <article className="visit" key={v.id} data-testid="visit">
            <p className="when">{localHHMM(new Date(v.starts_at))}</p>
            <h2>{v.locality} · {v.modality === 'carta' ? 'Visita de la carta' : 'Visita secreta'}</h2>
            <dl>
              <dt>Domicilio</dt><dd><a href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(addr)}`} target="_blank" rel="noreferrer">{addr}</a></dd>
              <dt>Adulto</dt><dd>{v.adult_name} · <a href={`tel:${v.phone}`}>{v.phone}</a></dd>
              <dt>Regalos</dt>
              <dd>
                <strong>Recoger en mano: {HANDOVER_LABEL_ES[v.handover_point as HandoverPoint]}</strong>
                {v.gift_count ? ` · unos ${v.gift_count} regalos` : ''}
                {v.handover_notes ? <><br />{v.handover_notes}</> : null}
              </dd>
              <dt>Acceso</dt><dd>{v.access_notes || '—'}</dd>
              {v.modality === 'carta' && <><dt>Niños</dt><dd><strong>{v.children_first_names}</strong></dd><dt>Algo bueno</dt><dd>{v.positive_notes || '—'}</dd><dt>Mensaje</dt><dd style={{ whiteSpace: 'pre-wrap' }}>{v.message || '—'}</dd></>}
              {v.modality === 'secreta' && <><dt>Guion</dt><dd>Sin conversación ni interacción con los niños. Coordinar la entrada solo con el adulto.</dd></>}
              <dt>Caramelos</dt><dd>{v.candies ? 'Sí' : 'No llevar'}</dd>
              {next && <><dt>Siguiente</dt><dd>{localHHMM(new Date(next.starts_at))} · {next.locality}</dd></>}
            </dl>
            {v.letters.length > 0 && (
              <div className="letter-imgs" style={{ marginBottom: '.6rem' }}>
                {v.letters.map((id: string, i: number) => (
                  // eslint-disable-next-line @next/next/no-img-element
                  <a key={id} href={`/api/staff/letters/${id}`} target="_blank"><img src={`/api/staff/letters/${id}`} alt={`Carta ${i + 1}`} /></a>
                ))}
              </div>
            )}
            <p style={{ display: 'flex', flexWrap: 'wrap', gap: '.5rem', margin: '0 0 .8rem' }}>
              <a className="btn btn-red btn-s" href={whatsappLink(v.phone, arrivalMessage(v.lang, v.adult_name, v.handover_point as HandoverPoint))} target="_blank" rel="noreferrer">
                WhatsApp: «Estoy llegando»
              </a>
              <a className="btn btn-ghost btn-s" href={`tel:${v.phone}`}>Llamar</a>
            </p>
            <form action={visitAction} className="inline-form">
              <input type="hidden" name="id" value={v.id} />
              <label>Regalos<select name="gifts_status" defaultValue={v.gifts_status === 'arranged' ? 'pending' : v.gifts_status}><option value="pending">pendientes de recoger</option><option value="received">recogidos en mano</option></select></label>
              <label>Visita<select name="visit_status" defaultValue={v.visit_status}><option value="scheduled">programada</option><option value="en_route">en camino</option><option value="done">completada</option><option value="incident">incidencia</option></select></label>
              <label style={{ flex: '1 1 100%' }}>Notas / incidencias<textarea name="staff_notes" defaultValue={v.staff_notes || ''} rows={2} /></label>
              <button className="btn btn-red btn-s" type="submit">Guardar</button>
            </form>
          </article>
        );
      })}
    </AdminShell>
  );
}
