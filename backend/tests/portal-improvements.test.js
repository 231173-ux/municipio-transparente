import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { renderPage } from '../routes/publicPages.js';
import { pageMetadata, portalRoute, usesPublicationData } from '../../shared/portalPages.js';
import { createPublicMetrics } from '../services/publicMetrics.js';
import { metricSection } from '../../shared/publicMetrics.js';
import { paymentFunnel } from '../services/paymentFunnel.js';
import { findServices, citizenDestination } from '../../src/data/citizenServices.js';

const origin = 'https://portal.example';
const template = readFileSync(new URL('../../index.html', import.meta.url), 'utf8');

test('El buscador interpreta acciones ciudadanas y el acceso solo vuelve a rutas de la cuenta', () => {
  for (const [query, path] of [
    ['¿Cómo pagar el impuesto predial?', '/mi-cuenta/obligaciones'],
    ['mis trámites', '/mi-cuenta/tramites'],
    ['descargar constancia', '/mi-cuenta/pagos'],
    ['solicitar información pública','/acceso-informacion'],
  ]) assert.equal(findServices(query)[0].to, path);
  assert.equal(citizenDestination('/mi-cuenta/pagos'), '/mi-cuenta/pagos');
  for (const path of [null, '//externo.example', '/admin', '/mi-cuenta/../admin', '/login']) {
    assert.equal(citizenDestination(path), '/mi-cuenta');
  }
  assert.equal(usesPublicationData('/servicios/'), false);
  assert.equal(usesPublicationData('/obras/1'), true);
});

test('Los metadatos se generan solo con fichas públicas y admiten caracteres especiales', () => {
  const route = portalRoute('/transparencia/obras/1/');
  const record = { nombre: 'Calle A & B', descripcion: '</script><img src=x>', publicado: true };
  const html = renderPage(template, pageMetadata(route, record, origin), origin);
  assert.ok(html.includes('rel="canonical" href="https://portal.example/obras/1"'));
  assert.ok(html.includes('Calle A &amp; B'));
  assert.ok(!html.includes('<img src=x>'));
  assert.equal(html.match(/<title>/g).length, 1);
  const hidden = pageMetadata(route, { ...record, publicado: false }, origin);
  assert.equal(hidden.missing, true);
  assert.ok(!renderPage(template, hidden, origin).includes('Calle A'));
  for (const path of ['/admin', '/mi-cuenta/pagos', '/login', '/buscar', '/no-existe']) {
    const output = renderPage(template, pageMetadata(portalRoute(path), null, origin), origin);
    assert.ok(output.includes('noindex') && !output.includes('canonical'));
  }
});

test('Los indicadores usan totales ponderados y separan pendientes de operaciones cerradas', () => {
  const result = paymentFunnel([
    { provider: 'STRIPE', orders: '9', sessions: 8, confirmed: 4, pending: 2, closed: 3 },
    { provider: 'PAYPAL', orders: 1, sessions: 1, confirmed: 1, pending: 0, closed: 0 },
  ]);
  assert.equal(result.completionRate, 50);
  assert.equal(result.approvalRate, 55.56);
  assert.equal(result.startRate, 90);
  assert.equal(result.closed, 3);
  assert.equal(paymentFunnel([]).completionRate, null);
});

test('Las estadísticas rechazan datos adicionales, rutas privadas y eventos sin autorización', async () => {
  const calls = [];
  const metrics = createPublicMetrics({ execute: async (_, params) => calls.push(params) });
  const base = { section: '/obras', event: 'page_view', consent: true };
  assert.equal(metricSection('/transparencia/obras/1'), '/obras');
  assert.equal(metricSection('/mi-cuenta/pagos'), null);
  for (const extra of [{ consent: false }, { query: 'texto' }, { section: '/admin' }, { event: 'pago' }]) {
    await assert.rejects(metrics.count({ ...base, ...extra }), { status: 400 });
  }
  await assert.rejects(metrics.report({ permisos: [] }, {}), { status: 403 });
  await metrics.count(base);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].length, 3);
  assert.deepEqual(calls[0].slice(1), ['/obras', 'page_view']);
});
