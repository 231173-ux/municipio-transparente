// Se ejecuta explícitamente con npm run test:db. No borra datos del usuario.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { once } from 'node:events';
import Stripe from 'stripe';
import { crearPool } from '../database/connection.js';
import { crearRepositorioMySQL } from '../repositories/mysqlPortalRepository.js';
import { crearServicio } from '../services/portalService.js';
import { crearPagosMySQL } from '../services/mysqlPaymentService.js';
import { crearAutenticacionMySQL } from '../services/mysqlAuthService.js';
import { hashearClave } from '../services/passwords.js';
import { crearCriptografia } from '../services/receiptCrypto.js';
import { crearApp } from '../app.js';

const pool = crearPool();
const registrosCreados = [];
const pedidosCreados = new Set();
const usuarioId = randomUUID();
const nombre = `test-${usuarioId.slice(0, 12)}`;
const productoId = 1000000 + Math.floor(Math.random() * 1000000000);
let productoCreado = false;
const cripto = crearCriptografia();
const sdk = new Stripe('sk_test_integracion');
const secreto = 'whsec_integracion_aislada';
let falloCreacion = false;
const llamadas = { crear: 0, reembolso: 0 };
const pasarelas = {
  configuracion: { stripe: { disponible: true, webhook: true }, paypal: { disponible: true }, entorno: 'sandbox' },
  crear: async p => {
    pedidosCreados.add(p.id); llamadas.crear++;
    if (falloCreacion) throw new Error('Timeout de prueba');
    return { id: `cs_${p.id}`, url: p.proveedor === 'stripe' ? `https://checkout.stripe.com/c/pay/${p.id}` : `https://www.sandbox.paypal.com/checkoutnow?token=${p.id}` };
  },
  cancelar: async () => {},
  reembolsar: async p => { llamadas.reembolso++; return { status: p.proveedor === 'stripe' ? 'succeeded' : 'COMPLETED' }; },
  capturar: async p => ({ id: p.pasarelaId, status: 'COMPLETED', purchase_units: [{ payments: { captures: [{ id: `cap_${p.id}`, status: 'COMPLETED', amount: { currency_code: p.moneda, value: (p.totales.total / 100).toFixed(2) } }] } }] }),
  verificarEvento: (body, firma) => sdk.webhooks.constructEvent(body, firma, secreto),
};
const crearMotor = (cx = pool) => crearPagosMySQL(cx, { pasarelas, cripto, moneda: 'USD', frontend: 'http://127.0.0.1:5173' });
const body = (extra = {}) => ({ proveedor: 'stripe', items: [{ id: productoId, cantidad: 1 }], cupon: '', claveIdempotencia: randomUUID(), ...extra });
function evento(pedido, id = `evt_${randomUUID()}`, extra = {}) {
  const payload = JSON.stringify({ id, type: 'checkout.session.completed', livemode: false, data: { object: { id: `cs_${pedido.id}`, metadata: { pedido_id: pedido.id }, payment_status: 'paid', amount_total: pedido.totales.total, currency: pedido.moneda.toLowerCase(), payment_intent: `pi_${pedido.id}`, ...extra } } });
  return [Buffer.from(payload), sdk.webhooks.generateTestHeaderString({ payload, secret: secreto })];
}
after(async () => {
  // Exclusivamente IDs creados por este recorrido; no se vacían tablas ni stock ajeno.
  const repo = crearRepositorioMySQL(pool);
  for (const [tipo, id] of registrosCreados) await repo.eliminar(tipo, id);
  for (const id of pedidosCreados) {
    await pool.execute('DELETE FROM eventos_pago WHERE pedido_id=?', [id]);
    await pool.execute('DELETE FROM pedido_items WHERE pedido_id=?', [id]);
    await pool.execute('DELETE FROM pedidos WHERE id=?', [id]);
  }
  if (productoCreado) await pool.execute('DELETE FROM productos WHERE id=?', [productoId]);
  // Solo el actor sintético y su auditoría de este test; las cuentas reales se conservan.
  await pool.execute('DELETE FROM auditoria WHERE actor_id=?', [usuarioId]);
  await pool.execute('DELETE FROM usuarios WHERE id=?', [usuarioId]);
  await pool.end();
});

