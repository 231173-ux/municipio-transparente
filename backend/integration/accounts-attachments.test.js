import test,{before,after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID,createHash} from 'node:crypto';
import {once} from 'node:events';
import {readFile,unlink,rmdir} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {crearPool} from '../database/connection.js';
import {crearAplicacionPersistente} from '../database/application.js';
import {hashearClave} from '../services/passwords.js';
const pool=crearPool(), ids=Object.fromEntries(['admin','citizen','other','tax','debt'].map(k=>[k,randomUUID()]));
const users=Object.fromEntries(['admin','citizen','other'].map(k=>[k,`acc-${ids[k].slice(0,12)}`]));
const cookies={},extraUsers=[],cases=[];
const storage=resolve('.test-results',`private-${randomUUID()}`);
const password='Seguridad2026!Inicial',newPassword='Seguridad2026!Actualizada';
let server,appPool,base;
async function request(path,who,body,options={}){
  return fetch(`${base}/api/v1${path}`,{...options,method:options.method||(body===undefined?'GET':'POST'),headers:{...(who?{Cookie:cookies[who]}:{}),...(body===undefined?{}:{'Content-Type':'application/json'}),...options.headers},body:body===undefined?undefined:JSON.stringify(body)});
}
async function data(path,who,body,options){const r=await request(path,who,body,options),j=await r.json();assert.ok(r.ok,`${path} ${r.status} ${JSON.stringify(j)}`);return j.data;}
async function login(key,username=users[key],clave=password){const r=await request('/auth/login',null,{usuario:username,clave});assert.equal(r.status,200);cookies[key]=r.headers.get('set-cookie').split(';')[0];return(await r.json()).data;}
before(async()=>{
  process.env.STORAGE_PATH=storage;
  for(const k of ['admin','citizen','other'])await pool.execute('INSERT INTO usuarios(id,nombre,password_hash,rol)VALUES(?,?,?,?)',[ids[k],users[k],await hashearClave(password),k==='admin'?'administrador':'ciudadano']);
  await pool.execute('INSERT INTO contribuyentes(id,nombre,referencia)VALUES(?,?,?)',[ids.tax,'Contribuyente integración cuentas',`ACC-${ids.tax}`]);
  await pool.execute('INSERT INTO vinculos_contribuyentes(usuario_id,contribuyente_id,verificado_por)VALUES(?,?,?)',[ids.citizen,ids.tax,ids.admin]);
  const [[concept]]=await pool.execute('SELECT id FROM conceptos_cobro WHERE codigo=?',['PREDIAL']);
  await pool.execute('INSERT INTO obligaciones(id,contribuyente_id,concepto_id,periodo,principal,total,saldo,vencimiento,referencia)VALUES(?,?,?,?,?,?,?,?,?)',[ids.debt,ids.tax,concept.id,'ACC-2026',1000,1000,1000,'2027-12-31',`ACC-${ids.debt}`]);
  const app=await crearAplicacionPersistente();appPool=app.pool;server=app.app.listen(0,'127.0.0.1');await once(server,'listening');base=`http://127.0.0.1:${server.address().port}`;
  for(const k of ['admin','citizen','other'])await login(k);
});
after(async()=>{
  if(server)await new Promise(done=>{server.close(done);server.closeAllConnections();});await appPool?.end();
  for(const id of cases){const[files]=await pool.execute('SELECT storage_key FROM expediente_archivos WHERE expediente_id=?',[id]);for(const f of files)await unlink(join(storage,f.storage_key)).catch(e=>{if(e.code!=='ENOENT')throw e;});await pool.execute('DELETE FROM expediente_archivos WHERE expediente_id=?',[id]);await pool.execute('DELETE FROM eventos_expediente WHERE expediente_id=?',[id]);await pool.execute('DELETE FROM expedientes WHERE id=?',[id]);}
  await pool.execute('DELETE FROM obligaciones WHERE id=?',[ids.debt]);await pool.execute('DELETE FROM vinculos_contribuyentes WHERE contribuyente_id=?',[ids.tax]);await pool.execute('DELETE FROM contribuyentes WHERE id=?',[ids.tax]);
  for(const id of [...extraUsers,ids.admin,ids.citizen,ids.other]){await pool.execute('DELETE FROM cuenta_perfiles WHERE usuario_id=?',[id]);await pool.execute('DELETE FROM cuenta_intentos_clave WHERE usuario_id=?',[id]);await pool.execute('DELETE FROM auditoria WHERE actor_id=? OR (recurso=? AND recurso_id=?)',[id,'usuarios',id]);await pool.execute('DELETE FROM usuario_roles WHERE usuario_id=?',[id]);await pool.execute('DELETE FROM usuarios WHERE id=?',[id]);}
  await rmdir(storage).catch(e=>{if(e.code!=='ENOENT')throw e;});await pool.end();
});
test('Cuentas: perfil propio cifrado, sin contactos en auditoría ni acceso de terceros',async()=>{
  const contact={displayName:'Perfil integración',email:'integracion@example.invalid',phone:'+51 900000000'};
  const saved=await data('/me/profile','citizen',contact,{method:'PATCH'});assert.equal(saved.email,contact.email);
  const [[stored]]=await pool.execute('SELECT datos_cifrados FROM cuenta_perfiles WHERE usuario_id=?',[ids.citizen]);assert.ok(!JSON.stringify(stored).includes(contact.email));
  assert.equal((await data('/me/profile','other')).email,'');
  const [logs]=await pool.execute('SELECT resumen FROM auditoria WHERE actor_id=?',[ids.citizen]);assert.ok(!JSON.stringify(logs).includes(contact.email));
  assert.equal((await request('/me/profile','citizen',{roles:['administrador']},{method:'PATCH'})).status,400);
});
test('Cuentas: administración auditada, roles efectivos, revocación y protección del propio administrador',async()=>{
  assert.equal((await request('/admin/accounts','citizen')).status,403);
  const account=await data('/admin/accounts','admin',{username:`staff-${randomUUID().slice(0,12)}`,password,roles:['gestor_transparencia'],reason:'Alta de personal para integración'});extraUsers.push(account.id);
  const sesion=await login('staff',account.username);assert.ok(sesion.permisos.includes('transparencia.editar'));
  await data(`/admin/accounts/${account.id}`,'admin',{roles:['operador_tramites'],reason:'Cambio de funciones autorizado'},{method:'PATCH'});
  assert.equal((await request('/me/profile','staff')).status,401);
  const changed=await login('staff',account.username);assert.ok(changed.permisos.includes('tramites.gestionar'));assert.ok(!changed.permisos.includes('transparencia.editar'));
  assert.equal((await request(`/admin/accounts/${ids.admin}`,'admin',{active:false,reason:'Intento de desactivación propia'},{method:'PATCH'})).status,409);
  await data(`/admin/accounts/${account.id}`,'admin',{active:false,reason:'Inhabilitación autorizada'},{method:'PATCH'});
  assert.equal((await request('/me/profile','staff')).status,401);
});
test('Cuentas: vinculación y revocación verificadas controlan acceso a obligaciones',async()=>{
  assert.deepEqual(await data('/me/obligations','other'),[]);
  assert.equal((await request(`/admin/accounts/${ids.other}/taxpayer-links`,'citizen',{taxpayerId:ids.tax,reason:'Solicitud sin autorización'})).status,403);
  await data(`/admin/accounts/${ids.other}/taxpayer-links`,'admin',{taxpayerId:ids.tax,reason:'Titularidad verificada en integración'});
  assert.equal((await data('/me/obligations','other'))[0].id,ids.debt);
  await data(`/admin/accounts/${ids.other}/taxpayer-links/${ids.tax}/revoke`,'admin',{reason:'Revocación del vínculo verificado'});
  assert.deepEqual(await data('/me/obligations','other'),[]);
});
test('Seguridad: sesiones opacas, revocación por propietario y contraseña actual obligatoria',async()=>{
  await login('second',users.citizen);
  const sessions=await data('/me/security/sessions','citizen');assert.equal(sessions.length,2);assert.ok(sessions.every(s=>/^[a-f0-9]{64}$/.test(s.id)&&!s.token_hash));
  const token=cookies.second.split('=')[1],tokenHash=createHash('sha256').update(token).digest('hex'),sessionId=createHash('sha256').update(`municipio:cuentas:sesion:${tokenHash}`).digest('hex');
  assert.equal((await request(`/me/security/sessions/${sessionId}/revoke`,'other',{})).status,404);
  await data(`/me/security/sessions/${sessionId}/revoke`,'citizen',{});assert.equal((await request('/me/profile','second')).status,401);
  assert.equal((await request('/me/security/password','citizen',{currentPassword:'Incorrecta',newPassword})).status,400);
  const oldCookie=cookies.citizen;await data('/me/security/password','citizen',{currentPassword:password,newPassword});assert.equal((await request('/me/profile','citizen')).status,401);
  await login('citizen',users.citizen,newPassword);assert.notEqual(cookies.citizen,oldCookie);assert.equal((await data('/me/profile','citizen')).email,'integracion@example.invalid');
});
test('Adjuntos: archivo privado validado, titularidad, auditoría y estado independiente',async()=>{
  const catalog=await data('/public/service-catalog');const c=await data('/me/cases','citizen',{procedureId:catalog[0].id,subject:'Expediente con documentos',detail:'Integración de adjuntos privados'});cases.push(c.id);
  const pdf=await readFile(new URL('../assets/documento-1.pdf',import.meta.url));
  const body={name:'respaldo.pdf',mime:'application/pdf',content:pdf.toString('base64')};
  assert.equal((await request(`/me/cases/${c.id}/attachments`,'other',body)).status,404);
  const file=await data(`/me/cases/${c.id}/attachments`,'citizen',body);assert.equal(file.size,pdf.length);assert.equal(file.storage_key,undefined);
  const download=await request(`/me/cases/${c.id}/attachments/${file.id}/download`,'citizen');assert.deepEqual(Buffer.from(await download.arrayBuffer()),pdf);assert.match(download.headers.get('content-disposition'),/attachment/);
  assert.equal((await request(`/me/cases/${c.id}/attachments/${file.id}/download`,'other')).status,404);
  assert.equal((await request(`/admin/cases/${c.id}/attachments`,'citizen')).status,403);
  assert.equal((await data(`/admin/cases/${c.id}/attachments`,'admin')).length,1);
  assert.equal((await data(`/me/cases/${c.id}`,'citizen')).status,'PRESENTADO');
  assert.equal((await request(`/me/cases/${c.id}/attachments`,'citizen',{...body,name:'../../x.pdf'})).status,400);
  assert.equal((await request(`/me/cases/${c.id}/attachments`,'citizen',{...body,content:Buffer.from('<html>peligroso</html>').toString('base64')})).status,400);
  await data(`/admin/cases/${c.id}/status`,'admin',{status:'EN_REVISION',comment:'Revisión del documento'},{method:'PATCH'});
  assert.equal((await request(`/me/cases/${c.id}/attachments`,'citizen',body)).status,409);
});
test('Adjuntos: cuota concurrente y comprobación de integridad sin exposición pública',async()=>{
  const catalog=await data('/public/service-catalog');const c=await data('/me/cases','citizen',{procedureId:catalog[0].id,subject:'Cuota de documentos',detail:'Control concurrente de archivos'});cases.push(c.id);
  const body={name:'cuota.pdf',mime:'application/pdf',content:(await readFile(new URL('../assets/documento-1.pdf',import.meta.url))).toString('base64')};
  for(let n=0;n<9;n++)await data(`/me/cases/${c.id}/attachments`,'citizen',body);
  const results=await Promise.all([request(`/me/cases/${c.id}/attachments`,'citizen',body),request(`/me/cases/${c.id}/attachments`,'citizen',body)]);assert.deepEqual(results.map(r=>r.status).sort(),[201,409]);
  const files=await data(`/me/cases/${c.id}/attachments`,'citizen');assert.equal(files.length,10);
  const [[record]]=await pool.execute('SELECT storage_key FROM expediente_archivos WHERE id=?',[files[0].id]);
  assert.equal((await request(`/public/cases/${c.id}/attachments/${files[0].id}`)).status,401);
  const {appendFile}=await import('node:fs/promises');await appendFile(join(storage,record.storage_key),'alteración');
  assert.equal((await request(`/me/cases/${c.id}/attachments/${files[0].id}/download`,'citizen')).status,409);
});

