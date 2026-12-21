// Comprueba credenciales y abre sesiones sandbox; no autoriza ni captura fondos.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { crearPool } from '../backend/database/connection.js';
import { crearServicioMunicipal } from '../backend/services/municipalService.js';
import { crearCheckoutMunicipal } from '../backend/services/municipalCheckout.js';
import { crearAdaptadoresMunicipales } from '../backend/services/municipalGateways.js';
import { accesoUsuario } from '../backend/middleware/authorization.js';
import { hashearClave } from '../backend/services/passwords.js';
if(process.env.NODE_ENV==='production'||process.env.PAYMENT_MODE!=='SIMULATION')throw new Error('Solo disponible para sandbox.');
const pool=crearPool(),user=randomUUID(),tax=randomUUID(),debts=[],orders=[],sessions=[];
const gateways=crearAdaptadoresMunicipales();
try{
  await pool.execute('INSERT INTO usuarios(id,nombre,password_hash,rol)VALUES(?,?,?,?)',[user,`gw-${user.slice(0,12)}`,await hashearClave(randomUUID()),'ciudadano']);
  await pool.execute('INSERT INTO contribuyentes(id,nombre,referencia)VALUES(?,?,?)',[tax,'Verificación temporal de conectividad',`GW-${tax}`]);
  const [[verifier]]=await pool.execute("SELECT id FROM usuarios WHERE rol='administrador' AND activo=TRUE LIMIT 1");
  await pool.execute('INSERT INTO vinculos_contribuyentes(usuario_id,contribuyente_id,verificado_por)VALUES(?,?,?)',[user,tax,verifier.id]);
  const actor={id:user,...await accesoUsuario(pool,user,'ciudadano')};
  const municipal=crearServicioMunicipal(pool),checkout=crearCheckoutMunicipal(pool,municipal,gateways);
  const [[concept]]=await pool.execute("SELECT id FROM conceptos_cobro WHERE codigo='PREDIAL'");
  for(const method of ['STRIPE','PAYPAL']){
    assert.ok(checkout.options().methods.find(item=>item.code===method)?.available,`${method} no está configurado`);
    const debt=randomUUID();debts.push(debt);await pool.execute('INSERT INTO obligaciones(id,contribuyente_id,concepto_id,periodo,principal,total,saldo,vencimiento,referencia)VALUES(?,?,?,?,?,?,?,?,?)',[debt,tax,concept.id,'GW-2026',3800,3800,3800,'2027-12-31',`GW-${debt}`]);
    const order=await municipal.crearOrden(actor,randomUUID(),{obligationIds:[debt],paymentChannel:'DEMO',paymentMethod:method});orders.push(order.id);
    const ready=await checkout.start(actor,order.id);assert.equal(ready.order.status,'PENDING');
    const provider=ready.checkout;sessions.push({orderId:order.id,provider:method,providerId:provider.providerId,amount:provider.amount,currency:provider.currency});
    const state=await checkout.verify(actor,order.id);assert.equal(state.order.status,'PENDING');
    const host=new URL(provider.url).host;assert.equal(host,method==='STRIPE'?'checkout.stripe.com':'www.sandbox.paypal.com');
    console.log(`${method}: sesión sandbox creada y verificada PENDING; destino ${host}; importe ${provider.amount} céntimos ${provider.currency}. Sin captura.`);
  }
}finally{
  for(const session of sessions){if(session.provider==='STRIPE'){const state=await gateways.cancel(session);assert.equal(state.status,'EXPIRED');}}
  for(const id of orders){for(const table of ['checkout_municipal','reservas_obligaciones','orden_detalles'])await pool.execute(`DELETE FROM ${table} WHERE orden_id=?`,[id]);await pool.execute('DELETE FROM auditoria WHERE recurso_id=?',[id]);await pool.execute('DELETE FROM ordenes_municipales WHERE id=?',[id]);}
  for(const id of debts)await pool.execute('DELETE FROM obligaciones WHERE id=?',[id]);
  await pool.execute('DELETE FROM vinculos_contribuyentes WHERE usuario_id=?',[user]);await pool.execute('DELETE FROM contribuyentes WHERE id=?',[tax]);await pool.execute('DELETE FROM auditoria WHERE actor_id=?',[user]);await pool.execute('DELETE FROM usuarios WHERE id=?',[user]);await pool.end();
}
