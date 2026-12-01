import { NextResponse } from 'next/server';
import { config } from '@/lib/config';
import { reconcileExpired } from '@/lib/booking';
import { purgeLetters } from '@/lib/uploads';

export const dynamic = 'force-dynamic';

/** Tarea programada (cada minuto): reconcilia retenciones vencidas con Stripe y purga cartas/borradores caducados. */
async function run(req: Request) {
  const auth = req.headers.get('authorization');
  if (!config.cronSecret || auth !== `Bearer ${config.cronSecret}`) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  const reconciled = await reconcileExpired({ limit: 100 });
  const purged = await purgeLetters();
  return NextResponse.json({ reconciled, purged });
}
export const GET = run;
export const POST = run;
