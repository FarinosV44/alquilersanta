# Despliegue en Hostinger

La aplicación es una web Node.js (Next.js) y se publica en Hostinger como **aplicación Node.js** conectada a este repositorio de GitHub, igual que otras webs del grupo.

## Requisito previo: base de datos PostgreSQL

La aplicación necesita **PostgreSQL 15 o superior**. Los planes de alojamiento web de Hostinger traen MySQL, no PostgreSQL, así que hace falta una de estas opciones:

| Opción | Coste | Notas |
| --- | --- | --- |
| Neon (neon.tech), región UE | Gratis para este volumen | PostgreSQL gestionado, conexión por URL. La más rápida de montar. |
| Supabase (otra organización o plan Pro) | Gratis / 25 $ al mes | La organización «Praetoria» está en el límite del plan gratuito. |
| VPS de Hostinger | Según plan | Se instala PostgreSQL en el propio VPS. Más trabajo de mantenimiento y copias. |

Cualquiera vale: la aplicación solo necesita la cadena de conexión en `DATABASE_URL`.

## Pasos

1. **Base de datos.** Crea la base PostgreSQL y apunta su cadena de conexión. Si el proveedor exige SSL, pon `DB_SSL=true`.
2. **Migraciones y datos iniciales.** Desde tu ordenador (o por SSH en Hostinger), con el repositorio clonado:
   ```bash
   npm ci
   DATABASE_URL="postgres://..." DB_SSL=true npm run db:migrate
   DATABASE_URL="postgres://..." DB_SSL=true NODE_ENV=production SEED_STAFF_PASSWORD="contraseña-larga" npm run db:seed
   ```
   En producción la semilla crea la campaña en borrador, la venta cerrada, las cinco localidades con sus 20 turnos (capacidad 0) y los usuarios de administración y coordinación. Para staging, ejecútala sin `NODE_ENV=production` y tendrás intérpretes de prueba y venta abierta en modo de prueba.
3. **Aplicación Node.js en hPanel.** Sitios web → Añadir sitio web → Aplicación web Node.js → importar desde GitHub `FarinosV44/alquilersanta`, rama `main`.
   - Versión de Node: 22 (o 20).
   - Comando de instalación: `npm ci`
   - Comando de compilación: `npm run build`
   - Comando de inicio: `npm start` (usa el puerto que asigna Hostinger en `PORT`).
   - Dominio: el que tengas para la campaña.
4. **Variables de entorno** (en la configuración de la aplicación). Parte de `.env.example`:
   - `APP_URL=https://tu-dominio`
   - `APP_SECRET` (cadena aleatoria de 32 caracteres o más)
   - `DATABASE_URL`, `DB_SSL`
   - `PAYMENTS_MODE=simulated` para enseñar la web sin Stripe; `stripe` con `STRIPE_SECRET_KEY=sk_test_...` y `STRIPE_WEBHOOK_SECRET` para probar con Stripe.
   - `LIVE_PAYMENTS_ENABLED=false` hasta completar `docs/PRODUCCION.md`.
   - `EMAIL_TRANSPORT=smtp` y los datos SMTP (el correo de Hostinger sirve), `EMAIL_FROM`, `ALERT_EMAIL`.
   - `STORAGE_DRIVER=local` y `LOCAL_STORAGE_DIR` con una ruta **fuera de la carpeta pública** y que se conserve entre despliegues (por ejemplo, una carpeta hermana del proyecto en tu directorio de usuario). Ahí se guardan las fotos de las cartas.
   - `CRON_SECRET` (cadena aleatoria).
   - `NTFY_TOPIC`: canal privado de avisos al móvil (ver `docs/OPERACION.md`, «Pre-reservas»). Opcional: `TELEGRAM_BOT_TOKEN` y `TELEGRAM_CHAT_ID` para recibirlos también por Telegram.
   - `PUBLIC_TEST_BANNER=true` solo si quieres que la web pública muestre la franja «Modo de prueba» (para ensayos).
5. **Tarea programada.** hPanel → Avanzado → Cron jobs, cada minuto:
   ```bash
   curl -fsS -H "Authorization: Bearer TU_CRON_SECRET" https://tu-dominio/api/cron/reconcile > /dev/null
   ```
   Reconcilia con Stripe las retenciones vencidas y borra cartas y borradores caducados. Si el plan no permite cada minuto, cada 5 minutos también funciona: la web reconcilia además al consultar el calendario.
6. **Stripe** (cuando toque). Dashboard de Stripe → Webhooks → endpoint `https://tu-dominio/api/stripe/webhook` con los eventos `checkout.session.completed`, `checkout.session.expired`, `checkout.session.async_payment_succeeded`, `checkout.session.async_payment_failed` y `charge.refunded`. Copia el secreto de firma en `STRIPE_WEBHOOK_SECRET`.
7. **Comprobación.** Abre `https://tu-dominio/es` y `/ca`, haz una reserva de prueba hasta la factura y entra en `/admin/login` con el usuario de administración.

## Actualizaciones

Cada cambio que llegue a `main` se publica volviendo a desplegar desde hPanel (o automáticamente, si activas el despliegue automático de GitHub). Si un cambio trae migraciones nuevas en `db/migrations`, ejecuta `npm run db:migrate` contra la base de datos antes o justo después del despliegue.

## Si la web no carga

Abre `https://tu-dominio/api/health`. Devuelve, sin datos sensibles:

- `databaseUrlConfigured: false` → falta la variable `DATABASE_URL` en la aplicación de Hostinger.
- `database: "error"` con `ECONNREFUSED`, `ENOTFOUND` o `ETIMEDOUT` → la URL no apunta a una base PostgreSQL accesible (Hostinger no trae PostgreSQL; ver el apartado de requisitos).
- `28P01` → usuario o contraseña incorrectos en `DATABASE_URL`.
- `migrations: "sin aplicar"` o `activeCampaigns: 0` → falta ejecutar `npm run db:migrate` y `npm run db:seed`, o activar la campaña en el panel.

Sin base de datos la portada, los textos legales y el panel de acceso se muestran igualmente, pero el calendario no puede cargar turnos ni se puede reservar.
