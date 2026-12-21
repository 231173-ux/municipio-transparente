import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import Stripe from 'stripe';
import { crearPagos } from '../services/paymentService.js';
import { crearCriptografia } from '../services/receiptCrypto.js';
import { crearPasarelas } from '../services/paymentProviders.js';
import { crearApp } from '../app.js';
import { crearAutenticacion } from '../services/authService.js';
import { agregar, cambiarCantidad, quitar, calcularTotales } from '../../shared/cart.js';

const stripe = new Stripe('sk_test_unitaria');
const secreto = randomUUID();
function entorno() {
  const llamadas = { crear: 0, capturar: 0, reembolsar: 0 };
  const pasarelas = {
    configuracion: { stripe: { disponible: true, webhook: true }, paypal: { disponible: true }, entorno: 'sandbox' },
    crear: async p => { llamadas.crear++; return { id: `p_${p.id}`, url: p.proveedor === 'stripe' ? `https://checkout.stripe.com/c/pay/${p.id}` : `https://www.sandbox.paypal.com/checkoutnow?token=${p.id}` }; },
    verificarEvento: (body, firma) => { try { return stripe.webhooks.constructEvent(body, firma, secreto); } catch { throw Object.assign(new Error('Firma inválida'), { status: 400 }); } },
    capturar: async p => { llamadas.capturar++; return { id: p.pasarelaId, status: 'COMPLETED', purchase_units: [{ payments: { captures: [{ id: 'captura_1', status: 'COMPLETED', amount: { currency_code: 'USD', value: (p.totales.total / 100).toFixed(2) } }] } }] }; },
    cancelar: async () => {},
    reembolsar: async p => { llamadas.reembolsar++; return { status: p.proveedor === 'stripe' ? 'succeeded' : 'COMPLETED' }; },
  };
  const pagos = crearPagos({ pasarelas, cripto: crearCriptografia({}), moneda: 'USD', frontend: 'http://127.0.0.1:5173' });
  return { pagos, pasarelas, llamadas };
}
const carrito = (extra = {}) => ({ proveedor: 'stripe', items: [{ id: 1, cantidad: 2 }, { id: 3, cantidad: 1 }], cupon: '', claveIdempotencia: randomUUID(), ...extra });
function evento(pedido, extra = {}, tipo = 'checkout.session.completed') {
  const body = JSON.stringify({ id: 'evt_unitario', livemode: false, type: tipo, data: { object: { id: `p_${pedido.id}`, metadata: { pedido_id: pedido.id }, payment_status: 'paid', amount_total: pedido.totales.total, currency: 'usd', payment_intent: 'pi_unitario', ...extra } } });
  return [Buffer.from(body), stripe.webhooks.generateTestHeaderString({ payload: body, secret: secreto })];
}

test('carrito puro: cantidades, sin existencias, descuentos, envío e IGV incluido', () => {
  const producto = { id: 1, precioCentimos: 4500, stock: 3 };
  const inicial = [];
  const uno = agregar(inicial, producto, 2);
  assert.deepEqual(inicial, []);
  assert.equal(agregar(uno, producto, 5)[0].cantidad, 3);
  assert.equal(agregar([], { ...producto, stock: 0 }).length, 0);
  assert.equal(cambiarCantidad(uno, 1, 0).length, 0);
  assert.equal(quitar(uno, 1).length, 0);
  assert.equal(calcularTotales([{ precioCentimos: 12500, cantidad: 1 }]).total, 13500);
  assert.equal(calcularTotales([{ precioCentimos: 12500, cantidad: 1 }], ' ais10 ').total, 12250);
  assert.equal(calcularTotales([{ precioCentimos: 10000, cantidad: 1 }], 'bienvenida5').descuento, 500);
  assert.equal(calcularTotales([{ precioCentimos: 15000, cantidad: 1 }]).envio, 0);
  assert.equal(calcularTotales([{ precioCentimos: 18900, cantidad: 1 }]).total, 18900);
  assert.equal(calcularTotales([], '__proto__').cuponValido, false);
  const total = calcularTotales(uno);
  assert.equal(total.base + total.igv, total.total);
});

test('servidor ignora precios manipulados, valida stock y no acepta IDs duplicados', async () => {
  const { pagos } = entorno();
  const { pedido } = await pagos.checkout(carrito({ items: [{ id: 1, cantidad: 1, precioCentimos: 1 }] }));
  assert.equal(pedido.totales.total, 5500);
  await assert.rejects(pagos.checkout(carrito({ items: [{ id: 1, cantidad: 100 }] })), { status: 409 });
  await assert.rejects(pagos.checkout(carrito({ items: [{ id: 1, cantidad: 1 }, { id: 1, cantidad: 1 }] })), { status: 400 });
  await assert.rejects(pagos.checkout(carrito({ items: [{ id: 4, cantidad: 1 }] })), { status: 409 });
  await assert.rejects(pagos.checkout(carrito({ cupon: '__proto__' })), { status: 400 });
});

test('idempotencia de checkout y reservas evitan duplicados y sobreventa', async () => {
  const { pagos, llamadas } = entorno();
  const body = carrito({ items: [{ id: 2, cantidad: 8 }] });
  const primero = await pagos.checkout(body);
  const repetido = await pagos.checkout(body);
  assert.equal(primero.pedido.id, repetido.pedido.id);
  assert.equal(llamadas.crear, 1);
  await assert.rejects(pagos.checkout(carrito({ items: [{ id: 2, cantidad: 1 }] })), { status: 409 });
  await assert.rejects(pagos.checkout({ ...body, cupon: 'AIS10' }), { status: 409 });
  await pagos.cancelar(primero.pedido.id);
  assert.equal(pagos.catalogo().find(p => p.id === 2).stock, 8);
});

