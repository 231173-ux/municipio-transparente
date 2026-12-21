import { factorSettings } from '../services/staffAccess.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { compareStatement, parseStatement, statementTotals } from '../services/settlement.js';
import { verifyLines } from '../../tools/backup-files.mjs';
import { citizenDestination, findServices } from '../../src/data/citizenServices.js';
import { paypalPreview } from '../../shared/municipalPayments.js';

const header = 'pasarela;referencia;moneda;centimos\n';
const row = 'PAYPAL;CAPTURE1;USD;100';
test('Tesorería conserva PEN y distingue devoluciones, diferencias y conciliaciones previas', () => {
  const entries = parseStatement(header + row);
  const payment = { id: 1, proveedor:'PAYPAL', transaccion_id:'CAPTURE1',
    estado:'CONFIRMED', monto:100, moneda:'USD', pen:380 };
  const match = changes => compareStatement(entries, [{...payment, ...changes}])[0];
  assert.deepEqual(match({}), {line:2, result:'Coincide', paymentId:1, pen:380});
  assert.equal(match({estado:'REFUNDED'}).result,'Pago sin vigencia');
  assert.equal(match({conciliado:1}).result,'Ya conciliado');
  assert.equal(match({proveedor:'STRIPE'}).result,'Sin pago asociado');
  for (const changes of [{moneda:'PEN'},{monto:99}]) {
    assert.equal(match(changes).result,'Importe o moneda diferente');
    assert.equal(match(changes).pen,0);
  }
});
test('Tesorería rechaza extractos vacíos, duplicados y montos ambiguos', () => {
  for (const input of ['',row+'\n'+row,row+'.5',row+';dato',row.replace('100','-1')])
    assert.throws(() => parseStatement(header + input));
});
test('Regreso al pago conserva solo el resultado reconocido y no admite redirecciones', () => {
  const path = '/mi-cuenta/pagos/' + randomUUID();
  for (const result of ['exito','cancelado']) {
    const url = path + '?resultado=' + result;
    assert.equal(citizenDestination(url),url);
    assert.equal(citizenDestination(url+'&url=https://example.org'),'/mi-cuenta');
  }
  assert.equal(findServices('olvidé mi contraseña')[0].to,'/login?ayuda=acceso');
  assert.equal(paypalPreview(380,'3.80'),'USD 1.00');
  assert.equal(paypalPreview(380,'0'),'');
});
test('Respaldo restaura bytes del adjunto una sola vez y detecta datos incompletos', async () => {
  const name = randomUUID(), bytes = Buffer.from('adjunto de control');
  const hash = createHash('sha256').update(bytes).digest('hex');
  const lines = ['CREATE TABLE x (id INT);','-- MUNICIPIO-FILES 1',
    '-- MUNICIPIO-FILE '+name+' '+hash+' '+bytes.toString('base64')];
  const directory = await mkdtemp(join(tmpdir(),'adjunto-'));
  try {
    assert.equal(await verifyLines(lines,directory),1);
    assert.deepEqual(await readFile(join(directory,name)),bytes);
    await assert.rejects(verifyLines(lines,directory), {code:'EEXIST'});
    await assert.rejects(verifyLines(lines.slice(0,2)),/incompleto/);
    await assert.rejects(verifyLines(lines.map(s=>s.replace(hash,'erroneo'))),/integridad/);
  } finally {await rm(directory,{recursive:true});}
});

test('Liquidaciones agrupan moneda y pasarela sin inventar netos ni aplicar devoluciones',()=>{
  const format='pasarela;referencia;moneda;centimos;comision;devolucion;neto\n';
  const rows=parseStatement(format+'PAYPAL;a;USD;100;10;0;90\nPAYPAL;b;USD;250;5;0;245\nSTRIPE;c;PEN;380;5;380;-5');
  assert.deepEqual(statementTotals(rows).map(r=>r.net),[335,-5]);
  assert.equal(statementTotals(parseStatement(header+row))[0].net,null);
  assert.match(compareStatement(rows,[{proveedor:'STRIPE',transaccion_id:'c'}])[2].result,/Devolución/);
  for(const text of ['100;0;101;0','100;0.1;0;90','100;1;0;99x'])
    assert.throws(()=>parseStatement(format+'PAYPAL;id;USD;'+text));
});

test('El segundo factor del personal exige secretos válidos e individuales',()=>{
  const env={NODE_ENV:'production'};
  assert.equal(factorSettings('persona',env).required,true);
  assert.equal(factorSettings('persona',env).status,'PENDING');
  env.STAFF_TOTP_SECRETS=JSON.stringify({persona:'X'});
  assert.equal(factorSettings('persona',env).status,'INVALID');
  env.STAFF_TOTP_SECRETS=JSON.stringify({persona:'A'.repeat(32),otra:'A'.repeat(32)});
  assert.deepEqual(factorSettings('persona',env),{required:true,status:'SHARED'});
});
