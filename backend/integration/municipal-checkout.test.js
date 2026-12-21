// MySQL real, pasarelas aisladas: nunca genera cobros externos.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { crearPool } from '../database/connection.js';
import { crearAplicacionPersistente } from '../database/application.js';
import { hashearClave } from '../services/passwords.js';
import { crearCriptografia } from '../services/receiptCrypto.js';
const pool=crearPool(),ids=Object.fromEntries(['a','b','staff','tax'].map(k=>[k,randomUUID()]));
const debts=[],orders=[],cookies={},states=new Map(),calls=[];
let appPool,server,api,concept,createTimeout=false,captureTimeout=false;
const adapters={configuration:{stripe:{available:true,webhook:true},paypal:{available:true},environment:'sandbox'},
  async create(input){
    calls.push({...input});
    if(!states.has(input.orderId)) states.set(input.orderId,{status:'PENDING',providerId:input.provider==='STRIPE'?`cs_test_${input.orderId.replaceAll('-','')}`:input.orderId.replaceAll('-',''),amount:input.amount,currency:input.currency});
    if(createTimeout){createTimeout=false;throw new Error('Timeout después de crear');}
    const state=states.get(input.orderId);
    return {providerId:state.providerId,url:input.provider==='STRIPE'?'https://checkout.stripe.com/c/pay/session':`https://www.sandbox.paypal.com/checkoutnow?token=${state.providerId}`};
  },
  async verify(input){return {...states.get(input.orderId)};},
  async capture(input){
    const state=states.get(input.orderId);
    if(!state.approved)return {...state,awaitingApproval:true};
    state.status='PAID';state.transactionId=`cap-${input.orderId}`;
    if(captureTimeout){captureTimeout=false;throw new Error('Timeout después de capturar');}
    return {...state};
  },
  async fullRefund(input) {
    const state=states.get(input.orderId);
    return Boolean(state?.refunded && state.transactionId===input.transactionId && state.amount===input.amount);
  },
  async verifyPaypalEvent(headers){assert.equal(headers['paypal-transmission-id'],'fixture');},
  verifyStripeEvent(raw,signature){assert.ok(Buffer.isBuffer(raw));assert.equal(signature,'fixture');return JSON.parse(raw);}
};
async function request(path,who,body,extra={}){return fetch(`${api}/api/v1${path}`,{...extra,method:extra.method||(body===undefined?'GET':'POST'),headers:{...(who?{Cookie:cookies[who]}:{}),...(body===undefined?{}:{'Content-Type':'application/json'}),...extra.headers},body:body===undefined?undefined:JSON.stringify(body)});}
async function data(path,who,body,extra){const r=await request(path,who,body,extra);const b=await r.json();assert.ok(r.ok,`${path}: ${r.status} ${JSON.stringify(b)}`);return b.data;}
async function order(method,amount=38000){const id=randomUUID();debts.push(id);await pool.execute('INSERT INTO obligaciones(id,contribuyente_id,concepto_id,periodo,principal,total,saldo,vencimiento,referencia)VALUES(?,?,?,?,?,?,?,?,?)',[id,ids.tax,concept,'IT-CHECKOUT',amount,amount,amount,'2027-12-31',`CHECKOUT-${id}`]);const item=await data('/payment-orders','a',{obligationIds:[id],paymentChannel:'DEMO',paymentMethod:method},{headers:{'Idempotency-Key':randomUUID()}});orders.push(item.id);return item;}
test('El portal no permite que el ciudadano confirme un cobro local', async () => {
  const response = await request('/payment-orders', 'a', {
    obligationIds: [randomUUID()], paymentMethod: 'LOCAL', paymentChannel: 'DEMO',
  }, {headers: {'Idempotency-Key': randomUUID()}});
  assert.equal(response.status, 409);
  assert.equal((await data('/payment-options','a')).localEnabled, false);
});

