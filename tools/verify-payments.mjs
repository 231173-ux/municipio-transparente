// Recorrido local aislado: proveedores de prueba inyectados, sin capturas ni dinero.
import assert from 'node:assert/strict';
import { once } from 'node:events';
import fs from 'node:fs/promises';
import { resolve } from 'node:path';
import { createRequire } from 'node:module';
import { createServer } from 'vite';
import { crearApp } from '../backend/app.js';
import { crearAutenticacion } from '../backend/services/authService.js';
import { crearPagos } from '../backend/services/paymentService.js';
import { crearCriptografia } from '../backend/services/receiptCrypto.js';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
let api, vite, browser;
await fs.mkdir('.test-results', { recursive: true });
const cache = await fs.mkdtemp(resolve('.test-results/payments-vite-'));
let creaciones = 0;
const pasarelas = {
  configuracion: { stripe: { disponible: true, webhook: true }, paypal: { disponible: true }, entorno: 'sandbox' },
  crear: async p => { creaciones++; return { id: `cs_${p.id}`, url: `https://checkout.stripe.com/c/pay/${p.id}` }; },
  cancelar: async () => {}, reembolsar: async () => ({ status: 'succeeded' }),
  verificarEvento: body => JSON.parse(body),
};
const pagos = crearPagos({ pasarelas, cripto: crearCriptografia({}), moneda: 'USD', frontend: 'http://127.0.0.1:5173' });
try {
  const origenes = [];
  api = crearApp({ origenes, pagos, autenticacion: crearAutenticacion({ usuario: 'admin', clave: '1234' }) }).listen(0, '127.0.0.1');
  await once(api, 'listening');
  const apiUrl = `http://127.0.0.1:${api.address().port}/api`;
  vite = await createServer({ cacheDir: cache, server: { host: '127.0.0.1', port: 0 }, define: { 'import.meta.env.VITE_API_URL': JSON.stringify(apiUrl) } });
  await vite.listen();
  const base = `http://127.0.0.1:${vite.httpServer.address().port}`;
  origenes.push(base);
  browser = await chromium.launch({ headless: true, channel: 'msedge' });
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 }, acceptDownloads: true });
  const errores = [];
  page.on('pageerror', error => errores.push(error.message));
  page.on('console', msg => { if (msg.type() === 'error') errores.push(msg.text()); });
  await page.goto(`${base}/admin/pagos`);
  await page.getByLabel('Nombre de usuario').fill('admin');
  await page.getByLabel('Contraseña', { exact: true }).fill('1234');
  await page.getByRole('button', { name: 'Ingresar al panel' }).click();
  await page.getByRole('navigation', { name: 'Administración', exact: true }).getByRole('link', { name: 'Práctica de pagos' }).click();
  const agregar = page.getByRole('button', { name: 'Añadir Cuaderno de formación' });
  await agregar.click(); await agregar.click();
  await page.getByRole('button', { name: 'Añadir Carpeta de trabajo' }).click();
  assert.match(await page.locator('.payments-basket .payments-totals').innerText(), /135[.,]00/);
  await page.getByLabel('Cupón de práctica').fill(' ais10 ');
  assert.match(await page.locator('.payments-basket .payments-totals').innerText(), /122[.,]50/);
  await page.reload();
  await page.getByRole('button', { name: 'Continuar con Stripe' }).waitFor();
  assert.equal(await page.getByLabel('Cantidad de Cuaderno de formación').inputValue(), '2');
  assert.equal(await page.getByLabel('Cupón de práctica').inputValue(), 'AIS10');
  for (const width of [320, 375, 768, 1440]) {
    await page.setViewportSize({ width, height: 1000 });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, `Desbordamiento a ${width}`);
  }
  await page.route('https://checkout.stripe.com/**', route => route.fulfill({ contentType: 'text/html', body: '<p>Entrega al proveedor de prueba</p>' }));
  await page.getByRole('button', { name: 'Continuar con Stripe' }).click();
  await page.waitForURL('https://checkout.stripe.com/**');
  assert.equal(creaciones, 1);
  const pedido = pagos.listar()[0];
  assert.equal(pedido.estado, 'pendiente');
  // El adaptador del test sustituye exclusivamente la validación del proveedor;
  // la firma Stripe real se prueba en backend/tests/payments.test.js.
  await pagos.webhook(Buffer.from(JSON.stringify({ livemode: false, type: 'checkout.session.completed', data: { object: {
    id: `cs_${pedido.id}`, metadata: { pedido_id: pedido.id }, amount_total: pedido.totales.total, currency: 'usd', payment_status: 'paid', payment_intent: 'pi_prueba',
  } } })), 'adaptador-unitario');
  await page.goto(`${base}/admin/pagos?pedido=${pedido.id}&resultado=exito`);
  await page.getByText('Pago verificado por el servidor. Ya puedes descargar el comprobante.').waitFor();
  await page.getByText('Añade un kit para comenzar la práctica.').waitFor();
  const descarga = page.waitForEvent('download');
  await page.getByRole('link', { name: 'Descargar comprobante JSON' }).click();
  assert.match((await descarga).suggestedFilename(), /^comprobante-.*\.json$/);
  await page.getByRole('button', { name: 'Reembolsar prueba', exact: true }).click();
  await page.getByRole('button', { name: 'Confirmar reembolso', exact: true }).click();
  await page.getByText('Estado verificado: Reembolsado.', { exact: true }).waitFor();
  assert.equal(pagos.obtener(pedido.id).estado, 'reembolsado');
  assert.deepEqual(errores, []);
  console.log('Pagos UI: acceso protegido, carrito/cupón persistente, responsive, checkout, confirmación, comprobante y reembolso correctos. Sin capturas ni errores de consola.');
} finally {
  await browser?.close(); await vite?.close();
  if (api) await new Promise(resolve => { api.close(resolve); api.closeAllConnections(); });
  // cache se crea dentro de .test-results con prefijo fijo y absoluto.
  if (cache.startsWith(`${resolve('.test-results')}${process.platform === 'win32' ? '\\' : '/'}`) && cache.includes('payments-vite-')) await fs.rm(cache, { recursive: true, force: true });
}
