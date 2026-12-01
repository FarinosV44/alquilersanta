# Papá Noel en Casa

Web de reservas de visitas de Papá Noel a domicilio la noche del 24 de diciembre de 2026 en Rafelbunyol, El Puig de Santa Maria, Massamagrell, Puçol y Museros. Vende y factura **Praetoria Tecnológica Sociedad Limitada**.

La web funciona en castellano (`/es`, por defecto) y valenciano (`/ca`). Tiene calendario por localidad con turnos de 15 minutos de 19:00 a 00:00, dos modalidades de visita (la de la carta y la secreta), pago con Stripe Checkout, factura en PDF, panel privado y agenda móvil para el equipo.

> **Los cobros reales están desactivados.** Con `LIVE_PAYMENTS_ENABLED=false` la aplicación rechaza claves `sk_live_`, las facturas salen marcadas como muestra y la web muestra el aviso de modo de prueba. Antes de activarlos, revisa [docs/PRODUCCION.md](docs/PRODUCCION.md).

## Stack

- Next.js 15 (App Router) + TypeScript, React 19.
- PostgreSQL 15+ (probado con 16). Compatible con Supabase: misma base de datos, Storage para las cartas.
- Stripe Checkout (pago único en EUR, solo tarjeta) con webhook firmado.
- Factura PDF propia con `pdf-lib`. Imágenes con `sharp` (y `heic-convert` para fotos HEIC de iPhone).
- Pruebas: Vitest (unidad e integración contra PostgreSQL real) y Playwright (recorridos en móvil y escritorio).

Las decisiones técnicas y su motivo están en [docs/DECISIONES.md](docs/DECISIONES.md). La operación diaria (altas, capacidad, alertas, recuperación) en [docs/OPERACION.md](docs/OPERACION.md).

## Puesta en marcha en local

Requisitos: Node 20+, PostgreSQL 15+.

```bash
npm install
cp .env.example .env.local          # rellena APP_SECRET (32+ caracteres) y DATABASE_URL
createdb pnc_dev
set -a; . ./.env.local; set +a       # carga las variables para los scripts
npm run db:migrate                  # migraciones versionadas de db/migrations
npm run db:seed                     # campaña Nochebuena 2026, 5 localidades x 20 turnos (19:00–00:00), personal de prueba
npm run dev                         # http://localhost:3000
```

La semilla es repetible. Fuera de producción crea un intérprete por localidad (capacidad 1 por turno), abre la campaña y la venta en modo de prueba, y estos accesos al panel (`/admin/login`), con la contraseña de `SEED_STAFF_PASSWORD` o `navidad-2026-local` si no la defines:

| Usuario | Rol |
| --- | --- |
| admin@papanoel.test | Administración |
| coordinacion@papanoel.test | Coordinación |
| interprete.pucol@papanoel.test (y el resto de localidades) | Intérprete |

En producción (`NODE_ENV=production`) la semilla deja la campaña en borrador, la venta cerrada, la capacidad a 0 y no crea usuarios sin `SEED_STAFF_PASSWORD`.

### Pagos en local

- `PAYMENTS_MODE=simulated` (por defecto): una pasarela local imita Stripe Checkout en `/dev/checkout/...` y envía al webhook real un evento firmado con `STRIPE_WEBHOOK_SECRET`. Sirve para probar todo sin claves. Se desactiva sola si `LIVE_PAYMENTS_ENABLED=true`.
- `PAYMENTS_MODE=stripe` con una clave `sk_test_...`:

```bash
stripe login
stripe listen --forward-to localhost:3000/api/stripe/webhook \
  --events checkout.session.completed,checkout.session.expired,checkout.session.async_payment_succeeded,checkout.session.async_payment_failed,charge.refunded
# copia el whsec_... que imprime en STRIPE_WEBHOOK_SECRET y reinicia `npm run dev`
```

Tarjeta de prueba: `4242 4242 4242 4242`, cualquier fecha futura y CVC.

### Tareas programadas

`/api/cron/reconcile` reconcilia las retenciones vencidas con Stripe y purga cartas y borradores caducados. Hay que llamarlo cada minuto con `Authorization: Bearer $CRON_SECRET`. En Vercel lo hace `vercel.json` (el cron por minuto requiere plan Pro); en otro alojamiento, con cualquier programador (Supabase `pg_cron` + `pg_net`, cron del servidor, etc.). En local: `npm run reconcile`.

## Pruebas

```bash
createdb pnc_test
npm test                                   # 44 pruebas: unidad + integración (concurrencia, webhooks, factura, cartas...)
npm run build && npm start &               # o npm run dev
PW_CHROME_PATH=/usr/bin/google-chrome npm run test:e2e   # recorridos completos en móvil (iPhone/Android) y escritorio
```

`npm test` usa `TEST_DATABASE_URL` (por defecto `postgres://postgres@127.0.0.1:5432/pnc_test`) y la reinicia en cada caso. Las pruebas de extremo a extremo usan la base de datos de `.env.local`: reiníciala antes con `npm run db:reset`. Si no indicas `PW_CHROME_PATH`, Playwright usa su propio Chromium (`npx playwright install chromium`).

## Despliegue con Supabase

1. Crea el proyecto en Supabase (región UE). Usa la cadena de conexión PostgreSQL como `DATABASE_URL` (`DB_SSL=true`).
2. `npm run db:migrate` contra esa base. La migración `0002` activa RLS en todas las tablas para que la API pública de Supabase no pueda leerlas.
3. Ejecuta `db/supabase/storage.sql` en el editor SQL para crear el bucket privado `letters` y define `STORAGE_DRIVER=supabase`, `SUPABASE_URL` y `SUPABASE_SERVICE_ROLE_KEY` (solo en el servidor).
4. Despliega la app Next.js (Vercel u otro alojamiento Node 20+) con las variables de `.env.example`.
5. Crea en Stripe el endpoint `https://TU-DOMINIO/api/stripe/webhook` con los cinco eventos de arriba.
6. Programa `/api/cron/reconcile` cada minuto.

Usa proyectos de Supabase y cuentas de Stripe distintos (o modo test/live) para staging y producción.

## Estructura

```
db/migrations/         SQL versionado (esquema, RLS)
scripts/               migrate, seed, reconcile
src/lib/booking.ts     disponibilidad, retención atómica, confirmación y reconciliación
src/lib/webhook.ts     verificación e idempotencia de eventos de Stripe
src/lib/payments/      pasarela Stripe y pasarela simulada (mismo contrato)
src/lib/invoice.ts     numeración, facturas simplificada/completa/rectificativa y PDF
src/lib/admin.ts       reglas del panel: capacidad, solapes, cancelaciones y reembolsos
src/lib/i18n/          textos en castellano y valenciano
src/app/(public)/[lang] landing, reserva, confirmación y textos legales
src/app/(internal)/    panel /admin y agenda /agenda
tests/                 unit, integration (PostgreSQL real) y e2e (Playwright)
```
