import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { crearPool } from '../database/connection.js';
import { crearAplicacionPersistente } from '../database/application.js';
import { hashearClave } from '../services/passwords.js';
import { crearCriptografia } from '../services/receiptCrypto.js';
import { crearServicioMunicipal } from '../services/municipalService.js';

const pool = crearPool();
const ids = Object.fromEntries(['a','b','admin','reviewer','gestor','taxA','taxB','concept'].map(k => [k, randomUUID()]));
const debts = Array.from({ length: 8 }, () => randomUUID());
const records = []; const cases = []; const extraConcepts = [];
let api, server, appPool;
const cookies = {};
const userNames = {};
async function request(path, who, body, extra = {}) {
  return fetch(`${api}${path}`, { ...extra, method: extra.method || (body === undefined ? 'GET' : 'POST'), headers: { ...(who ? { Cookie: cookies[who] } : {}), ...(body === undefined ? {} : { 'Content-Type': 'application/json' }), ...extra.headers }, body: body === undefined ? undefined : JSON.stringify(body) });
}
async function data(path, who, body, extra) {
  const r = await request(path, who, body, extra); const payload = await r.json();
  assert.ok(r.ok, `${path}: HTTP ${r.status} ${JSON.stringify(payload)}`); return payload.data;
}
const nuevaOrden = (who, debt, key = randomUUID(), extra = {}) => data('/api/v1/payment-orders', who, { obligationIds: [debt], paymentChannel: 'DEMO', ...extra }, { headers: { 'Idempotency-Key': key } });
before(async () => {
  const hash = await hashearClave('Municipal2026!');
  for (const [key, role] of [['a','ciudadano'],['b','ciudadano'],['admin','administrador'],['reviewer','publicador'],['gestor','gestor_transparencia']]) {
    userNames[key] = `it-${ids[key].slice(0, 12)}`;
    await pool.execute('INSERT INTO usuarios (id,nombre,password_hash,rol) VALUES (?,?,?,?)', [ids[key], userNames[key], hash, role]);
  }
  for (const key of ['A','B']) {
    await pool.execute('INSERT INTO contribuyentes (id,nombre,referencia) VALUES (?,?,?)', [ids[`tax${key}`], `Ficticio integración ${key}`, `IT-${ids[`tax${key}`]}`]);
    await pool.execute('INSERT INTO vinculos_contribuyentes (usuario_id,contribuyente_id,verificado_por) VALUES (?,?,?)', [ids[key.toLowerCase()], ids[`tax${key}`], ids.admin]);
  }
  await pool.execute('INSERT INTO conceptos_cobro (id,codigo,nombre,tipo,categoria,autoridad,fundamento,vigente_desde,estado,creado_por,aprobado_por) VALUES (?,?,?,?,?,?,?,?,?,?,?)', [ids.concept, `IT-${ids.concept.slice(0, 10)}`, 'Concepto ficticio de integración', 'IMPUESTO', 'SIMULACIÓN', 'Sin competencia real', 'SIMULACIÓN académica sin valor legal', '2026-01-01', 'VIGENTE', ids.admin, ids.reviewer]);
  await pool.execute('INSERT INTO versiones_concepto (id,concepto_id,version,datos,actor_id) VALUES (?,?,?,?,?)', [randomUUID(), ids.concept, 1, JSON.stringify({ legalBasis: 'SIMULACIÓN académica sin valor legal' }), ids.admin]);
  for (const [i, id] of debts.entries()) await pool.execute('INSERT INTO obligaciones (id,contribuyente_id,concepto_id,periodo,principal,total,saldo,vencimiento,referencia) VALUES (?,?,?,?,?,?,?,?,?)', [id, i === 7 ? ids.taxB : ids.taxA, ids.concept, '2026', 10000, 10000, 10000, '2027-12-31', `IT-${id}`]);
  const app = await crearAplicacionPersistente({ permitirPagosLocales: true }); appPool = app.pool;
  server = app.app.listen(0, '127.0.0.1'); await once(server, 'listening'); api = `http://127.0.0.1:${server.address().port}`;
  for (const who of ['a','b','admin','reviewer','gestor']) {
    const r = await request('/api/v1/auth/login', null, { usuario: userNames[who], clave: 'Municipal2026!' });
    assert.equal(r.status, 200); cookies[who] = r.headers.get('set-cookie').split(';')[0];
  }
});
after(async () => {
  if (server) await new Promise(resolve => { server.close(resolve); server.closeAllConnections(); });
  await appPool?.end();
  // Teardown limitado a UUIDs propios, sin tocar cuentas ni datos semilla del usuario.
  for (const user of [ids.a, ids.b]) {
    const [orders] = await pool.execute('SELECT id FROM ordenes_municipales WHERE usuario_id=?', [user]);
    for (const order of orders) {
      const [payments] = await pool.execute('SELECT id FROM pagos_municipales WHERE orden_id=?', [order.id]);
      for (const p of payments) {
        await pool.execute('DELETE FROM constancias WHERE pago_id=?', [p.id]);
        await pool.execute('DELETE FROM devoluciones WHERE pago_id=?', [p.id]);
        await pool.execute('DELETE FROM aplicaciones_pago WHERE pago_id=?', [p.id]);
      }
      await pool.execute('DELETE FROM pagos_municipales WHERE orden_id=?', [order.id]);
      await pool.execute('DELETE FROM intentos_municipales WHERE orden_id=?', [order.id]);
      await pool.execute('DELETE FROM reservas_obligaciones WHERE orden_id=?', [order.id]);
      await pool.execute('DELETE FROM orden_detalles WHERE orden_id=?', [order.id]);
      await pool.execute('DELETE FROM ordenes_municipales WHERE id=?', [order.id]);
    }
  }
  for (const id of cases) { await pool.execute('DELETE FROM eventos_expediente WHERE expediente_id=?', [id]); await pool.execute('DELETE FROM auditoria WHERE recurso_id=?', [id]); await pool.execute('DELETE FROM expedientes WHERE id=?', [id]); }
  for (const id of records) { await pool.execute('DELETE FROM revisiones_publicacion WHERE registro_id=?', [id]); await pool.execute('DELETE FROM versiones_publicacion WHERE registro_id=?', [id]); await pool.execute('DELETE FROM registros WHERE id=?', [id]); }
  for (const id of debts) await pool.execute('DELETE FROM obligaciones WHERE id=?', [id]);
  for (const id of extraConcepts) { await pool.execute('DELETE FROM versiones_concepto WHERE concepto_id=?', [id]); await pool.execute('DELETE FROM conceptos_cobro WHERE id=?', [id]); }
  await pool.execute('DELETE FROM versiones_concepto WHERE concepto_id=?', [ids.concept]);
  await pool.execute('DELETE FROM conceptos_cobro WHERE id=?', [ids.concept]);
  for (const key of ['A','B']) { await pool.execute('DELETE FROM vinculos_contribuyentes WHERE contribuyente_id=?', [ids[`tax${key}`]]); await pool.execute('DELETE FROM contribuyentes WHERE id=?', [ids[`tax${key}`]]); }
  for (const key of ['a','b','admin','reviewer','gestor']) {
    await pool.execute('DELETE FROM conciliaciones WHERE responsable_id=?', [ids[key]]);
    await pool.execute('DELETE FROM auditoria WHERE actor_id=?', [ids[key]]);
    await pool.execute('DELETE FROM usuario_roles WHERE usuario_id=?', [ids[key]]);
    await pool.execute('DELETE FROM usuarios WHERE id=?', [ids[key]]);
  }
  await pool.end();
});

