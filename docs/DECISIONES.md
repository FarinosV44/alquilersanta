# Decisiones técnicas

Decisiones que afectan al despliegue o a la operación. Las reversibles de menor alcance están comentadas en el código.

## Datos y horarios

- **Instantes en UTC, presentación en `Europe/Madrid`.** `slots.starts_at` es `timestamptz`. La fecha comercial se guarda aparte (`service_days.service_date`). El horario actual es de 19:00 a 00:00 (20 turnos, el último a las 23:45). Si una jornada cruza la medianoche, los turnos de madrugada conservan la fecha comercial del día anterior y se muestran como tal ("Ya es 25 de diciembre · sigue siendo Nochebuena").
- **Tarifas (editables por turno en el panel):** la base imponible es 59,95 € (19:00–19:45), 64,95 € (20:00–21:45) y 82,45 € (22:00–23:45), y el 21 % de IVA va encima. Precio final: 72,54 €, 78,59 € y 99,76 €. Media de los 20 turnos: 85,85 €. Migración `0007_iva_sobre_base.sql` (dic 2026).
- **Importes en céntimos** (`integer`). El precio que se ve es el final con IVA incluido; la base y la cuota se derivan (`base = round(total / (1 + tipo))`, `cuota = total − base`), de modo que el total nunca cambia: 72,54 € = 59,95 + 12,59; 78,59 € = 64,95 + 13,64; 99,76 € = 82,45 + 17,31. Stripe cobra el total ya calculado (`price_data` en línea, sin Stripe Tax ni tasas de impuesto en Stripe) para no aplicar el IVA dos veces; la factura la emite la propia aplicación.
- **Precio congelado.** Al retener se copian a la reserva el importe, el tipo, la base y la cuota. Cambiar la tarifa de un turno solo afecta a reservas nuevas; la sesión de Checkout usa el importe congelado.
- **Modelo:** campaña → localidad → jornada (fecha comercial) → turnos (precio, capacidad, estado) → intérpretes que cubren cada turno → reservas. Las localidades y campañas tienen slug estable y se crean desde el panel. Al añadir una jornada se generan los turnos con los tramos de tarifa de la campaña y capacidad 0.

## Reservas sin doble venta

- **Retención atómica:** `SELECT … FOR UPDATE` sobre la fila del turno, recuento de reservas que ocupan plaza (`pending`, `paid`, `needs_review`) e inserción en la misma transacción. Todos los compradores de un turno quedan serializados. Probado con 2 y con 20 compradores simultáneos.
- **Clave de intento** (`attempt_key`, única): el navegador la genera al llegar a la revisión. Doble clic o reintento devuelven la misma reserva. La clave de idempotencia de Stripe es `checkout_<id de reserva>`, estable por intento.
- **Una retención ocupa plaza hasta que se reconcilia con Stripe,** no hasta que vence su reloj. Al vencer, la reconciliación consulta la sesión: si está abierta la expira en Stripe; si estaba pagada, confirma (el pago gana la carrera); solo libera cuando Stripe confirma que está expirada. Si la creación de la sesión falló de forma incierta, se repite con la misma clave de idempotencia para recuperar la sesión antes de decidir.
- **Ventanas:** la sesión de Checkout caduca a los 30 minutos (mínimo de Stripe) y la retención un minuto después. La venta online se cierra 120 minutos antes de cada turno (configurable por campaña).
- **Webhook:** firma verificada con el cuerpo crudo, registro del id del evento (duplicados ignorados), confirmación idempotente por reserva y comparación de identificador de sesión, importe, moneda y estado de pago. Un pago tardío sobre una plaza liberada recupera la plaza si queda capacidad; si no, la reserva queda "en revisión" con alerta crítica para reembolsar o reubicar. La URL de retorno no confirma: consulta a Stripe desde el servidor.
- **Solo tarjeta** (`allowed_payment_method_types: ['card']`, incluye Apple Pay y Google Pay): confirmación inmediata, adecuada para inventario escaso. Bizum u otros métodos diferidos quedan fuera hasta valorar su encaje.

## Facturación

