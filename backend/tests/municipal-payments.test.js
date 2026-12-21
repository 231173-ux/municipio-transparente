import test from 'node:test';
import assert from 'node:assert/strict';
import { exchangeRate, convertPenToUsd } from '../../shared/municipalPayments.js';
import { esCuentaCiudadana, nombreCiudadano } from '../../shared/citizens.js';
test('Ciudadanos: perfiles separados del personal y nombres legibles', () => {
  assert.equal(esCuentaCiudadana({roles:['ciudadano']}),true);
  for (const roles of [[],['administrador'],['ciudadano','tesoreria']]) assert.equal(esCuentaCiudadana({roles}),false);
  assert.equal(nombreCiudadano({usuario:'vecino1'}),'Vecino 1');
  assert.equal(nombreCiudadano({username:'vecino2'}),'Vecino 2');
  assert.equal(nombreCiudadano({username:'ana',displayName:' Ana Pérez '}),'Ana Pérez');
});
test('PayPal: conversión exacta 3.80, centavos y redondeo, sin cambiar la obligación PEN', () => {
  const rate=exchangeRate('3.80');
  assert.equal(convertPenToUsd(38000,rate),10000);
  assert.equal(convertPenToUsd(24000,rate),6316);
  assert.equal(convertPenToUsd(10500,rate),2763);
  assert.equal(convertPenToUsd(19,exchangeRate('2')),10);
  for (const value of ['0','-3.8','3,80','Infinity','3.1234567','abc']) assert.throws(()=>exchangeRate(value));
  for (const cents of [0,1,-1,NaN,1.2]) assert.throws(()=>convertPenToUsd(cents,rate));
});
