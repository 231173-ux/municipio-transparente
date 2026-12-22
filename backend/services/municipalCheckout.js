import { randomUUID } from 'node:crypto';
import { transaccion } from '../database/connection.js';
import { ApiError } from '../middleware/errors.js';
import { uuid,dinero } from './municipalMappers.js';
import { esCuentaCiudadana } from '../../shared/citizens.js';
import { exchangeRate,convertPenToUsd,paymentMethods } from '../../shared/municipalPayments.js';

export function crearCheckoutMunicipal(pool,municipal,gateways,env=process.env) {
  const enabled=env.MUNICIPAL_SANDBOX_PAYMENTS==='true'&&env.PAYMENT_MODE==='SIMULATION'
    && (env.NODE_ENV!=='production'||(gateways.configuration.environment==='sandbox' && env.FRONTEND_URL?.startsWith('https://')));
  const rate=env.PAYPAL_PEN_PER_USD?exchangeRate(env.PAYPAL_PEN_PER_USD):null;
  const frontend=new URL(env.FRONTEND_URL||'http://127.0.0.1:5173');
  if(frontend.pathname!=='/'||frontend.search||frontend.hash||frontend.username||frontend.password||!['http:','https:'].includes(frontend.protocol)||frontend.protocol==='http:'&&!['localhost','127.0.0.1','[::1]'].includes(frontend.hostname))throw new Error('FRONTEND_URL debe ser un origen HTTPS o localhost.');
  const rows=async(db,sql,params=[])=>(await db.execute(sql,params))[0];
  const requireEnabled=()=>{if(!enabled)throw new ApiError(404,'Las pasarelas sandbox no están habilitadas.');};
  function citizen(actor){if(!esCuentaCiudadana(actor))throw new ApiError(403,'Utiliza una cuenta ciudadana para pagar obligaciones.');}
  function available(provider){return enabled&&Boolean(gateways.configuration[provider.toLowerCase()]?.available)&&(provider!=='PAYPAL'||Boolean(rate));}
  async function owned(db,actor,id,lock=false){
    citizen(actor);const[order]=await rows(db,`SELECT * FROM ordenes_municipales WHERE id=?${lock?' FOR UPDATE':''}`,[uuid(id)]);
    if(!order||order.usuario_id!==actor.id)throw new ApiError(404,'Orden no encontrada.');
    const[invalid]=await rows(db,'SELECT d.obligacion_id FROM orden_detalles d JOIN obligaciones o ON o.id=d.obligacion_id LEFT JOIN vinculos_contribuyentes v ON v.contribuyente_id=o.contribuyente_id AND v.usuario_id=? WHERE d.orden_id=? AND v.usuario_id IS NULL LIMIT 1',[actor.id,order.id]);
    if(invalid)throw new ApiError(404,'Orden no encontrada.');return order;
  }
  function quotation(order){
    const provider=order.metodo_pago;
    if(!['STRIPE','PAYPAL'].includes(provider))throw new ApiError(409,'Selecciona una pasarela al generar una nueva orden.');
    if(provider==='PAYPAL'&&!rate)throw new ApiError(503,'Configura la conversión académica para PayPal.');
    let amount;
    try { amount=provider==='PAYPAL'?convertPenToUsd(dinero(order.total),rate):dinero(order.total); }
    catch { throw new ApiError(409,'El importe es demasiado pequeño para esta pasarela.'); }
    if(amount>99_999_999)throw new ApiError(409,'El importe supera el límite de la pasarela. Selecciona menos obligaciones.');
    return {provider,amount,currency:provider==='PAYPAL'?'USD':'PEN',exchangeRate:provider==='PAYPAL'?rate.label:null};
  }
  function view(checkout){
    return {provider:checkout.proveedor,status:checkout.estado,amount:dinero(checkout.monto),currency:checkout.moneda,exchangeRate:checkout.cambio_numerador?String(Number(checkout.cambio_numerador)/Number(checkout.cambio_denominador)):null,url:checkout.url_pago||null,providerId:checkout.proveedor_id||null,transactionId:checkout.transaccion_id||null};
  }
  async function detail(actor,id){
    const order=await owned(pool,actor,id),[checkout]=await rows(pool,'SELECT *,UNIX_TIMESTAMP(creado_en)*1000 AS creado_ms FROM checkout_municipal WHERE orden_id=?',[order.id]);
    if(checkout)return view(checkout);
    if(order.metodo_pago==='LOCAL'||order.origen_pago==='ACADEMIC_SEED')return null;
    return {...quotation(order),status:'NOT_STARTED',url:null};
  }
  async function claim(actor,id,operation){
    return transaccion(pool,async db=>{
      const order=await owned(db,actor,id,true),[existing]=await rows(db,'SELECT *,UNIX_TIMESTAMP(creado_en)*1000 AS creado_ms FROM checkout_municipal WHERE orden_id=? FOR UPDATE',[order.id]);
      if(order.estado==='PAID')return {order,checkout:existing,done:true};
      if(order.estado!=='PENDING'||!existing&&Number(order.expira)<=Date.now())throw new ApiError(409,'La orden ya no admite pagos. Genera una nueva orden.');
      if(!available(order.metodo_pago))throw new ApiError(503,'Esta pasarela no está disponible en este momento.');
      if(existing){
        if(Number(existing.lease_hasta||0)>Date.now())throw new ApiError(409,'La pasarela está procesando otra solicitud. Actualiza el estado en unos segundos.');
        if(operation==='create'&&existing.operacion&&existing.operacion!=='create')throw new ApiError(409,'Hay una confirmación pendiente. Actualiza el estado de la orden.');
        if(operation==='create'&&existing.url_pago)return {order,checkout:existing,done:true};
        if(operation!=='create'&&!existing.proveedor_id)throw new ApiError(409,'Reintenta iniciar el pago para recuperar la sesión de la pasarela.');
        if(existing.operacion==='create'&&operation!=='create')throw new ApiError(409,'Primero recupera la sesión mediante Iniciar pago.');
        if(existing.operacion==='capture'&&operation==='verify')operation='capture';
        if(operation==='create'&&Date.now()-Number(existing.creado_ms)>5*3600000)throw new ApiError(409,'Esta sesión requiere revisión antes de iniciar otro intento.');
      }
      const token=randomUUID();let checkout=existing;
      if(!checkout){
        if(operation!=='create')return {order,done:true};
        const quote=quotation(order);
        await db.execute('INSERT INTO checkout_municipal(orden_id,proveedor,monto,moneda,cambio_numerador,cambio_denominador)VALUES(?,?,?,?,?,?)',[order.id,quote.provider,quote.amount,quote.currency,quote.provider==='PAYPAL'?rate.numerator:null,quote.provider==='PAYPAL'?rate.denominator:null]);
        [checkout]=await rows(db,'SELECT *,UNIX_TIMESTAMP(creado_en)*1000 AS creado_ms FROM checkout_municipal WHERE orden_id=?',[order.id]);
        await db.execute("UPDATE ordenes_municipales SET origen_pago='SANDBOX',expira=? WHERE id=?",[Number(checkout.creado_ms)+23*3600000+5*60000,order.id]);
      }
      await db.execute('UPDATE checkout_municipal SET operacion=?,lease_token=?,lease_hasta=? WHERE orden_id=?',[operation,token,Date.now()+90000,order.id]);
      return {order,checkout,token,operation};
    });
  }
  // Los parámetros de creación deben ser idénticos al reintentar tras un timeout.
  const externalInput=(order,checkout)=>({orderId:order.id,provider:checkout.proveedor,providerId:checkout.proveedor_id,amount:dinero(checkout.monto),currency:checkout.moneda,idempotencyKey:order.id,expiresAt:Number(checkout.creado_ms)+23*3600000,returnUrl:`${frontend.origin}/mi-cuenta/pagos/${order.id}?resultado=exito&proveedor=${checkout.proveedor}`,cancelUrl:`${frontend.origin}/mi-cuenta/pagos/${order.id}?resultado=cancelado&proveedor=${checkout.proveedor}`});
  async function release(id,token,operation,uncertain,awaitingApproval=false){
    await pool.execute("UPDATE checkout_municipal SET estado=CASE WHEN ? THEN 'UNCERTAIN' WHEN ? AND estado='UNCERTAIN' THEN 'READY' ELSE estado END,operacion=?,lease_token=NULL,lease_hasta=0 WHERE orden_id=? AND lease_token=?",[uncertain,awaitingApproval,uncertain&&operation!=='verify'?operation:null,id,token]);
  }
  async function settle(id,evidence,requestId){
    if(evidence.status==='PAID')return municipal.confirmarPasarela(id,{...evidence,requestId});
    if(['EXPIRED','FAILED'].includes(evidence.status))await transaccion(pool,async db=>{
      const[order]=await rows(db,'SELECT * FROM ordenes_municipales WHERE id=? FOR UPDATE',[id]);
      const[checkout]=await rows(db,'SELECT *,UNIX_TIMESTAMP(creado_en)*1000 AS creado_ms FROM checkout_municipal WHERE orden_id=? FOR UPDATE',[id]);
      if(!order||!checkout||order.estado!=='PENDING'||checkout.proveedor!==evidence.provider)return;
      if(checkout.proveedor_id!==evidence.providerId||dinero(checkout.monto)!==evidence.amount||checkout.moneda!==evidence.currency)throw new ApiError(409,'La respuesta de la pasarela no coincide con la orden.');
      await db.execute('UPDATE checkout_municipal SET estado=?,operacion=NULL,lease_token=NULL,lease_hasta=0 WHERE orden_id=?',[evidence.status,id]);
      await db.execute('UPDATE ordenes_municipales SET estado=? WHERE id=?',[evidence.status,id]);await db.execute('DELETE FROM reservas_obligaciones WHERE orden_id=?',[id]);
      await db.execute('INSERT INTO auditoria(id,accion,recurso,recurso_id,resumen,request_id)VALUES(?,?,?,?,?,?)',[randomUUID(),evidence.status==='EXPIRED'?'ORDER_EXPIRED':'PAYMENT_FAILED','orden',id,JSON.stringify({source:'SANDBOX',provider:checkout.proveedor}),requestId||null]);
    });
  }
  async function execute(actor,id,operation){
    requireEnabled();const job=await claim(actor,id,operation);
    // Una URL antigua puede haber expirado o recibido el pago desde otra pestaña.
    if(job.done&&operation==='create'&&job.checkout?.url_pago&&job.order.estado==='PENDING')return execute(actor,id,'verify');
    if(job.done)return {order:await municipal.obtenerOrden(actor,id),checkout:job.checkout?view(job.checkout):null};
    const {order,checkout,token}=job;operation=job.operation;
    try{
      const input=externalInput(order,checkout);
      if(operation==='create'){
        const result=await gateways.create(input);
        await transaccion(pool,async db=>{
          await rows(db,'SELECT id FROM ordenes_municipales WHERE id=? FOR UPDATE',[id]);
          const[current]=await rows(db,'SELECT lease_token FROM checkout_municipal WHERE orden_id=? FOR UPDATE',[id]);
          if(current?.lease_token!==token)throw new ApiError(409,'Otra solicitud está recuperando la sesión de pago.');
          await db.execute("UPDATE checkout_municipal SET proveedor_id=?,url_pago=?,estado='READY',operacion=NULL,lease_token=NULL,lease_hasta=0 WHERE orden_id=?",[result.providerId,result.url,id]);
        });
      }else{
        const result=operation==='capture'?await gateways.capture(input):await gateways.verify(input);
        await settle(id,{...result,provider:checkout.proveedor},actor.requestId);
        const awaitingApproval=checkout.proveedor==='PAYPAL'&&result.awaitingApproval===true;
        await release(id,token,operation,result.status==='PENDING'&&operation==='capture'&&!awaitingApproval,awaitingApproval);
      }
      return {order:await municipal.obtenerOrden(actor,id),checkout:await detail(actor,id)};
    }catch(error){await release(id,token,operation,true);throw error instanceof ApiError?error:new ApiError(502,'No se pudo confirmar la respuesta de la pasarela. Reintenta la misma operación.');}
  }
  // La revisión de fondo solo consulta. No crea sesiones ni inicia capturas.
  async function refresh(row,requestId) {
    const payment={orderId:row.orden_id,provider:row.proveedor,providerId:row.proveedor_id,
      amount:dinero(row.monto),currency:row.moneda};
    const evidence=await gateways.verify(payment);
    await settle(row.orden_id,{...evidence,provider:row.proveedor},requestId);
    return evidence.status;
  }
  async function reviewPending() {
    if(!enabled) return [];
    const pending=await rows(pool,`SELECT c.* FROM checkout_municipal c
      JOIN ordenes_municipales o ON o.id=c.orden_id
      WHERE o.estado='PENDING' AND o.origen_pago='SANDBOX' AND c.proveedor_id IS NOT NULL
      AND COALESCE(c.lease_hasta,0) < ? AND c.actualizado_en < NOW() - INTERVAL 5 MINUTE
      ORDER BY c.actualizado_en LIMIT 25`,[Date.now()]);
    const statuses=[];
    for(const row of pending){
      try { statuses.push(await refresh(row,randomUUID())); }
      catch { statuses.push('REVIEW'); }
      await pool.execute("UPDATE checkout_municipal SET actualizado_en=NOW() WHERE orden_id=? AND COALESCE(lease_hasta,0)<? AND estado IN ('READY','UNCERTAIN')",[row.orden_id,Date.now()]);
    }
    return statuses;
  }
  async function paypalWebhook(headers,event,requestId){
    requireEnabled();
    await gateways.verifyPaypalEvent(headers,event);
    const approved=event.event_type==='CHECKOUT.ORDER.APPROVED';
    if(!approved&&!['PAYMENT.CAPTURE.COMPLETED','PAYMENT.CAPTURE.DECLINED','PAYMENT.CAPTURE.PENDING'].includes(event.event_type))return {ignored:true};
    const reference=approved?event.resource?.id:event.resource?.supplementary_data?.related_ids?.order_id;
    if(!reference) throw new ApiError(400,'Falta referencia de PayPal.');
    const [row]=await rows(pool,"SELECT c.*,o.estado AS order_status FROM checkout_municipal c JOIN ordenes_municipales o ON o.id=c.orden_id WHERE c.proveedor='PAYPAL' AND c.proveedor_id=? AND o.origen_pago='SANDBOX'",[reference]);
    if(!row) throw new ApiError(409,'Orden pendiente de vinculación.');
    if(row.order_status!=='PENDING') return {received:true};
    const input={orderId:row.orden_id,provider:'PAYPAL',providerId:reference,amount:dinero(row.monto),currency:row.moneda};
    // Solo un aviso de aprobación verificado puede completar la captura del comprador.
    if(approved){
      const evidence=await gateways.capture(input);
      await settle(row.orden_id,{...evidence,provider:'PAYPAL'},requestId);
    } else await refresh(row,requestId);
    return {received:true};
  }
  async function webhook(raw,signature,requestId){
    requireEnabled();const event=gateways.verifyStripeEvent(raw,signature);
    if(!['checkout.session.completed','checkout.session.async_payment_succeeded','checkout.session.async_payment_failed','checkout.session.expired'].includes(event.type))return {ignored:true};
    const session=event.data?.object,id=session?.metadata?.municipal_order_id;
    if(!id)return {ignored:true};uuid(id);
    const[checkout]=await rows(pool,"SELECT c.*,o.id FROM checkout_municipal c JOIN ordenes_municipales o ON o.id=c.orden_id WHERE c.orden_id=? AND c.proveedor='STRIPE'",[id]);
    if(!checkout&&!(await rows(pool,'SELECT id FROM ordenes_municipales WHERE id=?',[id])).length)return {ignored:true};
    if(!checkout||checkout.proveedor_id!==session.id)throw new ApiError(409,'La sesión aún no está disponible para confirmar el evento.');
    if(checkout.estado==='PAID')return {received:true};
    const result=await gateways.verify({orderId:id,provider:'STRIPE',providerId:checkout.proveedor_id,amount:dinero(checkout.monto),currency:checkout.moneda});
    await settle(id,{...result,provider:'STRIPE'},requestId);return {received:true};
  }
  return {
    options:()=>({enabled,environment:'sandbox',methods:['STRIPE','PAYPAL'].map(code=>({code,label:paymentMethods[code],available:available(code),currency:code==='PAYPAL'?'USD':'PEN',exchangeRate:code==='PAYPAL'?rate?.label:null}))}),
    verifyReturn: (actor,id,body)=>{
      requireEnabled();
      return municipal.devolver(actor,id,body,payment=>gateways.fullRefund(payment));
    },
    detail,start:(actor,id)=>execute(actor,id,'create'),verify:(actor,id)=>execute(actor,id,'verify'),
    capture:(actor,id)=>execute(actor,id,'capture'),webhook,paypalWebhook,reviewPending,
  };
}
