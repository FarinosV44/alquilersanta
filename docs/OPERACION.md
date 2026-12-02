# Operación

## Pre-reservas (modo actual)

Mientras la campaña está en «Pre-reserva sin cobro» (panel → Comercialización → Modo de reserva), nadie paga al reservar:

1. **La familia pre-reserva.** Elige turno, rellena todo y pulsa «Enviar pre-reserva». El turno queda ocupado para el resto. Ve en pantalla «Pre-reserva hecha» y recibe por email que en menos de 24 horas le llegará un WhatsApp o un email confirmando la pre-reserva, y que el 18 de diciembre se le pasará el pago y la reserva quedará confirmada definitivamente. Hasta el 18 puede anularla sin coste; desde ese día no se puede anular ni se devuelve el dinero.
2. **Te llega un aviso al móvil** con la localidad, la hora, el tipo de visita y cuántos turnos van ocupados. No lleva nombre, teléfono ni dirección. Al tocarlo se abre la ficha en el panel.
3. **En menos de 24 h**, en Comercialización pulsa «WhatsApp»: se abre la conversación con el mensaje ya escrito en su idioma. Después pulsa «Confirmada». Las que pasan de 24 h sin confirmar salen marcadas en rojo.
4. **El 18 de diciembre** (fecha de confirmación), acepta una a una desde su ficha o todas a la vez con «Aceptar pre-reservas». La familia recibe un email con el plazo de pago (48 h por defecto) y:
   - con **Bizum o transferencia**: tus datos de pago (se rellenan en Comercialización → «Datos para Bizum y transferencia») y una referencia `PN-XXXXXX` para el concepto. Cuando te llegue el dinero, abre la ficha y pulsa «Por Bizum» o «Por transferencia»: queda pagada, se asigna intérprete, se emite la factura y se envía la confirmación. Estas reservas no caducan solas: si alguien no paga, cancélala desde la ficha;
   - con **tarjeta (Stripe)**: un botón para pagar. Si no paga en el plazo, el turno se libera solo.
5. Si no puedes atender una pre-reserva, «Rechazar» la libera, avisa a la familia y programa el borrado de sus datos. «Anular pre-reserva» la cancela sin enviar email (duplicadas, pruebas).

«Descargar todo en CSV» exporta todas las reservas para Excel.

### Avisos en el móvil (desde el panel)

En Comercialización, tarjeta «Tu móvil»:

1. **Acceso directo.** En Android, «Instalar en este móvil». En iPhone, en Safari: Compartir → «Añadir a pantalla de inicio», y abre el panel desde el icono «Pare Noel».
2. **Avisos.** Pulsa «Activar avisos» y acepta el permiso. Llega un aviso de prueba. Desde entonces, cada pre-reserva nueva llega como notificación; al tocarla se abre su ficha. En iPhone solo funciona con el panel abierto desde el icono (iOS 16.4 o posterior).
3. Se puede activar en varios dispositivos. Solo reciben avisos los usuarios con rol de administración. No hace falta configurar nada en el servidor: las claves se generan solas.

### Avisos con ntfy (alternativa)

1. Instala **ntfy** (gratis, Android e iPhone).
2. Pulsa «+» y suscríbete al canal que figura en `NTFY_TOPIC` (servidor por defecto, ntfy.sh). El nombre del canal es lo único que lo protege: no lo compartas.
3. Pon esa misma variable `NTFY_TOPIC` en Hostinger y vuelve a desplegar.

### El panel como app

Abre `https://tu-dominio/admin/comercializacion` en el móvil, entra y elige «Añadir a pantalla de inicio» (Safari: botón Compartir; Chrome: menú ⋮). Se abre a pantalla completa con su icono.

## Alta de una localidad nueva

1. Panel → Calendarios → "Localidades y cobertura": nombre, nombre en valenciano, slug (estable, no se cambia después), códigos postales y zonas excluidas.
2. En la campaña, "Añadir jornada": localidad, fecha comercial y ventana (por defecto 19:00–00:00). Se generan los turnos con las tarifas de la campaña y capacidad 0.
3. En "Gestionar turnos" de esa jornada: marca los turnos, asigna intérpretes (se validan solapes y desplazamientos), fija la capacidad y ábrelos.

Una campaña futura (por ejemplo, Reyes) se crea en "Nueva campaña", nace en borrador y con la venta cerrada.

## Capacidad y cierres