- **Facturación propia, Stripe solo cobra.** No se activa `invoice_creation` de Checkout para no emitir dos facturas por venta. Motivos: la factura de Stripe no permite controlar la serie ni marcar el cobro anticipado y la rectificación como exige el Reglamento de facturación, y el emisor necesita datos registrales en el pie.
- **Factura simplificada** (art. 4 y 7 del RD 1619/2012, importe ≤ 400 €) al confirmarse el pago, serie `PNC26`. **Factura completa** por canje si la familia aporta datos fiscales (serie `PNC26F`). **Rectificativa** al reembolsar (serie `PNC26R`). Numeración correlativa con bloqueo de fila. Una única simplificada y una única rectificativa por reserva (índices únicos).
- La factura guarda una instantánea inmutable de emisor, destinatario, concepto e importes. El PDF se genera bajo demanda y se descarga con el enlace privado de la reserva.
- Mientras falten el NIF, el domicilio fiscal completo, el contacto o la validación del titular, o mientras los cobros reales estén desactivados, la factura lleva la marca "MUESTRA · SIN VALIDEZ FISCAL" y el NIF aparece como "PENDIENTE DE VALIDACIÓN". No se ha inventado ningún dato.

## Privacidad

- **Enlaces privados:** token = id de reserva + HMAC-SHA256 con `APP_SECRET`. No se almacena, se puede reenviar en cualquier email y se revoca rotando el secreto.
- **Cartas:** la imagen se reescribe a JPEG sin metadatos (EXIF, GPS), orientada y limitada a 2400 px; las HEIC se convierten con libheif (WASM). El tipo real se comprueba por la firma del archivo. Se guardan fuera de `/public` (carpeta local o bucket privado de Supabase) y solo se sirven por una ruta autenticada que comprueba rol o asignación a la visita, sin caché y con registro de cada acceso.
- **Separación de datos:** domicilio y personalización en `booking_private`, datos fiscales en `booking_fiscal`. En la visita secreta no se guardan nombres ni carta. A Stripe solo va el id interno de la reserva y el email del adulto (para el recibo). Los logs de servidor solo registran códigos e ids.
- **Borrado:** borradores de cartas sin reserva a las 24 h; cartas y domicilio de reservas no pagadas a los `ABANDONED_RETENTION_DAYS` (7 por defecto, pendiente de validar). El plazo para visitas realizadas queda pendiente de definir.
- Sin cookies de analítica. Cookies técnicas: idioma (`pnc_lang`) y sesión del personal (`pnc_staff`, httpOnly, 12 h).

## Personal y capacidad

- La capacidad de un turno no puede superar el número de intérpretes activos que lo cubren ni bajar de lo comprometido. Abrir un turno exige capacidad > 0.
- Un intérprete no puede cubrir turnos que se solapen, ni turnos de otra localidad sin el margen de desplazamiento de la campaña (15 min por defecto). En la misma localidad los turnos contiguos se permiten: la visita dura unos 10 min y el resto es margen para la siguiente.
- Al confirmarse el pago, la visita se asigna a un intérprete del turno que no tenga otra visita en él (índice único por turno e intérprete). Se puede reasignar desde el panel.
- Roles: administración (todo), coordinación (operación, sin ajustes del emisor ni altas de personal), intérprete (solo su agenda y las cartas de sus visitas pagadas). Revocar desactiva y cierra sus sesiones al momento. Los cambios operativos quedan en el registro.

## Cobertura geográfica

El municipio queda fijado por el calendario elegido. El servidor comprueba que el CP esté en la lista de la localidad y que la calle no contenga ninguna zona excluida configurada (urbanizaciones, diseminados), y el adulto confirma que el domicilio está en el término municipal. No hay geocodificación: si el titular la quiere, puede añadirse con un proveedor (y su encargo de tratamiento) sin cambiar el modelo.

## Idiomas

`/es` y `/ca` con `lang` correcto (`es-ES`, `ca-ES-valencia`), metadatos traducidos, `canonical` propio y `hreflang` recíproco (`x-default` → `/es`). La raíz redirige al idioma recordado en cookie o a castellano. El cambio de idioma conserva ruta y parámetros (`?l=localidad&t=turno&m=modalidad&paso=`) y el borrador del formulario (almacenamiento de sesión del navegador); si el turno ya no está disponible, se avisa y se pide elegir otro. Ambos idiomas consultan la misma API de disponibilidad y precios.

## Imágenes

Tres fotos de Pexels (licencia y procedencia en [IMAGENES.md](IMAGENES.md)), optimizadas y servidas desde `/public/images` con `next/image` (AVIF/WebP responsivos). La foto de portada lleva un etalonaje cálido para acercarla a la luz de una noche en casa. Tipografías Fraunces y Nunito Sans servidas desde el proyecto (sin llamadas a Google Fonts).