test('MVP: transparencia gratuita, privacidad e IDOR de obligaciones y permisos', async () => {
  assert.equal((await request('/api/v1/public/works')).status, 200);
  assert.equal((await request('/api/v1/me/obligations')).status, 401);
  const a = await data('/api/v1/me/obligations', 'a');
  assert.equal(a.length, 7); assert.ok(a.every(r => r.environment === 'SIMULATION'));
  assert.equal((await request(`/api/v1/me/obligations/${debts[0]}`, 'b')).status, 404);
  assert.equal((await request('/api/v1/admin/dashboard', 'a')).status, 403);
  assert.equal((await request('/api/admin/obras', 'a')).status, 403);
  const summary = await data('/api/v1/public/summary');
  for (const [legacy,versioned] of [['presupuestos','budgets'],['obras','works'],['contrataciones','procurements'],['documentos','documents']]) {
    const first = await data('/api/'+legacy);
    const current = await data('/api/v1/public/'+versioned+'?limit=100');
    assert.deepEqual(current.map(item=>item.id),first.slice(0,100).map(item=>item.id));
  }
  assert.deepEqual(Object.keys(summary).sort(), ['confirmed','environment','issued','pending','reconciled','sources']);
  assert.ok(Array.isArray(summary.sources));
  for (const source of summary.sources) {
    assert.deepEqual(Object.keys(source).sort(), ['amount','quantity','source','status']);
    assert.ok(Number.isInteger(source.quantity) && source.quantity > 0);
  }
  const docs = await data('/api/v1/public/documents');
  assert.equal((await request(`/api/v1/public/documents/${docs[0].id}/download`)).status, 200);
});
test('MVP: monto del servidor, rechazo, idempotencia, pago único y constancia', async () => {
  assert.equal((await request('/api/v1/payment-orders', 'a', { obligationIds: [debts[0]], total: 1 }, { headers: { 'Idempotency-Key': randomUUID() } })).status, 400);
  const failed = await nuevaOrden('a', debts[0]);
  await data(`/api/v1/payment-orders/${failed.id}/simulate`, 'a', { outcome: 'FAILURE' });
  assert.equal((await data(`/api/v1/me/obligations/${debts[0]}`, 'a')).balance, 10000);
  const key = randomUUID(); const order = await nuevaOrden('a', debts[0], key);
  assert.equal((await nuevaOrden('a', debts[0], key)).id, order.id);
  assert.equal(order.total, 10000); assert.equal(order.currency, 'PEN');
  assert.equal((await request(`/api/v1/payment-orders/${order.id}`, 'b')).status, 404);
  await data(`/api/v1/payment-orders/${order.id}/simulate`, 'a', { outcome: 'SUCCESS' });
  const paid = await data(`/api/v1/payment-orders/${order.id}/simulate`, 'a', { outcome: 'SUCCESS' });
  assert.equal(paid.status, 'PAID');
  const [[count]] = await pool.execute('SELECT COUNT(*) AS n FROM aplicaciones_pago WHERE obligacion_id=?', [debts[0]]); assert.equal(count.n, 1);
  const receipt = await request(`/api/v1/me/payments/${paid.paymentId}/receipt`, 'a'); const signed = await receipt.json();
  assert.match(signed.payload, /SIMULACIÓN, SIN VALOR OFICIAL/); assert.equal(crearCriptografia().verificar(signed), true);
  assert.equal((await request(`/api/v1/me/payments/${paid.paymentId}/receipt`, 'b')).status, 404);
});
test('MVP: carreras y expiración no duplican abonos ni saldos negativos', async () => {
  const resultados = await Promise.allSettled([nuevaOrden('a', debts[1]), nuevaOrden('a', debts[1])]);
  assert.equal(resultados.filter(r => r.status === 'fulfilled').length, 1);
  const order = resultados.find(r => r.status === 'fulfilled').value;
  await pool.execute('UPDATE ordenes_municipales SET expira=? WHERE id=?', [Date.now() - 1000, order.id]);
  assert.equal((await request(`/api/v1/payment-orders/${order.id}/simulate`, 'a', { outcome: 'SUCCESS' })).status, 409);
  assert.equal((await data(`/api/v1/me/obligations/${debts[1]}`, 'a')).balance, 10000);
});
test('MVP: separar creación, revisión y publicación; conservar historial', async () => {
  const r = await data('/api/admin/presupuestos', 'admin', { anio: 2026, categoria: 'Publicación de integración', asignado: 1000, ejecutado: 500, publicado: false }); records.push(r.id);
  assert.equal((await request(`/api/presupuestos/${r.id}`)).status, 404);
  await data(`/api/admin/presupuestos/${r.id}/revision`, 'admin', {});
  assert.equal((await request(`/api/admin/presupuestos/${r.id}/publicacion`, 'admin', { publicado: true }, { method: 'PATCH' })).status, 409);
  assert.equal((await request(`/api/admin/presupuestos/${r.id}/publicacion`, 'gestor', { publicado: true }, { method: 'PATCH' })).status, 403);
  await data(`/api/admin/presupuestos/${r.id}/publicacion`, 'reviewer', { publicado: true }, { method: 'PATCH' });
  const publico = await data(`/api/presupuestos/${r.id}`); assert.equal(publico.publicado, true); assert.equal(publico.creadorId, undefined);
  await request(`/api/admin/presupuestos/${r.id}`, 'admin', undefined, { method: 'DELETE' });
  const [[exists]] = await pool.execute('SELECT id FROM registros WHERE id=?', [r.id]); assert.ok(exists);
});
test('MVP: trámite y pago independientes; seguimiento anónimo requiere secreto', async () => {
  const catalog = await data('/api/v1/public/service-catalog');
  const c = await data('/api/v1/me/cases', 'a', { procedureId: catalog[0].id, subject: 'Solicitud de integración', detail: 'Datos ficticios de integración.' }); cases.push(c.id);
  const o = await nuevaOrden('a', debts[2]); await data(`/api/v1/payment-orders/${o.id}/simulate`, 'a', { outcome: 'SUCCESS' });
  assert.equal((await data(`/api/v1/me/cases/${c.id}`, 'a')).status, 'PRESENTADO');
  assert.equal((await request(`/api/v1/me/cases/${c.id}`, 'b')).status, 404);
  const anon = await data('/api/v1/public/information-requests', null, { subject: 'Información académica', detail: 'Solicitud sin datos personales.' }); cases.push(anon.id);
  assert.equal((await request(`/api/v1/public/information-requests/${anon.id}/track`, null, { trackingToken: '0'.repeat(64) })).status, 404);
  const tracking = await data(`/api/v1/public/information-requests/${anon.id}/track`, null, { trackingToken: anon.trackingToken });
  assert.equal(tracking.status, 'PRESENTADO'); assert.equal(tracking.detail, undefined);
});
test('MVP: reportes distinguen emitido, confirmado y conciliado; motivos y auditoría', async () => {
  const before = await data('/api/v1/admin/dashboard', 'admin');
  await nuevaOrden('a', debts[3]);
  const after = await data('/api/v1/admin/dashboard', 'admin'); assert.equal(after.confirmed, before.confirmed);
  assert.ok(after.issued >= after.confirmed); assert.ok(after.reconciled <= after.confirmed);
  assert.equal((await request('/api/v1/admin/reconciliations/run', 'admin', { reason: '' })).status, 400);
  const logs = await data('/api/v1/admin/audit-logs', 'admin'); assert.ok(logs.some(l => l.action === 'PAYMENT_CONFIRMED'));
  assert.equal((await request('/api/v1/admin/audit-logs', 'a')).status, 403);
});
test('MVP: conceptos requieren revisión separada y la constancia conserva importes y versión', async () => {
  const input = { code: `IT_${randomUUID().replaceAll('-', '').slice(0, 12).toUpperCase()}`, name: 'Concepto académico versionado', type: 'ARBITRIO', category: 'Simulación', authority: 'Entidad académica', scope: 'SEGUN_NORMA', legalBasis: 'Primera referencia académica sin valor oficial', validFrom: '2026-01-01', validUntil: '2027-12-31', partialAllowed: false, payOnline: true, reason: 'Alta de prueba controlada' };
  const concept = await data('/api/v1/admin/concepts', 'admin', input); extraConcepts.push(concept.id);
  assert.equal(concept.status, 'BORRADOR');
  await data(`/api/v1/admin/concepts/${concept.id}/submit`, 'admin', {});
  assert.equal((await request(`/api/v1/admin/concepts/${concept.id}/approve`, 'admin', { reason: 'Autorización propia no permitida' })).status, 403);
  const approved = await data(`/api/v1/admin/concepts/${concept.id}/approve`, 'reviewer', { reason: 'Revisión académica por otra cuenta' });
  const imported = await data('/api/v1/admin/obligations/import', 'admin', { reason: 'Importación de obligación ficticia', rows: [{ taxpayerId: ids.taxA, conceptId: concept.id, period: '2026-IT', principal: 12345, dueDate: '2027-12-31', reference: `IT-${randomUUID()}` }] });
  debts.push(imported.ids[0]);
  const order = await nuevaOrden('a', imported.ids[0]);
  await data(`/api/v1/admin/concepts/${concept.id}`, 'admin', { ...input, legalBasis: 'Segunda referencia académica sin valor oficial', reason: 'Cambio de referencia de prueba' }, { method: 'PATCH' });
  await data(`/api/v1/admin/concepts/${concept.id}/submit`, 'admin', {});
  await data(`/api/v1/admin/concepts/${concept.id}/approve`, 'reviewer', { reason: 'Segunda revisión académica' });
  const paid = await data(`/api/v1/payment-orders/${order.id}/simulate`, 'a', { outcome: 'SUCCESS' });
  const signed = await (await request(`/api/v1/me/payments/${paid.paymentId}/receipt`, 'a')).json();
  const receipt = JSON.parse(signed.payload);
  assert.equal(receipt.amount, 12345); assert.equal(receipt.items[0].conceptVersion, approved.version);
  assert.equal(receipt.items[0].legalBasis, input.legalBasis);
  await data(`/api/v1/admin/payments/${paid.paymentId}/refund`, 'admin', { reason: 'Devolución académica para verificar trazabilidad' });
  await data(`/api/v1/admin/payments/${paid.paymentId}/refund`, 'admin', { reason: 'Repetición idempotente de la devolución' });
  assert.equal((await data(`/api/v1/me/obligations/${imported.ids[0]}`, 'a')).balance, 12345);
  const [[original]] = await pool.execute('SELECT estado FROM pagos_municipales WHERE id=?', [paid.paymentId]);
  assert.equal(original.estado, 'REFUNDED');
});
test('MVP: simulador bloqueado fuera del modo académico y procedimiento con observaciones', async () => {
  await assert.rejects(crearServicioMunicipal(pool, { modo: 'REAL' }).simular({ id: ids.a }, randomUUID(), { outcome: 'SUCCESS' }), { status: 404 });
  const catalog = await data('/api/v1/public/service-catalog');
  const c = await data('/api/v1/me/cases', 'a', { procedureId: catalog[0].id, subject: 'Subsanación de prueba', detail: 'Solicitud de integración ficticia.' }); cases.push(c.id);
  await data(`/api/v1/admin/cases/${c.id}/status`, 'admin', { status: 'EN_REVISION', comment: 'Revisión académica inicial' }, { method: 'PATCH' });
  await data(`/api/v1/admin/cases/${c.id}/status`, 'admin', { status: 'OBSERVADO', comment: 'Se solicita aclaración ficticia' }, { method: 'PATCH' });
  await data(`/api/v1/me/cases/${c.id}/subsanar`, 'a', { comment: 'Presento la aclaración solicitada' });
  assert.equal((await data(`/api/v1/me/cases/${c.id}`, 'a')).status, 'SUBSANACION');
});
test('MVP: una orden admite varios conceptos vigentes y distribuye pago/devolución por obligación', async () => {
  const [[arbitrios]] = await pool.execute('SELECT id FROM conceptos_cobro WHERE codigo=?', ['ARBITRIOS']);
  await pool.execute('UPDATE obligaciones SET concepto_id=? WHERE id=?', [arbitrios.id, debts[5]]);
  const key = randomUUID();
  const order = await data('/api/v1/payment-orders', 'a', { obligationIds: [debts[4], debts[5]], paymentChannel: 'DEMO' }, { headers: { 'Idempotency-Key': key } });
  assert.equal(order.total, 20000); assert.equal(order.items.length, 2);
  assert.equal((await request('/api/v1/payment-orders', 'a', { obligationIds: [debts[4]], paymentChannel: 'DEMO' }, { headers: { 'Idempotency-Key': key } })).status, 409);
  const paid = await data(`/api/v1/payment-orders/${order.id}/simulate`, 'a', { outcome: 'SUCCESS' });
  const signed = await (await request(`/api/v1/me/payments/${paid.paymentId}/receipt`, 'a')).json();
  const payload = JSON.parse(signed.payload);
  assert.equal(payload.items.length, 2); assert.equal(new Set(payload.items.map(i => i.conceptCode)).size, 2);
  for (const id of [debts[4], debts[5]]) assert.equal((await data(`/api/v1/me/obligations/${id}`, 'a')).balance, 0);
  await data(`/api/v1/admin/payments/${paid.paymentId}/refund`, 'admin', { reason: 'Devolución conjunta de obligaciones ficticias' });
  for (const id of [debts[4], debts[5]]) assert.equal((await data(`/api/v1/me/obligations/${id}`, 'a')).balance, 10000);
});
test('Consultas: filtros y paginación mantienen la titularidad y detectan vencimiento', async()=>{
  const first=await request('/api/v1/me/obligations?limit=2&offset=0','a');const one=await first.json();
  assert.equal(one.data.length,2);assert.equal(one.pagination.hasMore,true);
  const two=await data('/api/v1/me/obligations?limit=2&offset=2','a');assert.ok(two.every(row=>!one.data.some(other=>other.id===row.id)));
  assert.deepEqual(await data('/api/v1/me/obligations?year=2025','a'),[]);
  await pool.execute('UPDATE obligaciones SET vencimiento=? WHERE id=?',['2020-01-01',debts[6]]);
  const overdue=await data('/api/v1/me/obligations?status=OVERDUE','a');assert.equal(overdue.length,1);assert.equal(overdue[0].id,debts[6]);assert.equal(overdue[0].status,'OVERDUE');
  const payable=await data('/api/v1/me/obligations?status=PAYABLE','a');assert.ok(payable.some(item=>item.id===debts[6]));assert.ok(payable.every(item=>item.balance>0&&['PENDING','PARTIAL','OVERDUE'].includes(item.status)));
  assert.deepEqual(await data('/api/v1/me/obligations?status=OVERDUE','b'),[]);
  for(const path of ['/api/v1/me/obligations?status=otro','/api/v1/me/obligations?year=abc','/api/v1/me/payments?from=2026-02-30','/api/v1/admin/audit-logs?extra=1'])assert.equal((await request(path,path.includes('/admin/')?'admin':'a')).status,400);
});
test('Reportes: cortes de día en Perú, conceptos y CSV separan pagos de órdenes',async()=>{
  for(const [debt,when]of[[debts[0],'2026-11-07T04:59:59.000Z'],[debts[2],'2026-11-07T05:00:00.000Z']]) await pool.execute('UPDATE pagos_municipales p JOIN aplicaciones_pago a ON a.pago_id=p.id SET p.confirmado_en=? WHERE a.obligacion_id=?',[when,debt]);
  const query=`from=2026-11-07&to=2026-11-07&conceptId=${ids.concept}`;
  const report=await data(`/api/v1/admin/reports/revenue?${query}`,'admin');assert.equal(report.confirmed,10000);assert.equal(report.timezone,'America/Lima');assert.equal(report.perConcept.length,1);
  const previous=await data(`/api/v1/admin/reports/revenue?from=2026-11-06&to=2026-11-06&conceptId=${ids.concept}`,'admin');assert.equal(previous.confirmed,10000);
  const csv=await request(`/api/v1/admin/reports/revenue.csv?${query}`,'admin');assert.equal(csv.status,200);assert.match(await csv.text(),/America\/Lima/);
  assert.equal((await request(`/api/v1/admin/reports/revenue?${query}`,'a')).status,403);
  assert.equal((await request('/api/v1/public/summary?from=2026-12-01&to=2026-01-01')).status,400);
});
test('Auditoría: búsqueda en español y filtro de actividad conservan permisos',async()=>{
  const login=await data('/api/v1/admin/audit-logs?q=Inicio%20de%20sesi%C3%B3n&action=SESION_INICIADA','admin');assert.ok(login.length>0);assert.ok(login.every(item=>item.action==='SESION_INICIADA'));
  const imports=await data('/api/v1/admin/audit-logs?action=OBLIGATIONS_IMPORTED','admin');assert.ok(imports.some(item=>item.action==='OBLIGATIONS_IMPORTED'));
  assert.equal((await request('/api/v1/admin/audit-logs?action=NO_EXISTE','admin')).status,400);
  assert.equal((await request('/api/v1/admin/audit-logs?action=SESION_INICIADA','a')).status,403);
});
test('Importación: una referencia existente informa el conflicto y revierte toda la carga',async()=>{
  const reference=`ATOMIC-${randomUUID()}`;
  const row={taxpayerId:ids.taxA,conceptId:ids.concept,period:'2026',principal:12345,dueDate:'2027-12-31',reference};
  const r=await request('/api/v1/admin/obligations/import','admin',{reason:'Verificación de atomicidad de carga',rows:[row,{...row,reference:`IT-${debts[0]}`}]});
  assert.equal(r.status,409);assert.match((await r.json()).error.mensaje,/No se guardó la carga/);
  const [[count]]=await pool.execute('SELECT COUNT(*) AS total FROM obligaciones WHERE referencia=?',[reference]);assert.equal(count.total,0);
});
