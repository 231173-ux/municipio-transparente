import test from 'node:test';
import assert from 'node:assert/strict';
import { consultaMunicipal,rangoSQL,buscarSQL,paginaMunicipal,fechaPeru } from '../services/municipalQuery.js';
test('Filtros municipales rechazan entradas ambiguas, fechas inválidas y campos inesperados',()=>{
  for(const input of [{from:'2026-02-30'},{from:'2026-12-01',to:'2026-01-01'},{status:['PAID']},{status:'DROP'},{limit:'101'},{q:'<script>'},{table:'usuarios'}]) assert.throws(()=>consultaMunicipal(input,{statuses:['PAID']}),{status:400});
  assert.deepEqual(consultaMunicipal({status:'PAID',limit:'20',offset:'40'},{statuses:['PAID']}),{status:'PAID',limit:20,offset:40});
});
test('Fechas de reporte incluyen el día completo de Perú y parametrizan la búsqueda',()=>{
  assert.equal(fechaPeru(Date.parse('2026-11-07T04:59:59Z')),'2026-11-06');
  assert.equal(fechaPeru(Date.parse('2026-11-07T05:00:00Z')),'2026-11-07');
  assert.deepEqual(rangoSQL({from:'2026-11-07',to:'2026-11-07'},'p.confirmado_en'),{clauses:['p.confirmado_en >= ?','p.confirmado_en < ?'],params:['2026-11-07T05:00:00.000Z','2026-11-08T05:00:00.000Z']});
  const search=buscarSQL({q:"x' OR 1=1"},['c.nombre']);assert.ok(!search.clauses[0].includes("x'"));assert.equal(search.params[0],"x' OR 1=1");
  assert.deepEqual(paginaMunicipal([1,2,3],{limit:2,offset:0}),{items:[1,2],pagination:{limit:2,offset:0,hasMore:true}});
});
