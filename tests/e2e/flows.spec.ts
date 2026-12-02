import { test, expect, type Page } from '@playwright/test';
import path from 'node:path';
import fs from 'node:fs';
import { Client } from 'pg';

/** Cambia el modo de la campaña directamente en la base de datos del servidor de pruebas. */
async function setMode(mode: 'request' | 'direct') {
  const c = new Client({ connectionString: process.env.E2E_DATABASE_URL || 'postgres://postgres@127.0.0.1:5432/pnc_dev' });
  await c.connect();
  await c.query(mode === 'direct' ? "update campaigns set booking_mode='direct', payment_method='stripe'" : "update campaigns set booking_mode='request', payment_method='manual'");
  await c.end();
}

async function staffLogin(page: Page, email = 'admin@papanoel.test', next = '/admin') {
  await page.goto(`/admin/login?next=${encodeURIComponent(next)}`);
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Contraseña').fill(process.env.SEED_STAFF_PASSWORD || 'navidad-2026-local');
  await page.getByRole('button', { name: 'Entrar' }).click();
}

const SHOTS = process.env.E2E_SHOTS_DIR || 'test-results/capturas';
fs.mkdirSync(SHOTS, { recursive: true });
async function shot(page: Page, name: string, fullPage = false) {
  if (fullPage) {
    // carga las imágenes diferidas antes de la captura completa
    await page.evaluate(async () => {
      for (let y = 0; y < document.body.scrollHeight; y += 600) {
        window.scrollTo(0, y);
        await new Promise((r) => setTimeout(r, 60));
      }
      window.scrollTo(0, 0);
    });
    await page.waitForLoadState('networkidle');
    await page.addStyleTag({ content: '.site-header{position:static!important}.sticky-cta{display:none!important}' });
  }
  await page.screenshot({ path: path.join(SHOTS, `${name}.png`), fullPage });
}
const fixture = (f: string) => path.join(__dirname, 'fixtures', f);

async function pickLocality(page: Page, name: string) {
  await page.getByRole('button', { name, exact: true }).click();
  await expect(page.locator('.slot').first()).toBeVisible();
}

async function pickSlot(page: Page, time: string) {
  const btn = page.locator(`.slot[data-slot-time="${time}"]`);
  await expect(btn).toHaveAttribute('data-state', 'available');
  await btn.click();
  await expect(btn).toHaveAttribute('aria-pressed', 'true');
}

async function fillDetails(page: Page, cp: string, lang: 'es' | 'ca') {
  const L = lang === 'es'
    ? { name: 'Nombre y apellidos', email: 'Email', phone: 'Móvil', street: 'Calle', num: 'Número', floor: 'Portal, piso y puerta', cp: 'Código postal', cont: 'Continuar', ack: /Confirmo que el domicilio/ }
    : { name: 'Nom i cognoms', email: 'Correu electrònic', phone: 'Mòbil', street: 'Carrer', num: 'Número', floor: 'Portal, pis i porta', cp: 'Codi postal', cont: 'Continuar', ack: /Confirme que el domicili/ };
  await page.getByLabel(L.name).fill('Laura Martí');
  await page.getByLabel(L.email, { exact: true }).fill('laura@example.com');
  await page.getByLabel(L.phone).fill('611 222 333');
  await page.getByLabel(L.street, { exact: true }).fill('Carrer de la Mar');
  await page.getByLabel(L.num, { exact: true }).fill('7');
  await page.getByLabel(L.floor).fill('3º B');
  await page.getByLabel(L.cp).fill(cp);
  await page.getByLabel(L.ack).check();
  await page.getByRole('button', { name: L.cont }).click();
}

