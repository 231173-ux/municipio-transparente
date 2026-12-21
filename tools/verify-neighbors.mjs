// Navegador sin capturas. Historial semilla de solo lectura y pagos con fixtures propios.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { createServer } from 'vite';
import { crearPool } from '../backend/database/connection.js';
import { crearAplicacionPersistente } from '../backend/database/application.js';
import { hashearClave } from '../backend/services/passwords.js';
const require=createRequire(import.meta.url),{chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const pool=crearPool(),user=randomUUID(),tax=randomUUID(),debts=[],states=new Map(),errors=[],checks=[];
let server,appPool,vite,browser;
const adapters={configuration:{stripe:{available:true,webhook:true},paypal:{available:true}},
  async create(p){const state={status:'PENDING',providerId:`${p.provider==='STRIPE'?'cs_test_':'pp_'}${p.orderId.replaceAll('-','')}`,amount:p.amount,currency:p.currency};states.set(p.orderId,state);return {providerId:state.providerId,url:p.provider==='STRIPE'?'https://checkout.stripe.com/c/pay/browser':'https://www.sandbox.paypal.com/checkoutnow?token=browser'};},
  async verify(p){return {...states.get(p.orderId)};},
  async capture(p){const state=states.get(p.orderId);if(state.approved){state.status='PAID';state.transactionId=`ui-${p.orderId}`;return {...state};}return {...state,awaitingApproval:true};},verifyStripeEvent(){throw new Error('No usado');}
};
try{
  process.env.MUNICIPAL_SANDBOX_PAYMENTS='true';process.env.PAYPAL_PEN_PER_USD='3.80';
  await pool.execute('INSERT INTO usuarios(id,nombre,password_hash,rol)VALUES(?,?,?,?)',[user,`ui-pay-${user.slice(0,8)}`,await hashearClave('Ciudadano2026!'),'ciudadano']);
  await pool.execute('INSERT INTO contribuyentes(id,nombre,referencia)VALUES(?,?,?)',[tax,'Titular de recorrido de pagos',`UI-${tax}`]);
  const [[staff]]=await pool.execute("SELECT id FROM usuarios WHERE rol='administrador' AND activo=TRUE LIMIT 1");
  await pool.execute('INSERT INTO vinculos_contribuyentes(usuario_id,contribuyente_id,verificado_por)VALUES(?,?,?)',[user,tax,staff.id]);
  const [[concept]]=await pool.execute("SELECT id FROM conceptos_cobro WHERE codigo='PREDIAL'");
  for(let n=0;n<2;n++){const id=randomUUID();debts.push(id);await pool.execute('INSERT INTO obligaciones(id,contribuyente_id,concepto_id,periodo,principal,total,saldo,vencimiento,referencia)VALUES(?,?,?,?,?,?,?,?,?)',[id,tax,concept.id,`UI-PAGO-${n+1}`,24000,24000,24000,'2027-12-31',`UI-${id}`]);}
  for(let n=0;n<21;n++){const id=randomUUID();debts.push(id);await pool.execute('INSERT INTO obligaciones(id,contribuyente_id,concepto_id,periodo,principal,total,saldo,vencimiento,referencia)VALUES(?,?,?,?,?,?,?,?,?)',[id,tax,concept.id,`PAGINA-${n}`,3800,3800,3800,'2028-12-31',`UI-${id}`]);}
  const origins=[];const app=await crearAplicacionPersistente({origenes:origins,adaptadores:adapters});appPool=app.pool;
  server=app.app.listen(0,'127.0.0.1');await once(server,'listening');
  vite=await createServer({server:{host:'127.0.0.1',port:0},define:{'import.meta.env.VITE_API_URL':JSON.stringify(`http://127.0.0.1:${server.address().port}/api`)}});
  await vite.listen();const base=`http://127.0.0.1:${vite.httpServer.address().port}`;origins.push(base);
  browser=await chromium.launch({headless:true,...(process.env.BROWSER_EXECUTABLE?{executablePath:process.env.BROWSER_EXECUTABLE}:{channel:'msedge'})});
  const context=await browser.newContext(),page=await context.newPage();page.setDefaultTimeout(15000);page.on('pageerror',error=>errors.push(error.message));page.on('console',message=>{if(message.type()==='error')errors.push(message.text());});
  async function login(username,password,admin=false){await context.clearCookies();await page.goto(`${base}${admin?'/admin/login':'/login'}`);await page.getByLabel(admin?'Nombre de usuario':'Usuario',{exact:true}).fill(username);await page.getByLabel('Contraseña',{exact:true}).fill(password);await page.getByRole('button',{name:admin?'Ingresar al panel':'Iniciar sesión',exact:true}).click();await page.waitForURL(admin?'**/admin':'**/mi-cuenta');}
  for(const n of [1,2]){
    await login(`vecino${n}`,'Vecino2026!');await page.getByRole('heading',{name:`Hola, Vecino ${n}`,exact:true}).waitFor();
    await page.getByRole('navigation',{name:'Cuenta ciudadana'}).getByRole('link',{name:'Mis pagos',exact:true}).click();
    await page.getByRole('heading',{name:'Pagos registrados',exact:true}).waitFor();
    await page.getByRole('heading',{name:'PREDIAL',exact:true}).waitFor();await page.getByRole('heading',{name:'ARBITRIOS',exact:true}).waitFor();
    assert.equal(await page.getByText('Tarjeta · Stripe · Historial inicial',{exact:true}).count(),1);assert.equal(await page.getByText('PayPal · Historial inicial',{exact:true}).count(),1);
    await page.getByRole('button',{name:'Vista previa de constancia'}).first().click();await page.getByRole('heading',{name:'Constancia de pago',exact:true}).waitFor();
    for(const width of [375,768,1440]){await page.setViewportSize({width,height:1000});assert.ok(await page.evaluate(()=>globalThis.document.documentElement.scrollWidth<=globalThis.innerWidth+1));}
    checks.push(`Vecino ${n}: identidad, predial/arbitrios, Stripe/PayPal, constancia y responsive`);
  }
  await login(process.env.ADMIN_USER,process.env.ADMIN_PASSWORD,true);await page.goto(`${base}/mi-cuenta`);await page.waitForURL('**/login');await page.getByRole('heading',{name:'Acceso ciudadano',exact:true}).waitFor();await page.getByText('Tu sesión actual es administrativa.',{exact:false}).waitFor();checks.push('La sesión administrativa no entra como ciudadano');
  await login(`ui-pay-${user.slice(0,8)}`,'Ciudadano2026!');
  const pendingResponse=await page.request.post(`http://127.0.0.1:${server.address().port}/api/v1/payment-orders`,{headers:{'Idempotency-Key':randomUUID()},data:{obligationIds:[debts.at(-1)],paymentChannel:'DEMO',paymentMethod:'PAYPAL'}});assert.equal(pendingResponse.status(),201);
  await page.goto(`${base}/mi-cuenta/obligaciones`);
  const basket=page.getByRole('complementary',{name:'Cesta de obligaciones',exact:true});
  await page.getByRole('button',{name:/Añadir.*UI-PAGO-1.*a la cesta/}).waitFor();
  assert.equal(await page.getByRole('button',{name:'Pagar con tarjeta',exact:true}).isDisabled(),true);
  assert.equal(await page.getByRole('button',{name:'Generar orden',exact:true}).count(),0);
  await page.getByRole('button',{name:/Añadir.*UI-PAGO-1.*a la cesta/}).click();
  await page.getByRole('button',{name:'Siguiente',exact:true}).click();
  await page.getByRole('button',{name:'Anterior',exact:true}).waitFor({state:'visible'});
  await page.getByRole('button',{name:/Añadir.*UI-PAGO-1.*a la cesta/}).waitFor({state:'hidden'});
  assert.equal(await basket.locator('.basket-items > li').count(),1);
  await page.getByRole('button',{name:'Anterior',exact:true}).click();await page.getByRole('button',{name:/Quitar.*UI-PAGO-1/}).first().waitFor();
  await page.getByLabel('Buscar',{exact:true}).fill('UI-PAGO-2');await page.getByRole('button',{name:'Aplicar filtros',exact:true}).click();
  await page.getByRole('button',{name:/Añadir.*UI-PAGO-2.*a la cesta/}).waitFor();assert.equal(await basket.locator('.basket-items > li').count(),1);
  await page.getByRole('button',{name:/Añadir.*UI-PAGO-2.*a la cesta/}).click();assert.equal(await basket.locator('.basket-items > li').count(),2);
  await page.getByRole('button',{name:'Limpiar filtros',exact:true}).click();
  await page.getByRole('button',{name:/Quitar.*UI-PAGO-2/}).first().waitFor();
  checks.push('Cesta: conserva dos obligaciones entre páginas y filtros; evita el paso manual de orden');
  for(const width of [320,375,768,1024,1366,1440]){
    await page.setViewportSize({width,height:850});const dock=page.locator('.basket-dock');assert.equal(await dock.isVisible(),true);
    assert.ok(await page.evaluate(()=>globalThis.document.documentElement.scrollWidth<=globalThis.innerWidth+1));
    const box=await dock.boundingBox();assert.ok(box.y+box.height<=851);
  }
  await page.setViewportSize({width:375,height:850});await page.locator('.basket-dock-summary').click();const drawer=page.getByRole('dialog',{name:'Revisar cesta de obligaciones'});await drawer.waitFor();
  await drawer.getByRole('radio',{name:/Cuenta PayPal/}).check();await drawer.getByText(/126.32/).waitFor();await page.keyboard.press('Escape');await drawer.waitFor({state:'hidden'});
  assert.equal(await page.locator('.basket-dock').getByRole('button',{name:'Pagar con PayPal',exact:true}).isEnabled(),true);
  await page.locator('.basket-dock-summary').click();await drawer.getByRole('button',{name:'Vaciar cesta',exact:true}).click();await drawer.getByRole('button',{name:'Cerrar cesta'}).click();
  await page.setViewportSize({width:1440,height:1000});checks.push('Móvil: total y pago fijos, cesta modal, cambio de método y cierre por teclado');
  for(const [i,method] of ['STRIPE','PAYPAL'].entries()){
    await page.goto(`${base}/mi-cuenta/obligaciones`);
    const add=page.getByRole('button',{name:new RegExp(`Añadir.*UI-PAGO-${i+1}.*a la cesta`)});await add.click();
    await page.getByRole('radio',{name:method==='STRIPE'?/Tarjeta · Stripe/:/Cuenta PayPal/}).check();
    if(method==='PAYPAL'){await page.getByRole('complementary',{name:'Cesta de obligaciones',exact:true}).getByText(/63.16/).waitFor();}
    const hostname=method==='STRIPE'?'checkout.stripe.com':'www.sandbox.paypal.com';await page.route(`https://${hostname}/**`,route=>route.fulfill({contentType:'text/html',body:'<title>Pasarela aislada del recorrido</title><p>Recorrido técnico sin cargos</p>'}));
    await page.getByRole('button',{name:method==='STRIPE'?'Pagar con tarjeta':'Pagar con PayPal',exact:true}).click();await page.waitForURL(`https://${hostname}/**`);
    const [order]=await pool.execute('SELECT id FROM ordenes_municipales WHERE usuario_id=? ORDER BY creada_en DESC LIMIT 1',[user]);const orderId=order[0].id;
    if(method==='PAYPAL'){
      await page.goto(`${base}/mi-cuenta/pagos/${orderId}`);
      await page.getByRole('button',{name:'Verificar pago',exact:true}).click();await page.getByText(/PayPal todavía no ha confirmado el pago/).waitFor();
      const [[unpaid]]=await pool.execute('SELECT COUNT(*) n FROM pagos_municipales WHERE orden_id=?',[orderId]);assert.equal(Number(unpaid.n),0);
      await page.getByRole('button',{name:'Ir a PayPal',exact:true}).click();await page.waitForURL(`https://${hostname}/**`);
      await page.goto(`${base}/mi-cuenta/pagos/${orderId}`);await page.getByRole('button',{name:'Verificar pago',exact:true}).waitFor();
      states.get(orderId).approved=true;
      await page.getByRole('button',{name:'Verificar pago',exact:true}).click();
    }else{
      Object.assign(states.get(orderId),{status:'PAID',transactionId:`ui-${orderId}`});await page.goto(`${base}/mi-cuenta/pagos/${orderId}?resultado=exito&proveedor=${method}`);
    }
    await page.getByText('Pago registrado correctamente.',{exact:true}).waitFor();await page.getByRole('button',{name:'Vista previa de constancia',exact:true}).click();await page.getByRole('heading',{name:'Constancia de pago',exact:true}).waitFor();
    assert.equal(await page.getByRole('button',{name:'Confirmar pago',exact:true}).count(),0);await page.reload();await page.getByText('Pago registrado correctamente.',{exact:true}).waitFor();checks.push(`${method}: cesta, pago directo, retorno verificado, constancia y recarga`);
  }
  await page.goto(`${base}/mi-cuenta/obligaciones`);await page.getByLabel('Buscar',{exact:true}).fill('PAGINA-20');await page.getByRole('button',{name:'Aplicar filtros',exact:true}).click();await page.getByRole('link',{name:'Retomar pago con PayPal',exact:true}).waitFor();assert.equal(await page.getByRole('button',{name:'Siguiente',exact:true}).count(),0);checks.push('Obligación reservada: retoma su pago pendiente y evita un segundo cobro');
  assert.deepEqual(errors,[]);console.log(JSON.stringify({passed:checks.length,checks,errors},null,2));
}finally{
  await browser?.close();await vite?.close();if(server)await new Promise(resolve=>{server.close(resolve);server.closeAllConnections();});await appPool?.end();
  const [orders]=await pool.execute('SELECT id FROM ordenes_municipales WHERE usuario_id=?',[user]);
  for(const order of orders){const [payments]=await pool.execute('SELECT id FROM pagos_municipales WHERE orden_id=?',[order.id]);for(const p of payments){await pool.execute('DELETE FROM constancias WHERE pago_id=?',[p.id]);await pool.execute('DELETE FROM aplicaciones_pago WHERE pago_id=?',[p.id]);await pool.execute('DELETE FROM auditoria WHERE recurso_id=?',[p.id]);}for(const table of ['checkout_municipal','pagos_municipales','intentos_municipales','reservas_obligaciones','orden_detalles'])await pool.execute(`DELETE FROM ${table} WHERE orden_id=?`,[order.id]);await pool.execute('DELETE FROM auditoria WHERE recurso_id=?',[order.id]);await pool.execute('DELETE FROM ordenes_municipales WHERE id=?',[order.id]);}
  for(const id of debts)await pool.execute('DELETE FROM obligaciones WHERE id=?',[id]);await pool.execute('DELETE FROM vinculos_contribuyentes WHERE usuario_id=?',[user]);await pool.execute('DELETE FROM contribuyentes WHERE id=?',[tax]);await pool.execute('DELETE FROM auditoria WHERE actor_id=?',[user]);await pool.execute('DELETE FROM usuarios WHERE id=?',[user]);await pool.end();
}