test('MySQL: CRUD publicado/borrador y archivos sobreviven a otra conexión', async () => {
  const servicio = crearServicio(crearRepositorioMySQL(pool));
  const pdf = readFileSync(new URL('../assets/documento-1.pdf', import.meta.url));
  const entradas = [
    ['presupuestos', { anio: 2026, publicado: false, categoria: nombre, asignado: 500, ejecutado: 200 }],
    ['obras', { anio: 2026, publicado: false, nombre, categoria: 'Vías', ubicacion: 'Sector de prueba', presupuesto: 1000, avance: 25, estado: 'En ejecución', visual: 'road' }],
    ['contrataciones', { anio: 2026, publicado: false, nombre, codigo: nombre, categoria: 'Bienes', proveedor: 'Proveedor de prueba', monto: 100, estado: 'En convocatoria', fecha: '2026-11-06' }],
    ['documentos', { anio: 2026, publicado: false, titulo: nombre, categoria: 'Prueba', fecha: '2026-11-06', archivo: { nombre: 'prueba.pdf', tipo: 'application/pdf', contenido: pdf.toString('base64') } }],
  ];
  for (const [tipo, entrada] of entradas) {
    const creado = await servicio.guardar(tipo, entrada); registrosCreados.push([tipo, creado.id]);
    await assert.rejects(servicio.obtener(tipo, creado.id, false), { status: 404 });
    await servicio.publicar(tipo, creado.id, { publicado: true });
    const otraConexion = crearPool();
    try {
      const otroServicio = crearServicio(crearRepositorioMySQL(otraConexion));
      assert.equal((await otroServicio.obtener(tipo, creado.id, false)).publicado, true);
      if (tipo === 'documentos') assert.deepEqual((await otroServicio.archivo(creado.id, false)).contenido, pdf);
    } finally { await otraConexion.end(); }
    const editado = { ...entrada, descripcion: 'Registro editado persistente', publicado: false }; delete editado.archivo;
    await servicio.guardar(tipo, editado, creado.id);
    assert.equal((await servicio.obtener(tipo, creado.id, true)).descripcion, editado.descripcion);
  }
  await assert.rejects(servicio.guardar('contrataciones', { ...entradas[2][1], codigo: nombre.toUpperCase() }), { status: 409 });
});