test('Stripe confirma solo con evento firmado, importe y moneda correctos; repetición no descuenta dos veces', async () => {
  const { pagos } = entorno();
  const { pedido } = await pagos.checkout(carrito());
  assert.equal(pagos.obtener(pedido.id).estado, 'pendiente');
  assert.throws(() => pagos.comprobante(pedido.id), { status: 409 });
  await assert.rejects(pagos.webhook(Buffer.from('{}'), 'invalida'));
  await assert.rejects(pagos.webhook(...evento(pedido, { amount_total: 1 })), { status: 400 });
  await assert.rejects(pagos.webhook(...evento(pedido, { currency: 'pen' })), { status: 400 });
  await pagos.webhook(...evento(pedido));
  await pagos.webhook(...evento(pedido));
  assert.equal(pagos.obtener(pedido.id).estado, 'pagado');
  assert.equal(pagos.catalogo().find(p => p.id === 1).stock, 18);
  assert.equal(pagos.catalogo().find(p => p.id === 3).stock, 14);
});

test('evento expirado libera la reserva y no confirma órdenes ajenas', async () => {
  const { pagos } = entorno();
  const { pedido } = await pagos.checkout(carrito());
  await assert.rejects(pagos.webhook(...evento(pedido, { id: 'otra_sesion' })), { status: 400 });
  await pagos.webhook(...evento(pedido, {}, 'checkout.session.expired'));
  assert.equal(pagos.obtener(pedido.id).estado, 'cancelado');
  assert.equal(pagos.catalogo().find(p => p.id === 1).stock, 20);
});

test('PayPal exige captura del servidor con orden, importe y moneda coincidentes', async () => {
  const { pagos, pasarelas, llamadas } = entorno();
  const { pedido } = await pagos.checkout(carrito({ proveedor: 'paypal' }));
  const captura = pasarelas.capturar;
  pasarelas.capturar = async p => { const data = await captura(p); data.purchase_units[0].payments.captures[0].amount.value = '0.01'; return data; };
  await assert.rejects(pagos.capturar(pedido.id), { status: 409 });
  assert.equal(pagos.obtener(pedido.id).estado, 'pendiente');
  pasarelas.capturar = captura;
  assert.equal((await pagos.capturar(pedido.id)).estado, 'pagado');
  await pagos.capturar(pedido.id);
  assert.equal(llamadas.capturar, 2);
  assert.equal((await pagos.reembolsar(pedido.id)).estado, 'reembolsado');
  await pagos.reembolsar(pedido.id);
  assert.equal(llamadas.reembolsar, 1);
  assert.equal(pagos.catalogo().find(p => p.id === 1).stock, 20);
});

test('SHA256/RSA detectan comprobante alterado y AES-GCM rechaza datos modificados', async () => {
  const { pagos } = entorno();
  const { pedido } = await pagos.checkout(carrito());
  await pagos.webhook(...evento(pedido));
  const comprobante = pagos.comprobante(pedido.id);
  assert.equal(pagos.verificarComprobante(comprobante), true);
  assert.equal(pagos.verificarComprobante({ ...comprobante, payload: comprobante.payload.replace('pagado', 'cancelado') }), false);
  assert.equal(pagos.verificarComprobante({ ...comprobante, firma: 'AAAA' }), false);
  const cripto = crearCriptografia({});
  const extensa = cripto.firmar({ items: Array.from({ length: 50 }, (_, id) => ({ id, legalBasis: 'Referencia académica '.repeat(45) })) });
  assert.ok(extensa.payload.length > 30000);
  assert.equal(cripto.verificar(extensa), true);
  assert.equal(cripto.verificar({ ...extensa, payload: extensa.payload + ' ' }), false);
  const cifrado = cripto.cifrar({ total: 123 });
  assert.deepEqual(cripto.descifrar(cifrado), { total: 123 });
  assert.throws(() => cripto.descifrar({ ...cifrado, tag: Buffer.alloc(16).toString('base64') }));
});

test('configuración rechaza claves live, URL PayPal externa y retorno remoto sin HTTPS', () => {
  assert.throws(() => crearPasarelas({ STRIPE_SECRET_KEY: 'sk_live_invalida' }));
  assert.throws(() => crearPasarelas({ PAYPAL_BASE_URL: 'https://ajeno.example' }));
  assert.throws(() => crearPagos({ frontend: 'http://ajeno.example' }));
});

test('HTTP: rutas de pagos privadas, cabeceras y rechazo de escrituras cross-site', async t => {
  const { pagos } = entorno();
  const server = crearApp({ pagos, autenticacion: crearAutenticacion({ usuario: 'admin', clave: '1234' }) }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }));
  const base = `http://127.0.0.1:${server.address().port}/api`;
  const sinSesion = await fetch(`${base}/admin/pagos/catalogo`);
  assert.equal(sinSesion.status, 401);
  assert.equal(sinSesion.headers.get('x-content-type-options'), 'nosniff');
  assert.ok(sinSesion.headers.get('content-security-policy'));
  const login = await fetch(`${base}/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ usuario: 'admin', clave: '1234' }) });
  const headers = { Cookie: login.headers.get('set-cookie').split(';')[0], 'Content-Type': 'application/json' };
  assert.equal((await fetch(`${base}/admin/pagos/catalogo`, { headers })).status, 200);
  assert.equal((await fetch(`${base}/admin/pagos/checkout`, { method: 'POST', headers: { ...headers, 'Sec-Fetch-Site': 'cross-site' }, body: '{}' })).status, 403);
  assert.equal((await fetch(`${base}/admin/pagos/checkout`, { method: 'POST', headers, body: '{}' })).status, 400);
});
