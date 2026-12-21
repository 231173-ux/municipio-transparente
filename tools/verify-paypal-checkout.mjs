// Checkout alojado PayPal sandbox. --check comprueba la conexión sin aprobar/capturar.
// Sin capturas de pantalla; nunca imprime credenciales del comercio ni del comprador.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { crearPool } from '../backend/database/connection.js';
import { hashearClave } from '../backend/services/passwords.js';
import { crearCriptografia } from '../backend/services/receiptCrypto.js';

const checkOnly=process.argv.includes('--check');
if(process.env.NODE_ENV==='production'||process.env.PAYMENT_MODE!=='SIMULATION'||process.env.PAYPAL_BASE_URL!=='https://api-m.sandbox.paypal.com')throw new Error('Este recorrido exige PayPal sandbox fuera de producción.');
if(!process.env.PAYPAL_CLIENT_ID||!process.env.PAYPAL_CLIENT_SECRET)throw new Error('Configura las credenciales sandbox del comercio en .env.');
if(!checkOnly&&(!process.env.PAYPAL_SANDBOX_BUYER_EMAIL||!process.env.PAYPAL_SANDBOX_BUYER_PASSWORD))throw new Error('Falta la cuenta Personal sandbox: PAYPAL_SANDBOX_BUYER_EMAIL y PAYPAL_SANDBOX_BUYER_PASSWORD en .env. Usa --check para verificar la conexión sin aprobar un pago.');
const require=createRequire(import.meta.url),{chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const pool=crearPool(),user=randomUUID(),tax=randomUUID(),debt=randomUUID(),password=`QA-${randomUUID()}`;
const username=`paypal-ui-${user.slice(0,8)}`,base=process.env.FRONTEND_URL||'http://127.0.0.1:5173';
let browser,page,phase='inicialización',approvalSent=false,completed=false;
try{
  await pool.execute('INSERT INTO usuarios(id,nombre,password_hash,rol)VALUES(?,?,?,?)',[user,username,await hashearClave(password),'ciudadano']);
  await pool.execute('INSERT INTO contribuyentes(id,nombre,referencia)VALUES(?,?,?)',[tax,'Titular temporal de verificación PayPal',`QA-${tax}`]);
  const [[staff]]=await pool.execute("SELECT id FROM usuarios WHERE rol='administrador' AND activo=TRUE LIMIT 1");
  await pool.execute('INSERT INTO vinculos_contribuyentes(usuario_id,contribuyente_id,verificado_por)VALUES(?,?,?)',[user,tax,staff.id]);
  const [[concept]]=await pool.execute("SELECT id FROM conceptos_cobro WHERE codigo='PREDIAL'");
  await pool.execute('INSERT INTO obligaciones(id,contribuyente_id,concepto_id,periodo,principal,total,saldo,vencimiento,referencia)VALUES(?,?,?,?,?,?,?,?,?)',[debt,tax,concept.id,'QA-PAYPAL',3800,3800,3800,'2027-12-31',`QA-${debt}`]);
  browser=await chromium.launch({headless:true,...(process.env.BROWSER_EXECUTABLE?{executablePath:process.env.BROWSER_EXECUTABLE}:{channel:'msedge'})});
  page=await browser.newPage({viewport:{width:1440,height:1000}});page.setDefaultTimeout(20000);
  phase='acceso ciudadano';await page.goto(`${base}/login`);await page.getByLabel('Usuario',{exact:true}).fill(username);await page.getByLabel('Contraseña',{exact:true}).fill(password);await page.getByRole('button',{name:'Iniciar sesión',exact:true}).click();await page.waitForURL('**/mi-cuenta');
  phase='cesta';await page.goto(`${base}/mi-cuenta/obligaciones`);await page.getByRole('button',{name:/Añadir.*QA-PAYPAL.*a la cesta/}).click();await page.getByRole('radio',{name:/Cuenta PayPal/}).check();
  await page.getByRole('complementary',{name:'Cesta de obligaciones',exact:true}).getByText(/10.00/).waitFor();
  phase='apertura de PayPal';await page.getByRole('button',{name:'Pagar con PayPal',exact:true}).click();await page.waitForURL('https://www.sandbox.paypal.com/**',{timeout:45000});
  const email=page.locator('#email, input[name="login_email"], input[autocomplete="username"]').first();await email.waitFor({state:'visible',timeout:45000});
  const [[quote]]=await pool.execute('SELECT c.*,o.total,o.estado FROM checkout_municipal c JOIN ordenes_municipales o ON o.id=c.orden_id WHERE o.usuario_id=?',[user]);
  assert.equal(quote.proveedor,'PAYPAL');assert.equal(Number(quote.monto),1000);assert.equal(quote.moneda,'USD');assert.equal(Number(quote.total),3800);assert.equal(quote.estado,'PENDING');assert.equal(Number(quote.cambio_numerador)/Number(quote.cambio_denominador),3.8);
  console.log('PayPal: la cesta abrió la página oficial sandbox; S/ 38.00 = USD 10.00, cambio fijo 3.80.');
  if(checkOnly){
    const [[count]]=await pool.execute('SELECT COUNT(*) n FROM pagos_municipales WHERE orden_id=?',[quote.orden_id]);assert.equal(Number(count.n),0);
    console.log('PayPal: cuenta del comercio validada, aprobación del comprador pendiente; sin captura ni abono.');
  }else{
    phase='inicio de sesión del comprador';await email.fill(process.env.PAYPAL_SANDBOX_BUYER_EMAIL);
    const secret=page.locator('#password, input[name="login_password"]').first();
    if(!await secret.isVisible())await page.locator('#btnNext').click();
    await secret.fill(process.env.PAYPAL_SANDBOX_BUYER_PASSWORD);await page.locator('#btnLogin').click();
    phase='aprobación del comprador';
    const approve=page.locator('#payment-submit-btn, #confirmButtonTop').or(page.getByRole('button',{name:/^(Pay Now|Agree.*Pay|Complete Purchase|Pagar ahora|Aceptar y pagar|Completar compra)$/i})).first();
    await approve.waitFor({state:'visible',timeout:45000});
    const host=new URL(page.url()).hostname;assert.ok(['www.sandbox.paypal.com','sandbox.paypal.com'].includes(host));
    approvalSent=true;await approve.click();
    phase='retorno y captura';await page.waitForURL(`${base}/mi-cuenta/pagos/**`,{timeout:60000});await page.getByText('Pago registrado correctamente.',{exact:true}).waitFor({timeout:30000});
    const [[payment]]=await pool.execute('SELECT p.*,o.metodo_pago,o.origen_pago,c.documento FROM pagos_municipales p JOIN ordenes_municipales o ON o.id=p.orden_id JOIN constancias c ON c.pago_id=p.id WHERE o.id=? AND o.usuario_id=?',[quote.orden_id,user]);
    assert.ok(payment);assert.equal(payment.estado,'CONFIRMED');assert.equal(payment.metodo_pago,'PAYPAL');assert.equal(payment.origen_pago,'SANDBOX');assert.equal(Number(payment.monto),3800);
    const signed=typeof payment.documento==='string'?JSON.parse(payment.documento):payment.documento,payload=JSON.parse(signed.payload);assert.equal(crearCriptografia().verificar(signed),true);assert.equal(payload.gateway.currency,'USD');assert.equal(payload.gateway.amount,1000);
    const [[balance]]=await pool.execute('SELECT saldo FROM obligaciones WHERE id=?',[debt]);assert.equal(Number(balance.saldo),0);
    await page.reload();await page.getByText('Pago registrado correctamente.',{exact:true}).waitFor();
    const [[count]]=await pool.execute('SELECT COUNT(*) n FROM pagos_municipales WHERE orden_id=?',[quote.orden_id]);assert.equal(Number(count.n),1);
    await mkdir('.test-results',{recursive:true});await writeFile('.test-results/paypal-checkout-confirmed.json',JSON.stringify({provider:'PAYPAL',environment:'sandbox',status:'PAID',amount:3800,currency:'PEN',receipt:signed},null,2));
    completed=true;console.log('PayPal: captura COMPLETED en sandbox, un único pago de S/ 38.00, saldo cero y constancia válida tras recargar.');
  }
}catch{
  // Los errores de automatización podrían incluir el contenido de fill(); no reenviarlos.
  throw new Error(`No se completó el recorrido PayPal en la fase «${phase}». Revisa las credenciales Personal sandbox o una verificación interactiva solicitada por PayPal.`);
}finally{
  await browser?.close();
  if(approvalSent&&!completed)console.log('Se conserva el fixture de QA para verificar la respuesta financiera antes de eliminarlo.');
  else{
    const [orders]=await pool.execute('SELECT id FROM ordenes_municipales WHERE usuario_id=?',[user]);
    for(const order of orders){
      const [payments]=await pool.execute('SELECT id FROM pagos_municipales WHERE orden_id=?',[order.id]);for(const p of payments){await pool.execute('DELETE FROM constancias WHERE pago_id=?',[p.id]);await pool.execute('DELETE FROM aplicaciones_pago WHERE pago_id=?',[p.id]);await pool.execute('DELETE FROM auditoria WHERE recurso_id=?',[p.id]);}
      for(const table of ['checkout_municipal','pagos_municipales','intentos_municipales','reservas_obligaciones','orden_detalles'])await pool.execute(`DELETE FROM ${table} WHERE orden_id=?`,[order.id]);await pool.execute('DELETE FROM auditoria WHERE recurso_id=?',[order.id]);await pool.execute('DELETE FROM ordenes_municipales WHERE id=?',[order.id]);
    }
    await pool.execute('DELETE FROM obligaciones WHERE id=?',[debt]);await pool.execute('DELETE FROM vinculos_contribuyentes WHERE usuario_id=?',[user]);await pool.execute('DELETE FROM contribuyentes WHERE id=?',[tax]);await pool.execute('DELETE FROM auditoria WHERE actor_id=?',[user]);await pool.execute('DELETE FROM usuarios WHERE id=?',[user]);
  }
  await pool.end();
}