test('MySQL: cookie y sesión persisten tras reconstruir la aplicación y logout las invalida', async () => {
  await pool.execute('INSERT INTO usuarios (id,nombre,password_hash) VALUES (?,?,?)', [usuarioId, nombre, await hashearClave('1234')]);
  async function servidor() {
    const server = crearApp({ repositorio: crearRepositorioMySQL(pool), autenticacion: crearAutenticacionMySQL(pool), pagos: crearMotor() }).listen(0, '127.0.0.1');
    await once(server, 'listening');
    return { server, base: `http://127.0.0.1:${server.address().port}/api` };
  }
  const primero = await servidor();
  let cookie;
  try {
    const respuesta = await fetch(`${primero.base}/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ usuario: nombre, clave: '1234' }) });
    assert.equal(respuesta.status, 200); cookie = respuesta.headers.get('set-cookie').split(';')[0];
  } finally { await new Promise(resolve => { primero.server.close(resolve); primero.server.closeAllConnections(); }); }
  const segundo = await servidor();
  try {
    const headers = { Cookie: cookie, 'Content-Type': 'application/json' };
    assert.equal((await fetch(`${segundo.base}/admin/pagos/catalogo`, { headers })).status, 200);
    assert.equal((await (await fetch(`${segundo.base}/auth/sesion`, { headers })).json()).data.usuario, nombre);
    assert.equal((await fetch(`${segundo.base}/auth/logout`, { method: 'POST', headers, body: '{}' })).status, 204);
    assert.equal((await fetch(`${segundo.base}/admin/pagos/catalogo`, { headers })).status, 401);
    const [[fila]] = await pool.execute('SELECT password_hash FROM usuarios WHERE id=?', [usuarioId]);
    assert.match(fila.password_hash, /^scrypt\$/); assert.notEqual(fila.password_hash, '1234');
  } finally { await new Promise(resolve => { segundo.server.close(resolve); segundo.server.closeAllConnections(); }); }
});

test('MySQL: reserva concurrente impide sobreventa entre motores independientes', async () => {
  await pool.execute('INSERT INTO productos (id,nombre,descripcion,precio_centimos,stock) VALUES (?,?,?,?,?)', [productoId, nombre, 'Producto aislado para integración', 4500, 1]); productoCreado = true;
  const resultados = await Promise.allSettled([crearMotor().checkout(body()), crearMotor().checkout(body())]);
  assert.equal(resultados.filter(r => r.status === 'fulfilled').length, 1);
  assert.equal(resultados.find(r => r.status === 'rejected').reason.status, 409);
  const pedido = resultados.find(r => r.status === 'fulfilled').value.pedido;
  assert.equal((await crearMotor().obtener(pedido.id)).estado, 'pendiente');
  await crearMotor().cancelar(pedido.id);
  const [[p]] = await pool.execute('SELECT stock,reservado FROM productos WHERE id=?', [productoId]);
  assert.equal(p.stock, 1); assert.equal(p.reservado, 0);
});

test('MySQL: idempotencia y eventos repetidos tras reinicio no duplican cobro ni stock', async () => {
  const datos = body();
  const primero = await crearMotor().checkout(datos);
  const llamadasAntes = llamadas.crear;
  const otroPool = crearPool();
  try {
    const segundo = crearMotor(otroPool);
    assert.equal((await segundo.checkout(datos)).pedido.id, primero.pedido.id);
    assert.equal(llamadas.crear, llamadasAntes);
    await assert.rejects(segundo.webhook(...evento(primero.pedido, `evt_${randomUUID()}`, { amount_total: 1 })), { status: 400 });
    const idEvento = `evt_${randomUUID()}`;
    await segundo.webhook(...evento(primero.pedido, idEvento));
    await crearMotor().webhook(...evento(primero.pedido, idEvento));
    await crearMotor().webhook(...evento(primero.pedido));
    assert.equal((await crearMotor().obtener(primero.pedido.id)).estado, 'pagado');
    const [[p]] = await pool.execute('SELECT stock,reservado FROM productos WHERE id=?', [productoId]);
    assert.equal(p.stock, 0); assert.equal(p.reservado, 0);
    const comprobante = await segundo.comprobante(primero.pedido.id);
    assert.equal(crearMotor().verificarComprobante(comprobante), true);
    const reembolsos = llamadas.reembolso;
    await segundo.reembolsar(primero.pedido.id); await crearMotor().reembolsar(primero.pedido.id);
    assert.equal(llamadas.reembolso, reembolsos + 1);
  } finally { await otroPool.end(); }
});

test('MySQL: timeout conserva orden/reserva y reintento recupera la misma orden tras reinicio', async () => {
  const datos = body(); falloCreacion = true;
  try { await assert.rejects(crearMotor().checkout(datos), { status: 502 }); } finally { falloCreacion = false; }
  const [[antes]] = await pool.execute('SELECT id FROM pedidos WHERE clave_idempotencia=?', [datos.claveIdempotencia]);
  assert.ok(antes.id);
  await assert.rejects(crearMotor().cancelar(antes.id), { status: 409 });
  const recuperado = await crearMotor().checkout(datos);
  assert.equal(recuperado.pedido.id, antes.id);
  await crearMotor().cancelar(antes.id);
  const [[p]] = await pool.execute('SELECT stock,reservado FROM productos WHERE id=?', [productoId]);
  assert.equal(p.stock, 1); assert.equal(p.reservado, 0);
});

test('MySQL: captura PayPal y reembolso son durables e idempotentes', async () => {
  const { pedido } = await crearMotor().checkout(body({ proveedor: 'paypal' }));
  await crearMotor().capturar(pedido.id);
  assert.equal((await crearMotor().obtener(pedido.id)).estado, 'pagado');
  await crearMotor().capturar(pedido.id);
  const [[p]] = await pool.execute('SELECT stock,reservado FROM productos WHERE id=?', [productoId]);
  assert.equal(p.stock, 0); assert.equal(p.reservado, 0);
  await crearMotor().reembolsar(pedido.id);
  assert.equal((await crearMotor().obtener(pedido.id)).estado, 'reembolsado');
});
