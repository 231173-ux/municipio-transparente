import test from 'node:test';
import assert from 'node:assert/strict';
import { addObligation, basketTotal, canPayObligation, sameObligations } from '../../shared/obligationBasket.js';
const debt=(id,balance=25000,status='PENDING',taxpayerId='titular-a')=>({id,balance,status,taxpayerId});
test('Cesta municipal: selección única, total entero, pagos múltiples y titular único',()=>{
  const first=addObligation([],debt('enero')),second=addObligation(first,debt('arbitrios',13500));
  assert.equal(basketTotal(second),38500);assert.equal(second.length,2);assert.equal(addObligation(second,debt('enero')),second);
  assert.equal(first.length,1);assert.throws(()=>addObligation(second,debt('otro',1000,'PENDING','titular-b')),/contribuyente/);
  for(const status of ['PENDING','PARTIAL','OVERDUE'])assert.equal(canPayObligation(debt('a',1,status)),true);
  for(const item of [debt('b',0),debt('b',100,'PAID'),debt('b',100,'CANCELLED'),debt('b',1.5)])assert.throws(()=>addObligation([],item));
  assert.throws(()=>addObligation(Array.from({length:50},(_,i)=>debt(String(i))),debt('limite')),/50/);
});
test('Cesta municipal: recuperar solo la orden que contiene exactamente la misma selección',()=>{
  const items=[debt('a'),debt('b')];
  assert.equal(sameObligations(items,{items:[{obligationId:'b'},{obligationId:'a'}]}),true);
  assert.equal(sameObligations(items,{items:[{obligationId:'a'}]}),false);
  assert.equal(sameObligations(items,{items:[{obligationId:'a'},{obligationId:'c'}]}),false);
});