async function payInSimulatedCheckout(page: Page) {
  await page.waitForURL(/\/dev\/checkout\//);
  await shot(page, 'checkout-prueba');
  await page.getByRole('button', { name: 'Pagar con tarjeta de prueba' }).click();
  await page.waitForURL(/\/reserva\/.+pago=ok/);
}

test.describe('landing', () => {
  for (const lang of ['es', 'ca'] as const) {
    test(`portada ${lang} en móvil @android`, async ({ page }, info) => {
      await page.goto(`/${lang}`);
      await expect(page.locator('html')).toHaveAttribute('lang', lang === 'es' ? 'es-ES' : 'ca-ES-valencia');
      await expect(page.locator('link[rel="alternate"][hreflang="ca-ES"]')).toHaveAttribute('href', /\/ca$/);
      await expect(page.locator('link[rel="alternate"][hreflang="es-ES"]')).toHaveAttribute('href', /\/es$/);
      await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', new RegExp(`/${lang}$`));
      const title = lang === 'es' ? '¿Y si esta Nochebuena Papá Noel llamara a vuestra puerta?' : 'I si esta Nit de Nadal el Pare Noel tocara a la vostra porta?';
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(title);
      // El botón de reserva está a la vista desde el primer vistazo (portada o barra fija)
      const cta = lang === 'es' ? 'Ver horarios' : 'Vore els horaris';
      // La portada o la barra fija (que aparece cuando la portada no cabe) muestran el botón sin desplazarse.
      await expect
        .poll(async () => {
          for (const l of await page.getByRole('link', { name: cta }).all()) {
            const box = await l.boundingBox();
            const vp = page.viewportSize()!;
            if (box && (await l.isVisible()) && box.y >= 0 && box.y + box.height <= vp.height) return true;
          }
          return false;
        })
        .toBe(true);
      await expect(page.getByRole('navigation', { name: 'Idioma' })).toContainText('Castellano');
      await expect(page.getByRole('navigation', { name: 'Idioma' })).toContainText('Valencià');
      await shot(page, `landing-${lang}-${info.project.name}`);
      await shot(page, `landing-${lang}-${info.project.name}-completa`, true);
    });
  }
  for (const lang of ['es', 'ca'] as const) {
    test(`portada ${lang} en escritorio @desktop`, async ({ page }, info) => {
      await page.goto(`/${lang}`);
      await expect(page.locator('.mode')).toHaveCount(2);
      await shot(page, `landing-${lang}-${info.project.name}`);
      await shot(page, `landing-${lang}-${info.project.name}-completa`, true);
    });
  }

  test('portada en móvil (iPhone)', async ({ page }) => {
    await page.goto('/es');
    await shot(page, 'landing-es-movil-iphone');
    await page.goto('/ca');
    await shot(page, 'landing-ca-movil-iphone');
  });
});

test('pre-reserva de la carta en móvil: sin cobro, aviso de 24 h, aceptación, pago por Bizum, email y factura PDF', async ({ page }) => {
  await setMode('request');
  await page.goto('/es');
  await page.getByRole('link', { name: 'Ver horarios' }).filter({ visible: true }).first().click();
  await expect(page).toHaveURL(/\/es\/reservar/);
  await pickLocality(page, 'Puçol');
  await shot(page, 'calendario-pucol-es', true);
  await pickSlot(page, '19:15');
  await expect(page.locator('.selected-bar')).toContainText('59,95');
  await page.getByRole('button', { name: 'Continuar' }).click();

  await page.getByLabel('La visita de la carta').check();
  await page.getByRole('button', { name: 'Continuar' }).click();
  await fillDetails(page, '46530', 'es');

  await page.getByLabel('Nombre de pila de los niños').fill('Pau, Aina');
  await page.getByLabel('Algo bueno que hayan hecho este año (opcional)').fill('Pau ha ayudado a su hermana con los deberes');
  await page.getByLabel('Mensaje o carta escrita').fill('Querido Papá Noel: este año queremos un puzle.');
  // "Hacer foto": el input con capture="environment" abre la cámara en el móvil
  await expect(page.getByTestId('letter-camera')).toHaveAttribute('capture', 'environment');
  await page.getByTestId('letter-camera').setInputFiles(fixture('carta.jpg'));
  await expect(page.locator('.thumbs img')).toHaveCount(1);
  // Sustituir y eliminar antes de pagar
  page.once('filechooser', (fc) => fc.setFiles(fixture('carta-2.png')));
  await page.getByRole('button', { name: 'Sustituir' }).click();
  await expect(page.locator('.thumbs img')).toHaveCount(1);
  await page.getByRole('button', { name: 'Eliminar' }).click();
  await expect(page.locator('.thumbs img')).toHaveCount(0);
  await page.getByTestId('letter-file').setInputFiles(fixture('carta.jpg'));
  await expect(page.locator('.thumbs img')).toHaveCount(1);
  await shot(page, 'carta-subida-es', true);
  await expect(page.getByLabel('En la puerta de casa')).toBeChecked();
  await page.getByLabel('En el portal del edificio').check();
  await page.getByLabel('Número aproximado de regalos (opcional)').fill('3');
  await page.getByLabel(/Prepararé los regalos/).check();
  await page.getByLabel(/Una persona adulta estará/).check();
  await page.getByRole('button', { name: 'Continuar' }).click();

  await expect(page.getByTestId('review-total')).toHaveText('59,95 €');
  await expect(page.getByRole('row', { name: /Entrega de regalos/ })).toContainText('En el portal del edificio · 3');
  await expect(page.getByText('Base 49,55 € + IVA (21 %) 10,40 €')).toBeVisible();
  await page.getByLabel(/He leído y acepto/).check();
  await expect(page.getByText(/En menos de 24 horas recibirás un WhatsApp o un email confirmando tu pre-reserva/)).toBeVisible();
  await shot(page, 'revision-es', true);
  await page.getByRole('button', { name: 'Enviar pre-reserva' }).click();
  await expect(page).toHaveURL(/\/es\/reserva\//);
  await expect(page.getByRole('heading', { name: 'Pre-reserva hecha' })).toBeVisible();
  await expect(page.getByText(/no te hemos cobrado nada/)).toBeVisible();
  await shot(page, 'prereserva-recibida-es', true);
  const familyUrl = page.url();

  // Otra familia ve el turno ocupado
  const other = await page.context().newPage();
  await other.goto('/es/reservar?l=pucol');
  await expect(other.locator('.slot[data-slot-time="19:15"]')).toHaveAttribute('data-state', 'full');
  await other.close();

  // Panel de comercialización: aparece, se confirma a la familia, se acepta y se registra el Bizum
  const admin = await page.context().newPage();
  await staffLogin(admin, 'admin@papanoel.test', '/admin/comercializacion');
  await expect(admin.getByRole('heading', { name: /Comercialización/ })).toBeVisible();
  await expect(admin.getByRole('heading', { name: 'Tu móvil' })).toBeVisible();
  await expect(admin.getByRole('button', { name: 'Activar avisos' })).toBeVisible();
  await expect(admin.locator('link[rel="manifest"]')).toHaveAttribute('href', '/panel/manifest.webmanifest');
  await expect(admin.locator('.kpi', { hasText: 'Turnos ocupados' })).toContainText('1 de');
  const fila = admin.locator('tr', { hasText: 'Laura Martí' });
  await expect(fila).toContainText('sin confirmar');
  await expect(fila.getByRole('link', { name: 'WhatsApp' })).toHaveAttribute('href', /wa\.me\/34611222333\?text=.*pre-reserva/);
  await shot(admin, 'panel-comercializacion', true);
  await fila.getByRole('button', { name: 'Confirmada' }).click();
  await expect(admin.locator('tr', { hasText: 'Laura Martí' })).toContainText('confirmada a la familia');
  await admin.locator('tr', { hasText: 'Laura Martí' }).getByRole('link', { name: 'Abrir' }).click();
  await admin.getByRole('button', { name: 'Aceptar visita y pedir el pago' }).click();
  await expect(admin.getByText(/Plazo de pago hasta/)).toBeVisible();
  await admin.getByRole('button', { name: 'Por Bizum' }).click();
  await expect(admin.getByText('Pagada por Bizum.')).toBeVisible();
  await admin.close();

  await page.goto(familyUrl);
  await expect(page.getByRole('heading', { name: /Reserva confirmada/ })).toBeVisible({ timeout: 15_000 });
  await shot(page, 'confirmacion-es', true);
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('link', { name: /Descargar factura/ }).click()]);
  const file = path.join(SHOTS, 'factura-carta.pdf');
  await download.saveAs(file);
  expect(fs.readFileSync(file).subarray(0, 5).toString()).toBe('%PDF-');
});

