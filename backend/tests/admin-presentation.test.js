import test from 'node:test';
import assert from 'node:assert/strict';
import { parseSoles,parseObligationCSV,reviewObligationCSV } from '../../shared/obligationImport.js';
import { matchingAuditCodes,presentAudit } from '../../shared/auditPresentation.js';
const people=[{id:'tax-1',reference:'REF-001'}],concepts=[{id:'concept-1',code:'PREDIAL',name:'Impuesto predial',status:'VIGENTE'}];
const header='contribuyente,concepto,periodo,importe,vencimiento,referencia';
test('Importación: convierte soles exactamente sin redondear valores inválidos',()=>{
  assert.equal(parseSoles('123.45'),12345);assert.equal(parseSoles('123,45'),12345);assert.equal(parseSoles('0.01'),1);assert.equal(parseSoles('10000000'),1000000000);
  for(const amount of ['0','-1','1.001','1e2','1,000.00','10000000.01','Infinity',''])assert.throws(()=>parseSoles(amount));
});
test('CSV: acepta UTF-8, comillas, separador de Excel y decimales locales',()=>{
  const source='\uFEFFcontribuyente;concepto;periodo;importe;vencimiento;referencia\r\nREF-001;PREDIAL;2026-I;123,45;2027-01-31;CARGA-001\r\n';
  const review=reviewObligationCSV(source,people,concepts);assert.equal(review.errors.length,0);assert.equal(review.total,12345);assert.equal(review.rows[0].taxpayerId,'tax-1');
  const comma=reviewObligationCSV(header+'\nREF-001,PREDIAL,2026-I,"10,50",2027-01-31,"Respaldo, sector A"',people,concepts);
  assert.equal(comma.rows[0].reference,'Respaldo, sector A');assert.equal(comma.rows[0].principal,1050);
});
test('CSV: informa errores por fila y bloquea referencias repetidas o conceptos no vigentes',()=>{
  const source=header+'\nREF-001,PREDIAL,2026-I,10.00,2027-01-31,CARGA-001\nREF-001,PREDIAL,2026-I,10.00,2027-01-31,carga-001\nREF-001,PREDIAL,2026-I,0,2027-02-30,CARGA-003\nNO-EXISTE,PREDIAL,2026,10,2027-01-31,CARGA-004';
  const review=reviewObligationCSV(source,people,concepts);assert.equal(review.rows.length,1);assert.deepEqual(review.errors.map(e=>e.line),[3,4,5]);assert.equal(review.count,4);assert.equal(review.total,1000);
  assert.equal(reviewObligationCSV(header+'\nREF-001,PREDIAL,2026,10,2027-01-31,CARGA-005',people,[{...concepts[0],status:'BORRADOR'}]).rows.length,0);
});
test('CSV: rechaza cabeceras ambiguas, filas incompletas, archivos vacíos y más de 100 registros',()=>{
  for(const source of ['',header,'contribuyente,concepto\nx,y',header+'\n"sin cerrar',header+'\n"x"y,z,2026,10,2027-01-01,CARGA'])assert.throws(()=>parseObligationCSV(source));
  assert.throws(()=>parseObligationCSV(header+'\n'+Array(101).fill('REF-001,PREDIAL,2026,10,2027-01-01,CARGA').join('\n')));
  const malformed=reviewObligationCSV(header+'\nREF-001,PREDIAL,2026,10',people,concepts);assert.equal(malformed.errors.length,1);assert.equal(malformed.rows.length,0);
});
test('Auditoría: presenta actividades y resultados sin objetos internos ni falsos éxitos',()=>{
  const login=presentAudit({action:'SESION_INICIADA',resource:'usuarios',summary:{resultado:'CORRECTO'}});assert.equal(login.action,'Inicio de sesión');assert.equal(login.resource,'Cuentas y accesos');assert.ok(login.details[0].includes('credenciales verificadas'));
  const rejected=presentAudit({action:'CLAVE_RECHAZADA',summary:{result:'INVALID_CURRENT_PASSWORD'}});assert.equal(rejected.result,'No completado');assert.equal(rejected.tone,'warning');
  const changed=presentAudit({action:'CUENTA_ACTUALIZADA',summary:{before:{roles:['ciudadano'],active:true},after:{roles:['gestor_transparencia'],active:false}}});assert.ok(changed.details.some(text=>text.includes('Gestor de transparencia')));assert.ok(changed.details.some(text=>text.includes('inhabilitada')));
  assert.equal(presentAudit({action:'OBLIGATIONS_IMPORTED',summary:{count:1}}).details[0],'1 obligación registrada.');
});
test('Auditoría: la búsqueda reconoce las etiquetas de actividad en español',()=>{
  assert.ok(matchingAuditCodes('Inicio de sesión').includes('SESION_INICIADA'));assert.ok(matchingAuditCodes('CONTRASEÑA').includes('CLAVE_CAMBIADA'));assert.deepEqual(matchingAuditCodes(''),[]);
  assert.equal(presentAudit({action:'ACCION_NUEVA',summary:null}).action,'Accion nueva');
});
