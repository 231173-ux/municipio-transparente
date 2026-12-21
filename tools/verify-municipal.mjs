// Recorrido del MVP con MySQL real y fixtures propios. No toma capturas.
// PLAYWRIGHT_MODULE permite usar el navegador de las herramientas sin instalar dependencias.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { createRequire } from 'node:module';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { resolve, join, dirname, basename } from 'node:path';
import { createServer } from 'vite';
import { crearPool } from '../backend/database/connection.js';
import { crearAplicacionPersistente } from '../backend/database/application.js';
import { hashearClave } from '../backend/services/passwords.js';
import { crearCriptografia } from '../backend/services/receiptCrypto.js';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const pool = crearPool();
const ids = Object.fromEntries(['citizen', 'staff', 'taxpayer', 'debt'].map(key => [key, randomUUID()]));
const username = `ui-${ids.citizen.slice(0, 12)}`;
const registeredName = `ui-reg-${ids.citizen.slice(0, 12)}`;
const staffname = `ui-${ids.staff.slice(0, 12)}`;
const createdName = `ui-created-${ids.staff.slice(0, 12)}`;
const importedDebts=[];
const password = 'PruebaMunicipal2026!';
const testRoot = resolve('.test-results');
const storageDir = join(testRoot,`browser-files-${ids.citizen}`);
const checks = [], errors = [], failures = [];
let browser, page, apiServer, vite, appPool, cacheDir;
try {
  const hash = await hashearClave(password);
  for (const [key, name, role] of [['citizen', username, 'ciudadano'], ['staff', staffname, 'administrador']]) {
    await pool.execute('INSERT INTO usuarios (id,nombre,password_hash,rol) VALUES (?,?,?,?)', [ids[key], name, hash, role]);
  }
  await pool.execute('INSERT INTO contribuyentes (id,nombre,referencia) VALUES (?,?,?)', [ids.taxpayer, 'Contribuyente ficticio UI', `UI-${ids.taxpayer}`]);
  await pool.execute('INSERT INTO vinculos_contribuyentes (usuario_id,contribuyente_id,verificado_por) VALUES (?,?,?)', [ids.citizen, ids.taxpayer, ids.staff]);
  const [[concept]] = await pool.execute('SELECT id FROM conceptos_cobro WHERE codigo=?', ['PREDIAL']);
  await pool.execute('INSERT INTO obligaciones (id,contribuyente_id,concepto_id,periodo,principal,total,saldo,vencimiento,referencia) VALUES (?,?,?,?,?,?,?,?,?)', [ids.debt, ids.taxpayer, concept.id, 'UI-2026', 12345, 12345, 12345, '2027-12-31', `UI-${ids.debt}`]);

  process.env.STORAGE_PATH=storageDir;
  process.env.MUNICIPAL_SANDBOX_PAYMENTS='false'; // Este recorrido verifica el motor local; las pasarelas tienen pruebas separadas.
  const origins = [];
  const app = await crearAplicacionPersistente({ origenes: origins, permitirPagosLocales: true }); appPool = app.pool;
  apiServer = app.app.listen(0, '127.0.0.1'); await once(apiServer, 'listening');
  await fs.mkdir(testRoot, { recursive: true }); cacheDir = await fs.mkdtemp(join(testRoot, 'municipal-vite-'));
  vite = await createServer({ cacheDir, server: { host: '127.0.0.1', port: 0 }, define: { 'import.meta.env.VITE_API_URL': JSON.stringify(`http://127.0.0.1:${apiServer.address().port}/api`) } });
  await vite.listen(); const base = `http://127.0.0.1:${vite.httpServer.address().port}`; origins.push(base);
  browser = await chromium.launch({ headless: true, ...(process.env.BROWSER_EXECUTABLE ? { executablePath: process.env.BROWSER_EXECUTABLE } : process.platform === 'win32' ? { channel: 'msedge' } : {}) });
  page = await browser.newPage({ viewport: { width: 1440, height: 1000 }, acceptDownloads: true });
  page.setDefaultTimeout(15000);
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  page.on('response', response => { if (response.status() >= 400) failures.push(`${response.status()} ${new URL(response.url()).pathname}`); });
  const heading = title => page.getByRole('heading', { name: title, exact: true }).waitFor();
  const citizenNav = name => page.getByRole('navigation', { name: 'Cuenta ciudadana' }).getByRole('link', { name, exact: true });
  const adminNav = name => page.getByRole('navigation', { name: 'Administración', exact: true }).getByRole('link', { name, exact: true });
  async function fits() {
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), `Desbordamiento en ${page.url()}`);
    const nav = page.getByRole('navigation', { name: 'Navegación principal', exact: true });
    if (await nav.isVisible()) {
      const box = await nav.boundingBox();
      assert.ok(box.x >= 0 && box.x + box.width <= page.viewportSize().width + 1, `Navegación fuera de pantalla a ${page.viewportSize().width}px`);
    }
  }
  for (const path of ['/', '/servicios', '/acceso-informacion', '/transparencia/ingresos', '/login']) {
    await page.goto(`${base}${path}`); await page.locator('h1').waitFor();
    for (const width of [320, 375, 768, 1024, 1440]) { await page.setViewportSize({ width, height: 1000 }); await fits(); }
  }
  checks.push('Portadas públicas y cuenta ciudadana: 320, 375, 768, 1024 y 1440 px');
  await page.getByRole('button', { name: 'Crear una cuenta', exact: true }).click(); await heading('Crear cuenta ciudadana');
  await page.getByLabel('Usuario', { exact: true }).fill(registeredName);
  await page.getByLabel('Contraseña', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Crear cuenta', exact: true }).click();
  await page.getByText('Cuenta creada. Inicia sesión con tus credenciales.', { exact: true }).waitFor();
  const [[registered]] = await pool.execute('SELECT id,rol,password_hash FROM usuarios WHERE nombre=?', [registeredName]);
  assert.equal(registered.rol, 'ciudadano'); assert.notEqual(registered.password_hash, password);
  await page.getByLabel('Usuario', { exact: true }).fill(registeredName);
  await page.getByLabel('Contraseña', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Iniciar sesión', exact: true }).click(); await heading('Mi cuenta ciudadana');
  await citizenNav('Mis obligaciones').click(); await page.getByText('No hay obligaciones con estos filtros. Puedes consultar los pagos realizados en «Mis pagos».', { exact: true }).waitFor();
  await citizenNav('Mi perfil y seguridad').click();await heading('Mi perfil y seguridad');
  await page.getByLabel('Nombre mostrado (opcional)',{exact:true}).fill('Perfil de verificación');
  await page.getByLabel('Correo electrónico (opcional)',{exact:true}).fill('ui@example.invalid');
  await page.getByRole('button',{name:'Guardar perfil',exact:true}).click();await page.getByText('Perfil actualizado.',{exact:true}).waitFor();
  await page.reload();await page.getByLabel('Nombre mostrado (opcional)',{exact:true}).waitFor();assert.equal(await page.getByLabel('Nombre mostrado (opcional)',{exact:true}).inputValue(),'Perfil de verificación');
  await page.getByLabel('Contraseña actual',{exact:true}).fill(password);
  await page.getByLabel('Contraseña nueva',{exact:true}).fill('SeguridadUi2026!Nueva');
  await page.getByLabel('Confirmar contraseña nueva',{exact:true}).fill('SeguridadUi2026!Nueva');
  await page.getByRole('button',{name:'Cambiar contraseña y cerrar sesiones',exact:true}).click();await heading('Acceso ciudadano');
  await page.getByText('Contraseña actualizada. Inicia sesión nuevamente.',{exact:true}).waitFor();
  checks.push('Registro ciudadano con hash de contraseña y sin apropiación automática de deudas');
  checks.push('Perfil persistente cifrado y cambio de contraseña con cierre de sesiones');
  await page.getByLabel('Usuario', { exact: true }).fill(username);
  await page.getByLabel('Contraseña', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Iniciar sesión', exact: true }).click();
  await heading('Mi cuenta ciudadana'); await citizenNav('Mis obligaciones').click(); await heading('Mis obligaciones');
  await page.getByRole('button', { name: /Añadir.*UI-2026.*a la cesta/ }).click();
  assert.match(await page.locator('.municipal').innerText(), /123[.,]45/);
  await page.getByRole('button', { name: 'Continuar al pago' }).click(); await heading('Detalle de orden');
  const orderUrl = page.url();
  await page.getByRole('button', { name: 'Rechazar operación' }).click();
  await page.getByText('Rechazada', { exact: true }).waitFor();
  await citizenNav('Mis obligaciones').click();
  await page.getByRole('button', { name: /Añadir.*UI-2026.*a la cesta/ }).click();
  await page.getByRole('button', { name: 'Continuar al pago' }).click(); await heading('Detalle de orden');
  assert.notEqual(page.url(), orderUrl);
  await page.getByRole('button', { name: 'Confirmar pago' }).click();
  await page.getByText('Pago registrado correctamente.', { exact: true }).waitFor();
  checks.push('Obligación propia: selección, orden rechazada y nueva orden confirmada en PEN');
  await page.getByRole('button', { name: 'Vista previa de constancia' }).click();
  await page.getByRole('article', { name: 'Contenido de constancia firmada' }).waitFor();
  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('link', { name: 'Descargar constancia JSON firmada' }).click();
  const download = await downloadPromise;
  const signed = JSON.parse(await fs.readFile(await download.path(), 'utf8'));
  assert.equal(crearCriptografia().verificar(signed), true); assert.equal(JSON.parse(signed.payload).amount, 12345);
  await page.reload(); await page.getByText('Pago registrado correctamente.', { exact: true }).waitFor();
  await citizenNav('Mis obligaciones').click();
  await page.getByLabel('Estado',{exact:true}).selectOption('PAID');
  await page.getByRole('button',{name:'Aplicar filtros',exact:true}).click();
  await page.getByRole('button', { name: /Añadir.*UI-2026.*a la cesta/ }).waitFor();
  assert.equal(await page.getByRole('button', { name: /Añadir.*UI-2026.*a la cesta/ }).isDisabled(), true);
  for (const width of [320, 375, 768, 1440]) { await page.setViewportSize({ width, height: 1000 }); await fits(); }
  checks.push('Constancia descargable con firma válida, saldo pagado y persistencia tras recargar');
  await citizenNav('Mis trámites').click(); await heading('Mis trámites');
  await page.getByLabel('Procedimiento').selectOption({ index: 1 });
  await page.getByLabel('Asunto', { exact: true }).fill('Solicitud académica de interfaz');
  await page.getByLabel('Detalle', { exact: true }).fill('Prueba funcional sin datos personales reales.');
  await page.getByRole('button', { name: 'Presentar solicitud', exact: true }).click();
  await page.getByText(/Solicitud creada:/).waitFor(); await page.locator('.municipal-status-PRESENTADO').first().waitFor();
  checks.push('Expediente ciudadano gratuito, separado del pago');
  const pdf=await fs.readFile(new URL('../backend/assets/documento-1.pdf',import.meta.url));
  await page.getByLabel('Seleccionar adjunto',{exact:true}).setInputFiles({name:'respaldo-ui.pdf',mimeType:'application/pdf',buffer:pdf});
  await page.getByRole('button',{name:'Cargar adjunto',exact:true}).click();await page.getByText('Adjunto registrado correctamente.',{exact:true}).waitFor();
  const attachmentDownload=page.waitForEvent('download');await page.getByRole('button',{name:'Descargar respaldo-ui.pdf',exact:true}).click();
  assert.deepEqual(await fs.readFile(await(await attachmentDownload).path()),pdf);
  checks.push('Carga y descarga privada de adjunto real desde el expediente');
  await page.getByRole('button', { name: 'Cerrar sesión', exact: true }).click(); await heading('Acceso ciudadano');
  await page.goto(`${base}/mi-cuenta/obligaciones`); await heading('Acceso ciudadano');
  await page.goto(`${base}/admin/login`); await heading('Acceso administrador');
  await page.getByLabel('Nombre de usuario', { exact: true }).fill(staffname);
  await page.getByLabel('Contraseña', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Ingresar al panel' }).click(); await heading('Resumen financiero');
  assert.equal(await page.getByText('Práctica de pagos', { exact: true }).count(), 0);
  for (const [name, title] of [['Conceptos de cobro', 'Conceptos de cobro'], ['Obligaciones', 'Obligaciones municipales'], ['Transacciones', 'Transacciones y conciliación'], ['Trámites', 'Gestión de expedientes'], ['Reportes', 'Reportes de recaudación'], ['Auditoría', 'Auditoría de operaciones']]) {
    await adminNav(name).click(); await heading(title);
    await page.getByText('Cargando información…', { exact: true }).first().waitFor({ state: 'hidden' });
    for (const width of [320, 768, 1440]) { await page.setViewportSize({ width, height: 1000 }); await fits(); }
  }
  await adminNav('Reportes').click();
  const csvPromise = page.waitForEvent('download'); await page.getByRole('link', { name: 'Descargar reporte CSV' }).click();
  const csv = await csvPromise; assert.match(await fs.readFile(await csv.path(), 'utf8'), /PREDIAL/);
  checks.push('Panel con permisos, seis módulos, reporte CSV y ausencia de kits');
  await adminNav('Obligaciones').click();await heading('Obligaciones municipales');
  const registration=page.locator('.obligation-form');
  await registration.getByLabel('Contribuyente').selectOption(ids.taxpayer);
  await registration.getByLabel('Concepto de cobro').selectOption(concept.id);
  await registration.getByLabel('Periodo',{exact:true}).fill('UI-INDIVIDUAL');
  await registration.getByLabel('Importe en soles (S/)',{exact:true}).fill('125,50');
  await registration.getByLabel('Fecha de vencimiento',{exact:true}).fill('2027-12-31');
  await registration.getByLabel('Referencia de respaldo',{exact:true}).fill(`UI-IND-${ids.debt}`);
  await registration.getByLabel('Motivo del registro',{exact:true}).fill('Registro individual autorizado en verificación');
  const individualResponse=page.waitForResponse(r=>r.request().method()==='POST'&&r.url().endsWith('/admin/obligations/import'));
  await registration.getByRole('button',{name:'Registrar obligación',exact:true}).click();
  const individual=await(await individualResponse).json();importedDebts.push(...individual.data.ids);assert.equal(individual.data.count,1);
  await page.getByText(/Se registró 1 obligación por/).waitFor();
  await page.getByRole('button',{name:'Carga masiva desde CSV',exact:true}).click();
  assert.equal(await registration.locator('textarea[name="rows"]').count(),0);
  const templateDownload=page.waitForEvent('download');await page.getByRole('button',{name:'Descargar plantilla CSV',exact:true}).click();
  const template=await fs.readFile(await(await templateDownload).path(),'utf8');assert.match(template,/contribuyente,concepto,periodo,importe,vencimiento,referencia/);assert.ok(!template.includes('taxpayerId'));
  const csvHead='contribuyente;concepto;periodo;importe;vencimiento;referencia\n';
  const csvRow=(amount,reference)=>`UI-${ids.taxpayer};PREDIAL;UI-CSV;${amount};2027-12-31;${reference}\n`;
  await page.getByLabel('Seleccionar archivo CSV',{exact:true}).setInputFiles({name:'carga.csv',mimeType:'text/csv',buffer:Buffer.from(csvHead+csvRow('10,50',`UI-CSV-${ids.debt}-1`)+csvRow('0',`UI-CSV-${ids.debt}-2`))});
  await page.getByText('Requiere correcciones',{exact:true}).waitFor();assert.equal(await page.getByRole('button',{name:'Registrar 1 obligación',exact:true}).isDisabled(),true);
  await page.getByLabel('Seleccionar archivo CSV',{exact:true}).setInputFiles({name:'carga.csv',mimeType:'text/csv',buffer:Buffer.from(csvHead+csvRow('123,45',`UI-CSV-${ids.debt}-1`)+csvRow('67,89',`UI-CSV-${ids.debt}-2`))});
  await page.getByText('Listo para registrar',{exact:true}).waitFor();
  await registration.getByLabel('Motivo del registro',{exact:true}).fill('Carga de archivo revisada y autorizada');
  await registration.getByRole('checkbox',{name:'Revisé las filas y autorizo el registro de la carga.',exact:true}).check();
  for(const width of [375,768,1440]){await page.setViewportSize({width,height:1000});await fits();}
  const bulkResponse=page.waitForResponse(r=>r.request().method()==='POST'&&r.url().endsWith('/admin/obligations/import'));
  await registration.getByRole('button',{name:'Registrar 2 obligaciones',exact:true}).click();
  const bulk=await(await bulkResponse).json();importedDebts.push(...bulk.data.ids);assert.equal(bulk.data.count,2);
  const [[total]]=await pool.execute('SELECT SUM(principal) AS amount FROM obligaciones WHERE referencia IN (?,?)',[`UI-CSV-${ids.debt}-1`,`UI-CSV-${ids.debt}-2`]);assert.equal(Number(total.amount),19134);
  checks.push('Registro individual en soles e importación CSV: plantilla, validación, revisión y guardado');
  await adminNav('Auditoría').click();await heading('Auditoría de operaciones');
  await page.getByLabel('Actividad',{exact:true}).selectOption('OBLIGATIONS_IMPORTED');
  await page.getByRole('button',{name:'Aplicar filtros',exact:true}).click();
  await page.getByText('2 obligaciones registradas.',{exact:true}).waitFor();
  assert.equal(await page.locator('.audit-table pre').count(),0);assert.ok((await page.locator('.audit-action').allTextContents()).every(value=>value==='Registro de obligaciones'));
  await page.getByRole('button',{name:'Limpiar filtros',exact:true}).click();
  await page.getByLabel('Buscar',{exact:true}).fill('Inicio de sesión');await page.getByRole('button',{name:'Aplicar filtros',exact:true}).click();
  await page.getByText('Acceso autorizado con credenciales verificadas.',{exact:true}).first().waitFor();
  assert.ok((await page.locator('.audit-action').allTextContents()).every(value=>value==='Inicio de sesión'));
  for(const width of [375,768,1440]){await page.setViewportSize({width,height:1000});await fits();}
  checks.push('Bitácora legible y compacta, búsqueda en español y filtro de actividad');
  await adminNav('Cuentas y accesos').click();await heading('Administración de cuentas');
  await page.getByLabel('Nombre de usuario',{exact:true}).fill(createdName);
  await page.getByLabel('Contraseña inicial',{exact:true}).fill(password);
  await page.getByLabel('Motivo de creación',{exact:true}).fill('Alta autorizada del recorrido de interfaz');
  await page.getByRole('button',{name:'Crear cuenta',exact:true}).click();
  await page.getByRole('button',{name:`Gestionar ${createdName}`,exact:true}).click();
  await page.getByLabel('Referencia del contribuyente',{exact:true}).selectOption(ids.taxpayer);
  await page.getByLabel('Motivo y respaldo de verificación',{exact:true}).fill('Titularidad verificada por personal autorizado');
  await page.getByRole('button',{name:'Verificar vínculo',exact:true}).click();
  await page.getByRole('region',{name:'Vínculos verificados',exact:true}).waitFor();
  await page.getByLabel(`Motivo de revocación de UI-${ids.taxpayer}`,{exact:true}).fill('Finalización de la autorización');
  await page.getByRole('button',{name:'Revocar vínculo',exact:true}).click();await page.getByText('No hay vínculos verificados.',{exact:true}).waitFor();
  await page.getByLabel('Estado',{exact:true}).selectOption('false');
  await page.getByLabel('Motivo del cambio',{exact:true}).fill('Inhabilitación autorizada en la verificación');
  await page.getByRole('button',{name:'Guardar cambios',exact:true}).click();
  await page.getByRole('cell',{name:createdName,exact:true}).locator('..').getByRole('cell',{name:'Inhabilitado',exact:true}).waitFor();
  for(const width of [320,768,1440]){await page.setViewportSize({width,height:1000});await fits();}
  checks.push('Administración de cuentas, verificación/revocación de titularidad y desactivación');
  assert.deepEqual(errors, []); assert.deepEqual(failures, []);
  await fs.writeFile(join(testRoot, 'municipal-verification.json'), JSON.stringify({ checks, errors, failures }, null, 2));
  console.log(JSON.stringify({ passed: checks.length, checks, errors, failures }, null, 2));
} catch (error) {
  console.error(JSON.stringify({ completed: checks, errors, failures, url: page?.url(), visibleAlerts: await page?.getByRole('alert').allTextContents() }));
  throw error;
} finally {
  await browser?.close(); await vite?.close();
  if (apiServer) await new Promise(resolve => { apiServer.close(resolve); apiServer.closeAllConnections(); });
  await appPool?.end();
  if (cacheDir && dirname(cacheDir) === testRoot && basename(cacheDir).startsWith('municipal-vite-')) await fs.rm(cacheDir, { recursive: true, force: true });
  // Se eliminan únicamente los UUIDs creados por este recorrido, nunca datos semilla.
  const [orders] = await pool.execute('SELECT id FROM ordenes_municipales WHERE usuario_id=?', [ids.citizen]);
  for (const order of orders) {
    const [payments] = await pool.execute('SELECT id FROM pagos_municipales WHERE orden_id=?', [order.id]);
    for (const p of payments) {
      await pool.execute('DELETE FROM constancias WHERE pago_id=?', [p.id]);
      await pool.execute('DELETE FROM aplicaciones_pago WHERE pago_id=?', [p.id]);
    }
    await pool.execute('DELETE FROM pagos_municipales WHERE orden_id=?', [order.id]);
    await pool.execute('DELETE FROM intentos_municipales WHERE orden_id=?', [order.id]);
    await pool.execute('DELETE FROM reservas_obligaciones WHERE orden_id=?', [order.id]);
    await pool.execute('DELETE FROM orden_detalles WHERE orden_id=?', [order.id]);
    await pool.execute('DELETE FROM ordenes_municipales WHERE id=?', [order.id]);
  }
  const [cases] = await pool.execute('SELECT id FROM expedientes WHERE usuario_id=?', [ids.citizen]);
  for (const c of cases) {
    const [files]=await pool.execute('SELECT storage_key FROM expediente_archivos WHERE expediente_id=?',[c.id]);
    for(const file of files)await fs.unlink(join(storageDir,file.storage_key));
    await pool.execute('DELETE FROM expediente_archivos WHERE expediente_id=?',[c.id]);
    await pool.execute('DELETE FROM eventos_expediente WHERE expediente_id=?', [c.id]);
  }
  await pool.execute('DELETE FROM expedientes WHERE usuario_id=?', [ids.citizen]);
  await pool.execute('DELETE FROM obligaciones WHERE id=?', [ids.debt]);
  for(const id of importedDebts)await pool.execute('DELETE FROM obligaciones WHERE id=?',[id]);
  await pool.execute('DELETE FROM vinculos_contribuyentes WHERE contribuyente_id=?', [ids.taxpayer]);
  await pool.execute('DELETE FROM contribuyentes WHERE id=?', [ids.taxpayer]);
  for (const key of ['citizen', 'staff']) {
    await pool.execute('DELETE FROM cuenta_perfiles WHERE usuario_id=?',[ids[key]]);
    await pool.execute('DELETE FROM cuenta_intentos_clave WHERE usuario_id=?',[ids[key]]);
    await pool.execute('DELETE FROM auditoria WHERE actor_id=?', [ids[key]]);
    await pool.execute('DELETE FROM usuarios WHERE id=?', [ids[key]]);
  }
  const [registered] = await pool.execute('SELECT id FROM usuarios WHERE nombre IN (?,?)', [registeredName,createdName]);
  for (const row of registered) {
    await pool.execute('DELETE FROM cuenta_perfiles WHERE usuario_id=?',[row.id]);
    await pool.execute('DELETE FROM cuenta_intentos_clave WHERE usuario_id=?',[row.id]);
    await pool.execute('DELETE FROM auditoria WHERE actor_id=?', [row.id]);
    await pool.execute('DELETE FROM usuario_roles WHERE usuario_id=?', [row.id]);
    await pool.execute('DELETE FROM usuarios WHERE id=?', [row.id]);
  }
  await fs.rmdir(storageDir).catch(error=>{if(error.code!=='ENOENT')throw error;});
  await pool.end();
}