const post=(id,action,who='a')=>data(`/payment-orders/${id}/${action}`,who,{});
before(async()=>{
  process.env.MUNICIPAL_SANDBOX_PAYMENTS='true';process.env.PAYPAL_PEN_PER_USD='3.80';
  const hash=await hashearClave('Checkout2026!');
  for(const key of ['a','b','staff'])await pool.execute('INSERT INTO usuarios(id,nombre,password_hash,rol)VALUES(?,?,?,?)',[ids[key],`checkout-${ids[key].slice(0,12)}`,hash,key==='staff'?'administrador':'ciudadano']);
  await pool.execute('INSERT INTO contribuyentes(id,nombre,referencia)VALUES(?,?,?)',[ids.tax,'Titular de integración de pasarelas',`CK-${ids.tax}`]);
  await pool.execute('INSERT INTO vinculos_contribuyentes(usuario_id,contribuyente_id,verificado_por)VALUES(?,?,?)',[ids.a,ids.tax,ids.staff]);
  [[{id:concept}]]=await pool.execute("SELECT id FROM conceptos_cobro WHERE codigo='PREDIAL'");
  const app=await crearAplicacionPersistente({adaptadores:adapters});appPool=app.pool;server=app.app.listen(0,'127.0.0.1');await once(server,'listening');api=`http://127.0.0.1:${server.address().port}`;
  for(const key of ['a','b','staff']){const r=await request('/auth/login',null,{usuario:`checkout-${ids[key].slice(0,12)}`,clave:'Checkout2026!'});assert.equal(r.status,200);cookies[key]=r.headers.get('set-cookie').split(';')[0];}
});
after(async()=>{
  if(server)await new Promise(resolve=>{server.close(resolve);server.closeAllConnections();});await appPool?.end();
  await pool.execute('DELETE FROM conciliaciones WHERE responsable_id=?',[ids.staff]);
  for(const id of orders){
    const [payments]=await pool.execute('SELECT id FROM pagos_municipales WHERE orden_id=?',[id]);
    for(const p of payments){await pool.execute('DELETE FROM devoluciones WHERE pago_id=?',[p.id]);await pool.execute('DELETE FROM constancias WHERE pago_id=?',[p.id]);await pool.execute('DELETE FROM aplicaciones_pago WHERE pago_id=?',[p.id]);await pool.execute('DELETE FROM auditoria WHERE recurso_id=?',[p.id]);}
    for(const table of ['checkout_municipal','pagos_municipales','intentos_municipales','reservas_obligaciones','orden_detalles'])await pool.execute(`DELETE FROM ${table} WHERE orden_id=?`,[id]);
    await pool.execute('DELETE FROM ordenes_municipales WHERE id=?',[id]);await pool.execute('DELETE FROM auditoria WHERE recurso_id=?',[id]);
  }
  for(const id of debts)await pool.execute('DELETE FROM obligaciones WHERE id=?',[id]);
  await pool.execute('DELETE FROM vinculos_contribuyentes WHERE contribuyente_id=?',[ids.tax]);await pool.execute('DELETE FROM contribuyentes WHERE id=?',[ids.tax]);
  for(const key of ['a','b','staff']){await pool.execute('DELETE FROM auditoria WHERE actor_id=?',[ids[key]]);await pool.execute('DELETE FROM usuarios WHERE id=?',[ids[key]]);}await pool.end();
});
test('Portales: rechaza el rol equivocado sin reemplazar la sesión actual',async()=>{
  const wrong=await request('/auth/login','staff',{usuario:`checkout-${ids.staff.slice(0,12)}`,clave:'Checkout2026!',portal:'ciudadano'});assert.equal(wrong.status,403);assert.equal(wrong.headers.get('set-cookie'),null);
  assert.equal((await request('/admin/dashboard','staff')).status,200);
  assert.equal((await request('/me/obligations','staff')).status,403);
  assert.equal((await request(`/me/cases/${randomUUID()}/attachments`,'staff')).status,403);
  assert.equal((await request('/auth/login','a',{usuario:`checkout-${ids.a.slice(0,12)}`,clave:'Checkout2026!',portal:'administracion'})).status,403);
});
test('Stripe: monto del servidor, IDOR, estados pendientes y confirmación única',async()=>{
  const item=await order('STRIPE');
  assert.equal((await request(`/payment-orders/${item.id}/start`,'b',{})).status,404);
  assert.equal((await request(`/payment-orders/${item.id}/start`,'staff',{})).status,403);
  assert.equal((await request(`/payment-orders/${item.id}/start`,'a',{amount:1})).status,400);
  const ready=await post(item.id,'start');assert.equal(ready.checkout.currency,'PEN');assert.equal(ready.checkout.amount,38000);
  assert.equal((await post(item.id,'verify')).order.status,'PENDING');
  assert.equal((await request(`/payment-orders/${item.id}/simulate`,'a',{outcome:'SUCCESS'})).status,409);
  const state=states.get(item.id);Object.assign(state,{status:'PAID',transactionId:`pi-${item.id}`});
  const paid=await post(item.id,'verify');assert.equal(paid.order.status,'PAID');
  const repeated=await post(item.id,'verify');assert.equal(repeated.order.paymentId,paid.order.paymentId);
  const [[count]]=await pool.execute('SELECT COUNT(*) n FROM pagos_municipales WHERE orden_id=?',[item.id]);assert.equal(Number(count.n),1);
  assert.equal((await request(`/admin/payments/${paid.order.paymentId}/refund`,'staff',{reason:'No permite devolución local de un cobro externo'})).status,409);
});
test('PayPal: fija USD y tasa, conserva PEN y captura una sola vez tras timeout',async()=>{
  const item=await order('PAYPAL',24000);const ready=await post(item.id,'start');assert.equal(ready.checkout.amount,6316);assert.equal(ready.checkout.currency,'USD');assert.equal(Number(ready.checkout.exchangeRate),3.8);
  assert.equal((await post(item.id,'capture')).order.status,'PENDING');
  const [[unpaid]]=await pool.execute('SELECT COUNT(*) n FROM pagos_municipales WHERE orden_id=?',[item.id]);assert.equal(Number(unpaid.n),0);
  const reopened=await post(item.id,'start');assert.equal(reopened.order.status,'PENDING');assert.ok(reopened.checkout.url);
  states.get(item.id).approved=true;
  captureTimeout=true;assert.equal((await request(`/payment-orders/${item.id}/capture`,'a',{})).status,502);
  assert.equal((await data(`/payment-orders/${item.id}`,'a')).status,'PENDING');
  const paid=await post(item.id,'verify');assert.equal(paid.order.status,'PAID');assert.equal(paid.order.total,24000);
  const receiptResponse=await request(`/me/payments/${paid.order.paymentId}/receipt`,'a');const receipt=await receiptResponse.json();
  assert.equal(crearCriptografia().verificar(receipt),true);const payload=JSON.parse(receipt.payload);assert.equal(payload.gateway.amount,6316);assert.equal(payload.gateway.currency,'USD');assert.equal(payload.amount,24000);assert.equal(payload.paymentSource,'SANDBOX');
  const payments=await data('/me/payments','a');assert.equal(payments.find(p=>p.orderId===item.id).paymentMethod,'PAYPAL');
});
test('Creación recuperable: misma clave, importe y expiración; reserva vigente ante incertidumbre',async()=>{
  const item=await order('STRIPE');createTimeout=true;assert.equal((await request(`/payment-orders/${item.id}/start`,'a',{})).status,502);
  await pool.execute('UPDATE ordenes_municipales SET expira=1 WHERE id=?',[item.id]);
  assert.equal((await data(`/payment-orders/${item.id}`,'a')).status,'PENDING');
  const [[reserved]]=await pool.execute('SELECT COUNT(*) n FROM reservas_obligaciones WHERE orden_id=?',[item.id]);assert.equal(Number(reserved.n),1);
  const ready=await post(item.id,'start');assert.ok(ready.checkout.providerId);
  const attempts=calls.filter(call=>call.orderId===item.id);assert.equal(attempts.length,2);assert.deepEqual(attempts[0],attempts[1]);
});
test('Confirmación manipulada no acredita saldo; expiración verificada libera la reserva',async()=>{
  const item=await order('STRIPE');await post(item.id,'start');const state=states.get(item.id);Object.assign(state,{status:'PAID',transactionId:`pi-${item.id}`,amount:1});
  assert.equal((await request(`/payment-orders/${item.id}/verify`,'a',{})).status,409);
  assert.equal((await data(`/payment-orders/${item.id}`,'a')).status,'PENDING');
  Object.assign(state,{status:'EXPIRED',amount:item.total});assert.equal((await post(item.id,'start')).order.status,'EXPIRED');
  const [[reserved]]=await pool.execute('SELECT COUNT(*) n FROM reservas_obligaciones WHERE orden_id=?',[item.id]);assert.equal(Number(reserved.n),0);
});
test('Webhook raw autenticado por el adaptador, repetición y carrera con consulta',async()=>{
  const unknown={type:'checkout.session.completed',data:{object:{id:'cs_test_ajena',metadata:{municipal_order_id:randomUUID()}}}};
  assert.equal((await request('/integrations/payments/stripe/webhook',null,unknown,{headers:{'stripe-signature':'fixture'}})).status,200);
  const item=await order('STRIPE');await post(item.id,'start');const state=states.get(item.id);Object.assign(state,{status:'PAID',transactionId:`pi-${item.id}`});
  const event={type:'checkout.session.completed',data:{object:{id:state.providerId,metadata:{municipal_order_id:item.id}}}};
  for(let n=0;n<2;n++){const r=await request('/integrations/payments/stripe/webhook',null,event,{headers:{'stripe-signature':'fixture'}});assert.equal(r.status,200);}
  const paid=await post(item.id,'verify');assert.equal(paid.order.status,'PAID');const [[count]]=await pool.execute('SELECT COUNT(*) n FROM pagos_municipales WHERE orden_id=?',[item.id]);assert.equal(Number(count.n),1);
});