test('Cuenta por invitación, recuperación verificada y factor del personal de un solo uso', async ()=>{
  const {TOTP,Secret}=await import('otpauth');
  const username='alta-'+randomUUID().slice(0,12);
  const account=await data('/admin/accounts','admin',{username,roles:['operador_tramites'],reason:'Alta autorizada'});
  extraUsers.push(account.id);
  const code=account.invitation.code;
  const activate=(token,clave)=>request('/access/activate',null,{code:token,newPassword:clave});
  assert.equal((await activate(code,password)).status,200);
  assert.equal((await activate(code,password)).status,400);
  await login('invite',username);
  const path='/admin/accounts/'+account.id+'/recovery';
  const reason='AT-2481', channel='IN_PERSON';
  assert.equal((await request(path,'invite',{verified:true,reason})).status,403);
  assert.equal((await request(path,'admin',{verified:false,reason})).status,400);
  assert.equal((await request(path,'admin',{verified:true,reason})).status,400);
  const issued=await data(path,'admin',{verified:true,reason,channel});
  assert.equal((await request(path+'/revoke','invite',{reason})).status,403);
  await data(path+'/revoke','admin',{reason:'Entrega interrumpida'});
  assert.equal((await activate(issued.code,newPassword)).status,400);
  assert.equal((await request('/me/profile','invite')).status,200);
  const recovery=await data(path,'admin',{verified:true,reason,channel});
  const results=await Promise.all([activate(recovery.code,newPassword),activate(recovery.code,newPassword)]);
  assert.deepEqual(results.map(r=>r.status).sort(),[200,400]);
  assert.equal((await request('/me/profile','invite')).status,401);
  const secret=new Secret({size:20});
  const previous=process.env.STAFF_TOTP_SECRETS;
  try{
    process.env.STAFF_TOTP_SECRETS=JSON.stringify({[username]:secret.base32});
    const signin=otp=>request('/auth/login',null,{usuario:username,clave:newPassword,otp});
    assert.equal((await signin()).status,401);
    const otp=new TOTP({secret}).generate();
    assert.equal((await signin(otp)).status,200);
    assert.equal((await signin(otp)).status,401);
  } finally {
    if(previous===undefined)delete process.env.STAFF_TOTP_SECRETS;
    else process.env.STAFF_TOTP_SECRETS=previous;
  }
});