test('pre-reserva con la primera respuesta perdida: se reintenta sola, no duplica y muestra «Pre-reserva hecha»', async ({ page }) => {
  await setMode('request');
  // El servidor guarda la pre-reserva, pero el navegador recibe un error (como un corte del proxy).
  let posts = 0;
  await page.route('**/api/bookings', async (route) => {
    if (route.request().method() !== 'POST') return route.continue();
    posts++;
    if (posts === 1) {
      await route.fetch();
      return route.fulfill({ status: 502, contentType: 'text/html', body: '<html><body>Bad gateway</body></html>' });
    }
    return route.continue();
  });
  await page.goto('/es/reservar?l=massamagrell');
  await pickSlot(page, '21:30');
  await page.getByRole('button', { name: 'Continuar' }).click();
  await page.getByLabel('La visita secreta').check();
  await page.getByRole('button', { name: 'Continuar' }).click();
  await fillDetails(page, '46130', 'es');
  await page.getByLabel(/Prepararé los regalos/).check();
  await page.getByLabel(/Una persona adulta estará/).check();
  await page.getByLabel(/Acordaré el acceso/).check();
  await page.getByRole('button', { name: 'Continuar' }).click();
  await page.getByLabel(/He leído y acepto/).check();
  await page.getByRole('button', { name: 'Enviar pre-reserva' }).click();
  await expect(page.getByRole('heading', { name: 'Pre-reserva hecha' })).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText(/En menos de 24 horas recibirás un WhatsApp o un email/)).toBeVisible();
  expect(posts).toBe(2);
  const c = new Client({ connectionString: process.env.E2E_DATABASE_URL || 'postgres://postgres@127.0.0.1:5432/pnc_dev' });
  await c.connect();
  const r = await c.query(
    `select count(*)::int as n from bookings b join slots s on s.id=b.slot_id join service_days d on d.id=s.service_day_id
       join localities l on l.id=d.locality_id where l.slug='massamagrell' and to_char(s.starts_at at time zone 'Europe/Madrid','HH24:MI')='21:30'`,
  );
  const mails = await c.query("select count(*)::int as n from email_outbox where kind='request_received'");
  await c.end();
  expect(r.rows[0].n).toBe(1);
  expect(mails.rows[0].n).toBeGreaterThanOrEqual(1);
});

