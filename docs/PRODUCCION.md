# Pendiente antes de abrir la venta real

La venta real está desactivada (`LIVE_PAYMENTS_ENABLED=false`). Estos puntos los tiene que validar el titular; ninguno se ha rellenado con datos inventados.

## Emisor y factura

- [ ] NIF de Praetoria Tecnológica S.L.
- [ ] Domicilio fiscal completo y formato oficial. El BORME (acto 447155) publica "C/ Pintor Francisco Ribalta, n.º 4 bis, NO A (Puig)": faltan código postal y municipio tal como figuren en la documentación de la sociedad.
- [ ] Email y teléfono de atención (aparecen en la web, la factura y los textos legales).
- [ ] Tratamiento fiscal: confirmar IVA del 21 % (hipótesis de pruebas) y si procede alguna mención en factura.
- [ ] Idoneidad del alta de la sociedad (epígrafe/actividad) para este servicio.
- [ ] Revisar la factura de muestra (`docs/capturas/factura-muestra.jpg`): numeración, fechas, concepto, desglose, cobro anticipado y rectificativa.
- [ ] Marcar "validado" en Panel → Emisor y producción.

## Imágenes

- [ ] Archivar la autorización o licencia de la foto nocturna del Monasterio del Puig que se usa en la portada (la foto diurna anterior, con derechos pagados, ya no se usa).

## Textos legales

- [ ] Aviso legal, privacidad, contratación y cookies (borradores en `/es/legal/*` y `/ca/legal/*`).
- [ ] Política de cancelación y devoluciones: plazos, gastos, forma.
- [ ] Aplicación de la excepción al desistimiento del art. 103.l) TRLGDCU.
- [ ] Plazos de conservación de cartas y reservas (por defecto 7 días para no pagadas; sin definir para visitas realizadas).
- [ ] Encargados de tratamiento (Stripe, alojamiento, Supabase, proveedor de email).

## Operación

- [x] Tarifas: base 59,95 / 64,95 / 82,45 € + 21 % IVA = 72,54 / 78,59 / 99,76 € (dic 2026).

- [ ] Personal real dado de alta, turnos cubiertos y capacidad aprobada por localidad.
- [ ] Revisar márgenes de desplazamiento entre pueblos y bloquear los turnos que hagan falta.
- [ ] Cobertura: códigos postales y zonas excluidas de cada municipio.
- [ ] Procedimiento de entrega previa de regalos (dónde y cuándo) para el email de coordinación.

## Infraestructura

- [ ] Proyecto Supabase de producción (UE), migraciones aplicadas, bucket `letters` privado, copias de seguridad.
- [ ] Dominio definitivo y `APP_URL`.
- [ ] Email transaccional con dominio verificado (SPF/DKIM), `EMAIL_TRANSPORT=smtp`, prueba de entrega real.
- [ ] Cuenta de Stripe de la sociedad verificada, `PAYMENTS_MODE=stripe`, webhook de producción y su secreto.
- [ ] Cron de `/api/cron/reconcile` cada minuto con `CRON_SECRET`.
- [ ] `ALERT_EMAIL` con un buzón que alguien vigile la noche del 24.
- [ ] Prueba completa en staging con claves `sk_test_` reales de Stripe (en este PR se ha probado con la pasarela simulada, que reproduce el contrato y la firma del webhook).
- [ ] Rotar `SEED_STAFF_PASSWORD` y no ejecutar la semilla de prueba en producción.

## Activación

1. Completar lo anterior.
2. `LIVE_PAYMENTS_ENABLED=true` y clave `sk_live_` en producción.
3. Panel → campaña "activa" → "Abrir venta online" (el panel lo impide si faltan datos del emisor).