test('Aprobación PayPal repetida y cierre de extracto sin aplicación parcial',async()=>{
  const item=await order('PAYPAL',38000);
  await post(item.id,'start');
  const state=states.get(item.id);
  state.approved=true;
  const event={event_type:'CHECKOUT.ORDER.APPROVED',resource:{id:state.providerId}};
  for(let i=0;i<2;i++){
    const response=await request('/integrations/payments/paypal/webhook',null,event,{headers:{'paypal-transmission-id':'fixture'}});
    assert.equal(response.status,200);
  }
  const [[count]]=await pool.execute('SELECT COUNT(*) n FROM pagos_municipales WHERE orden_id=?',[item.id]);
  assert.equal(Number(count.n),1);
  const endpoint='/admin/reconciliations/statement';
  const statement='pasarela;referencia;moneda;centimos\nPAYPAL;cap-'+item.id+';USD;10000';
  const body={statement,apply:true,reason:'Extracto verificado por Tesorería'};
  assert.equal((await request(endpoint,'a',body)).status,403);
  const mismatch=await data(endpoint,'staff',{...body,statement:statement+'\nSTRIPE;ausente;PEN;100'});
  assert.equal(mismatch.applied,false);
  assert.equal(mismatch.matches,false);
  const preview=await data(endpoint,'staff',{statement});
  assert.equal(preview.total,38000);
  assert.equal(preview.matches,true);
  const detailed=statement.replace('centimos','centimos;comision;devolucion;neto')+';250;0;9750';
  const invalid=await data(endpoint,'staff',{...body,statement:detailed.replace('9750','9900')});
  assert.equal(invalid.applied,false);
  const applied=await data(endpoint,'staff',{...body,statement:detailed});
  assert.equal(applied.applied,true);
  assert.equal(applied.settlement[0].net,9750);
  assert.equal((await data(endpoint,'staff',body)).applied,false);
  const [[payment]]=await pool.execute('SELECT id FROM pagos_municipales WHERE orden_id=?',[item.id]);
  const refund='/admin/payments/'+payment.id+'/verify-refund';
  const reason={reason:'Cotejo de devolución externa'};
  assert.equal((await request(refund,'a',reason)).status,403);
  assert.equal((await request(refund,'staff',reason)).status,409);
  state.refunded=true;
  const first=await data(refund,'staff',reason);
  assert.equal(first.status,'REFUNDED');
  assert.equal((await data(refund,'staff',reason)).id,first.id);
  const [[debt]]=await pool.execute('SELECT saldo FROM obligaciones WHERE id=?',[debts.at(-1)]);
  assert.equal(Number(debt.saldo),38000);
});