test('visita secreta empezada en valenciano: cambio de idioma con turno seleccionado y pago', async ({ page }) => {
  await setMode('direct');
  await page.goto('/ca/reservar?l=museros');
  await expect(page.getByRole('heading', { name: 'Horaris' })).toBeVisible();
  await pickSlot(page, '22:30');
  const priceCa = await page.locator('.selected-bar small').innerText();
  expect(priceCa).toContain('82,45');
  await expect(page.getByText('IVA inclòs').first()).toBeVisible();

  await page.getByRole('navigation', { name: 'Idioma' }).getByRole('link', { name: 'Castellano' }).click();
  await expect(page).toHaveURL(/\/es\/reservar\?l=museros&t=/);
  await expect(page.locator('html')).toHaveAttribute('lang', 'es-ES');
  await expect(page.locator('.slot[data-slot-time="22:30"]')).toHaveAttribute('aria-pressed', 'true');
  expect(await page.locator('.selected-bar small').innerText()).toContain('82,45');
  await page.getByRole('button', { name: 'Continuar' }).click();

  await page.getByLabel('La visita secreta').check();
  await page.getByRole('button', { name: 'Continuar' }).click();
  await fillDetails(page, '46136', 'es');
  await expect(page.getByText('En la visita secreta no hace falta carta ni nombres')).toBeVisible();
  await expect(page.getByLabel('Nombre de pila de los niños')).toHaveCount(0);
  await page.getByLabel(/Prepararé los regalos/).check();
  await page.getByLabel(/Una persona adulta estará/).check();
  await page.getByLabel(/Acordaré el acceso/).check();
  await page.getByLabel('Preferimos que no traiga caramelos.').check();
  await page.getByRole('button', { name: 'Continuar' }).click();

  // vuelta al valenciano en la revisión: se mantiene todo
  await expect(page.getByRole('heading', { name: 'Revisar' })).toBeVisible();
  await page.getByRole('navigation', { name: 'Idioma' }).getByRole('link', { name: 'Valencià' }).click();
  await expect(page).toHaveURL(/\/ca\/reservar\?.*paso=review/);
  await expect(page.getByRole('heading', { name: 'Revisar' })).toBeVisible();
  await expect(page.getByTestId('review-total')).toHaveText('82,45 €');
  await page.getByLabel(/He llegit i accepte/).check();
  await shot(page, 'revision-secreta-ca', true);
  await page.getByRole('button', { name: /Reservar i pagar/ }).click();
  await payInSimulatedCheckout(page);
  await expect(page).toHaveURL(/\/ca\/reserva\//);
  await expect(page.getByRole('heading', { name: /Reserva confirmada/ })).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText('La visita secreta')).toBeVisible();
  await shot(page, 'confirmacion-ca', true);
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('link', { name: /Descarregar factura/ }).click()]);
  expect((await download.path()) && fs.readFileSync((await download.path())!).subarray(0, 5).toString()).toBe('%PDF-');
});

