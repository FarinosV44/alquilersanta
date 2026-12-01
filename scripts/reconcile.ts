/* Reconciliación manual (equivale a /api/cron/reconcile): libera o confirma retenciones vencidas y purga cartas caducadas. */
import { reconcileExpired } from '../src/lib/booking';
import { purgeLetters } from '../src/lib/uploads';
import { closePool } from '../src/lib/db';

(async () => {
  const r = await reconcileExpired({ limit: 500 });
  const p = await purgeLetters();
  console.log('Reconciliadas:', Object.keys(r).length, r, 'Purgadas:', p);
  await closePool();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