- Capacidad ≤ intérpretes asignados al turno y ≥ reservas comprometidas (pagadas + retenciones activas). El panel rechaza los cambios que no cumplan y explica el motivo.
- Cerrar o bloquear un turno ("Desplazamiento", por ejemplo), una jornada o una localidad corta las retenciones nuevas al momento. Las reservas pagadas se mantienen.
- Si al cerrar quedan sesiones de pago activas: "Expirar sesiones activas". Las que ya se hubieran pagado se conservan y aparecen como pagadas.
- "Cerrar venta online" en la campaña detiene todas las ventas sin tocar reservas.

## Incidencias con reservas

- Panel → Reservas separa pagadas/en revisión, sesiones activas y canceladas.
- **Intérprete no disponible:** asigna el turno a otro intérprete (Gestionar turnos → Asignar a turnos) y después "Reasignar" en la reserva. Si no hay sustituto, "Cancelar y reembolsar".
- **Cancelar y reembolsar:** devuelve el importe en Stripe, emite la factura rectificativa, libera la plaza y avisa por email a la familia.
- **En revisión:** cobro recibido que necesita decisión (importe distinto o pago tardío sin plaza). Acepta si hay intérprete, o cancela con reembolso.
- **Factura completa:** si la familia la pide desde su enlace, aparece en la reserva; "Emitir factura completa (canje)".

## Eventos de Stripe

Endpoint: `/api/stripe/webhook`. Eventos: `checkout.session.completed`, `checkout.session.expired`, `checkout.session.async_payment_succeeded`, `checkout.session.async_payment_failed`, `charge.refunded`. Si el endpoint devuelve 500, Stripe reintenta; el procesamiento es idempotente.

## Alertas

Se guardan en la tabla `alerts` y aparecen en el panel (Calendarios → Alertas abiertas). Las críticas también se envían a `ALERT_EMAIL`.

| Código | Qué significa | Qué hacer |
| --- | --- | --- |
| `payment_needs_review` | Cobro aceptado con discrepancia o sin plaza | Revisar la reserva: aceptar o reembolsar |
| `payment_unknown_booking` / `webhook_without_booking` | Pago sin reserva asociada | Buscar el pago en Stripe y reembolsar |
| `late_payment` | Pago tardío recuperado | Comprobar intérprete y avisar si hace falta |
| `no_interpreter` | Pagada sin intérprete libre | Asignar o reasignar |
| `checkout_create_failed`, `reconcile_failed` | Fallo de red con Stripe | Se reintenta solo; si persiste, revisar estado de Stripe |
| `email_failed` | No salió el email de confirmación | Revisar SMTP; se reintenta al reprocesar |

## Recuperación

- **Webhooks perdidos:** la reconciliación por cron consulta Stripe para todas las retenciones vencidas, y la página de estado de la familia consulta su sesión al abrirla. También puede reenviarse el evento desde el Dashboard de Stripe.
- **Caída a mitad de un evento:** el evento queda registrado sin `processed_at` y se reprocesa en el siguiente reintento de Stripe.
- **Email no enviado:** la bandeja (Panel → Emails) muestra el estado. Corregir SMTP y reprocesar.
- **Copias de seguridad:** activar las de Supabase (PITR si es posible) antes de abrir la venta.

## Noche del 24

Cada intérprete entra en `/agenda` desde el móvil: ve sus visitas por orden, la dirección con enlace a mapas, el teléfono del adulto, el guion (nombres, algo bueno, mensaje) o la indicación de visita secreta, las fotos de la carta y la siguiente parada.

**Regalos: se recogen en mano el mismo 24, sin recogida previa.** La familia elige al reservar dónde los entrega (puerta de casa, portal, calle u otro sitio con indicaciones) y, si quiere, cuántos son.

1. Unos 5 minutos antes de la hora, el intérprete pulsa «WhatsApp: Estoy llegando» en la agenda: abre WhatsApp con el mensaje ya escrito, en el idioma de la reserva, para el móvil del adulto. Si no responde, «Llamar».
2. El adulto sale con la bolsa al punto de entrega sin que lo vean los niños. Papá Noel mete los regalos en su saco y marca «recogidos en mano».
3. Llama al timbre (carta) o entra por donde indique el adulto y deja los regalos bajo el árbol (secreta).

La entrega cabe dentro del turno de 15 minutos. Si el punto es «portal» o «calle», conviene llegar un par de minutos antes.