test('volver de Checkout sin pagar: el turno sigue guardado y se puede retomar el pago', async ({ page }) => {
  await setMode('direct');
  await page.goto('/es/reservar?l=rafelbunyol');
  await pickSlot(page, '20:45');
  await page.getByRole('button', { name: 'Continuar' }).click();
  await page.getByLabel('La visita secreta').check();
  await page.getByRole('button', { name: 'Continuar' }).click();
  await fillDetails(page, '46138', 'es');
  await page.getByLabel(/Prepararé los regalos/).check();
  await page.getByLabel(/Una persona adulta estará/).check();
  await page.getByLabel(/Acordaré el acceso/).check();
  await page.getByRole('button', { name: 'Continuar' }).click();
  await page.getByLabel(/He leído y acepto/).check();
  await page.getByRole('button', { name: /Reservar y pagar/ }).click();
  await page.waitForURL(/\/dev\/checkout\//);
  await page.getByRole('button', { name: 'Simular tarjeta rechazada' }).click();
  await expect(page.locator('.notice-error')).toContainText('Tarjeta rechazada');
  await page.getByRole('button', { name: 'Volver sin pagar' }).click();
  await page.waitForURL(/pago=cancelado/);
  await expect(page.getByRole('heading', { name: 'Pago no completado' })).toBeVisible();
  await shot(page, 'pago-cancelado-es');
  // otra familia ve el turno "en proceso de reserva"
  const other = await page.context().browser()!.newPage();
  await other.goto('http://localhost:3000/es/reservar?l=rafelbunyol');
  await expect(other.locator('.slot[data-slot-time="20:45"]')).toHaveAttribute('data-state', 'held');
  await expect(other.locator('.slot[data-slot-time="20:45"]')).toContainText('En proceso de reserva');
  await other.close();
  await page.getByRole('button', { name: 'Volver al pago' }).click();
  await payInSimulatedCheckout(page);
  await expect(page.getByRole('heading', { name: /Reserva confirmada/ })).toBeVisible({ timeout: 15_000 });
});

test('panel: cierre administrativo de un turno, agenda del intérprete y emails', async ({ page }) => {
  await setMode('request');
  await page.goto('/admin/login');
  await page.getByLabel('Email').fill('admin@papanoel.test');
  await page.getByLabel('Contraseña').fill(process.env.SEED_STAFF_PASSWORD || 'navidad-2026-local');
  await page.getByRole('button', { name: 'Entrar' }).click();
  await expect(page.getByRole('heading', { name: 'Campañas y calendarios' })).toBeVisible();
  await shot(page, 'panel-calendarios', true);
  const row = page.locator('tr', { hasText: 'El Puig de Santa Maria' }).first();
  await row.getByRole('link', { name: 'Gestionar turnos' }).click();
  await page.getByRole('checkbox', { name: 'Turno 21:00' }).check();
  await page.getByRole('button', { name: 'Cerrar', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('Turnos actualizados');
  await shot(page, 'panel-jornada', true);

  const pub = await page.context().newPage();
  await pub.goto('/es/reservar?l=el-puig');
  await expect(pub.locator('.slot[data-slot-time="21:00"]')).toHaveAttribute('data-state', 'closed');
  await expect(pub.locator('.slot[data-slot-time="21:00"]')).toContainText('Cerrado');
  await pub.close();

  await page.getByRole('link', { name: 'Emails' }).click();
  await expect(page.locator('tbody tr').first()).toContainText('Reserva confirmada');
  await page.locator('tbody tr a').first().click();
  await expect(page.frameLocator('iframe').getByText('Siguientes pasos').or(page.frameLocator('iframe').getByText('Passos següents'))).toBeVisible();
  await shot(page, 'panel-email', true);
  await page.getByRole('button', { name: 'Salir' }).click();

  // Intérprete de Puçol: solo ve su visita (la de la carta) con la carta
  await page.goto('/admin/login');
  await page.getByLabel('Email').fill('interprete.pucol@papanoel.test');
  await page.getByLabel('Contraseña').fill(process.env.SEED_STAFF_PASSWORD || 'navidad-2026-local');
  await page.getByRole('button', { name: 'Entrar' }).click();
  await expect(page).toHaveURL(/\/agenda/);
  await expect(page.getByTestId('visit')).toHaveCount(1);
  await expect(page.getByTestId('visit')).toContainText('Pau, Aina');
  await expect(page.getByTestId('visit')).toContainText('Recoger en mano: Portal del edificio');
  await expect(page.getByRole('link', { name: /WhatsApp/ })).toHaveAttribute('href', /^https:\/\/wa\.me\/34611222333\?text=Hola%2C%20Laura\.%20Pap/);
  await expect(page.locator('.letter-imgs img')).toHaveCount(1);
  await page.getByLabel('Regalos').selectOption('received');
  await page.getByRole('button', { name: 'Guardar' }).click();
  await expect(page.getByRole('status')).toContainText('Visita actualizada');
  await shot(page, 'agenda-interprete', true);
  // y no puede entrar en el panel de gestión
  await page.goto('/admin/reservas');
  await expect(page).toHaveURL(/\/agenda/);
});
