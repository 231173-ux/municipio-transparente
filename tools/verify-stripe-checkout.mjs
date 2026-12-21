// Recorrido completo con Checkout alojado y tarjeta sandbox. Sin capturas de pantalla.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { randomUUID } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import { crearPool } from '../backend/database/connection.js';
import { hashearClave } from '../backend/services/passwords.js';
import { crearCriptografia } from '../backend/services/receiptCrypto.js';
import { crearAdaptadoresMunicipales } from '../backend/services/municipalGateways.js';
if(process.env.NODE_ENV==='production'||process.env.PAYMENT_MODE!=='SIMULATION'||!process.env.STRIPE_SECRET_KEY?.startsWith('sk_test_'))throw new Error('Este recorrido exige Stripe test fuera de producción.');
const require=createRequire(import.meta.url),{chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const pool=crearPool(),user=randomUUID(),tax=randomUUID(),debt=randomUUID(),password=`QA-${randomUUID()}`;
const username=`stripe-ui-${user.slice(0,8)}`,base=process.env.FRONTEND_URL||'http://127.0.0.1:5173';
let browser,page,completed=false;
try{
  await pool.execute('INSERT INTO usuarios(id,nombre,password_hash,rol)VALUES(?,?,?,?)',[user,username,await hashearClave(password),'ciudadano']);
  await pool.execute('INSERT INTO contribuyentes(id,nombre,referencia)VALUES(?,?,?)',[tax,'Titular temporal de verificación Stripe',`QA-${tax}`]);
  const [[staff]]=await pool.execute("SELECT id FROM usuarios WHERE rol='administrador' AND activo=TRUE LIMIT 1");
  await pool.execute('INSERT INTO vinculos_contribuyentes(usuario_id,contribuyente_id,verificado_por)VALUES(?,?,?)',[user,tax,staff.id]);
  const [[concept]]=await pool.execute("SELECT id FROM conceptos_cobro WHERE codigo='PREDIAL'");
  await pool.execute('INSERT INTO obligaciones(id,contribuyente_id,concepto_id,periodo,principal,total,saldo,vencimiento,referencia)VALUES(?,?,?,?,?,?,?,?,?)',[debt,tax,concept.id,'QA-STRIPE',3800,3800,3800,'2027-12-31',`QA-${debt}`]);
  browser=await chromium.launch({headless:true,...(process.env.BROWSER_EXECUTABLE?{executablePath:process.env.BROWSER_EXECUTABLE}:{channel:'msedge'})});
  page=await browser.newPage({viewport:{width:1440,height:1000}});page.setDefaultTimeout(20000);
  await page.goto(`${base}/login`);await page.getByLabel('Usuario',{exact:true}).fill(username);await page.getByLabel('Contraseña',{exact:true}).fill(password);await page.getByRole('button',{name:'Iniciar sesión',exact:true}).click();await page.waitForURL('**/mi-cuenta');
  await page.goto(`${base}/mi-cuenta/obligaciones`);await page.getByRole('button',{name:/Añadir.*QA-STRIPE.*a la cesta/}).click();
  await page.getByRole('radio',{name:/Tarjeta · Stripe/}).check();await page.getByRole('button',{name:'Pagar con tarjeta',exact:true}).click();
  await page.waitForURL('https://checkout.stripe.com/**',{timeout:45000});console.log('Stripe: la cesta abrió Checkout alojado test.');
  await page.locator('input').first().waitFor({timeout:45000});
  async function fill(selector,value,required=true){for(const frame of page.frames()){const field=frame.locator(selector).first();if(await field.count()&&await field.isVisible()){await field.fill(value);return true;}}if(required)throw new Error(`No se encontró el campo de Checkout: ${selector}`);return false;}
  await fill('#email, input[autocomplete="email"]','vecino.sandbox@example.com');
  await fill('#cardNumber, input[autocomplete="cc-number"]','4242424242424242');
  await fill('#cardExpiry, input[autocomplete="cc-exp"]','1230');
  await fill('#cardCvc, input[autocomplete="cc-csc"]','123');
  await fill('#billingName, input[autocomplete="cc-name"]','Cuenta municipal académica',false);
  await fill('#billingPostalCode, input[autocomplete="postal-code"]','15001',false);
  console.log('Stripe: tarjeta sandbox y fecha futura completadas.');
  await page.getByRole('button',{name:/^(Pay|Pagar|Payer|Paga)\b/}).click();
  await page.waitForURL(`${base}/mi-cuenta/pagos/**`,{timeout:60000});
  await page.getByText('Pago registrado correctamente.',{exact:true}).waitFor({timeout:30000});
  const orderId=new URL(page.url()).pathname.split('/').at(-1);
  const [[payment]]=await pool.execute('SELECT p.*,o.metodo_pago,o.origen_pago,c.documento FROM pagos_municipales p JOIN ordenes_municipales o ON o.id=p.orden_id JOIN constancias c ON c.pago_id=p.id WHERE o.id=? AND o.usuario_id=?',[orderId,user]);
  assert.ok(payment);assert.equal(payment.estado,'CONFIRMED');assert.equal(payment.metodo_pago,'STRIPE');assert.equal(payment.origen_pago,'SANDBOX');assert.equal(Number(payment.monto),3800);
  const signed=typeof payment.documento==='string'?JSON.parse(payment.documento):payment.documento;assert.equal(crearCriptografia().verificar(signed),true);
  const [[balance]]=await pool.execute('SELECT saldo FROM obligaciones WHERE id=?',[debt]);assert.equal(Number(balance.saldo),0);
  await page.reload();await page.getByText('Pago registrado correctamente.',{exact:true}).waitFor();
  await writeFile('.test-results/stripe-checkout-confirmed.json',JSON.stringify({provider:'STRIPE',environment:'sandbox',status:'PAID',amount:3800,currency:'PEN',receipt:signed},null,2));
  completed=true;console.log('Stripe: PAID real en sandbox; S/ 38.00, saldo cero, constancia válida y persistencia tras recargar.');
}catch(error){
  if(page){const inputs=[];for(const frame of page.frames()){try{inputs.push(...await frame.locator('input,select').evaluateAll(nodes=>nodes.map(n=>({tag:n.tagName,id:n.id,name:n.name,type:n.type,placeholder:n.placeholder,required:n.required}))));}catch{/* Un iframe puede estar navegando. */}}
    console.log(JSON.stringify({host:new URL(page.url()).hostname,inputs,visibleText:(await page.locator('body').innerText().catch(()=>'' )).slice(0,2400)},null,2));}
  throw error;
}finally{
  await browser?.close();
  const [orders]=await pool.execute('SELECT o.id,c.proveedor_id,c.monto,c.moneda FROM ordenes_municipales o LEFT JOIN checkout_municipal c ON c.orden_id=o.id WHERE o.usuario_id=?',[user]);
  for(const order of orders){
    if(!completed&&order.proveedor_id){try{await crearAdaptadoresMunicipales().cancel({orderId:order.id,provider:'STRIPE',providerId:order.proveedor_id,amount:Number(order.monto),currency:order.moneda});}catch{/* No inventar un resultado financiero. */}}
    const [payments]=await pool.execute('SELECT id FROM pagos_municipales WHERE orden_id=?',[order.id]);
    for(const p of payments){await pool.execute('DELETE FROM constancias WHERE pago_id=?',[p.id]);await pool.execute('DELETE FROM aplicaciones_pago WHERE pago_id=?',[p.id]);await pool.execute('DELETE FROM auditoria WHERE recurso_id=?',[p.id]);}
    for(const table of ['checkout_municipal','pagos_municipales','intentos_municipales','reservas_obligaciones','orden_detalles'])await pool.execute(`DELETE FROM ${table} WHERE orden_id=?`,[order.id]);
    await pool.execute('DELETE FROM auditoria WHERE recurso_id=?',[order.id]);await pool.execute('DELETE FROM ordenes_municipales WHERE id=?',[order.id]);
  }
  await pool.execute('DELETE FROM obligaciones WHERE id=?',[debt]);await pool.execute('DELETE FROM vinculos_contribuyentes WHERE usuario_id=?',[user]);await pool.execute('DELETE FROM contribuyentes WHERE id=?',[tax]);await pool.execute('DELETE FROM auditoria WHERE actor_id=?',[user]);await pool.execute('DELETE FROM usuarios WHERE id=?',[user]);await pool.end();
}
