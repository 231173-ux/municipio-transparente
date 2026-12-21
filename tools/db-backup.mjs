import { createInterface } from 'node:readline';
import { createReadStream } from 'node:fs';
import { open } from 'node:fs/promises';
import { createGunzip } from 'node:zlib';
import { listFiles,withFiles,verifyLines } from './backup-files.mjs';
// Respaldo SQL cifrado. No modifica la BD ni imprime credenciales o datos.
import { spawn } from 'node:child_process';
import { createCipheriv,createDecipheriv,randomBytes,randomUUID } from 'node:crypto';
import { existsSync,createWriteStream } from 'node:fs';
import { mkdir,writeFile,readFile,appendFile,unlink,stat } from 'node:fs/promises';
import { pipeline } from 'node:stream/promises';
import { createGzip,gunzipSync } from 'node:zlib';
import { resolve,dirname } from 'node:path';
const root=resolve('.runtime'),key=Buffer.from(process.env.DATA_ENCRYPTION_KEY||'','base64');
if(key.length!==32)throw new Error('Configura la clave persistente DATA_ENCRYPTION_KEY antes del respaldo.');
if(['--verify','--files'].includes(process.argv[2])){
  const path=resolve(process.argv[3]||'');if(dirname(path)!==root)throw new Error('La verificación admite respaldos de .runtime.');
  const size=(await stat(path)).size;
  const handle=await open(path,'r');
  const prefix=Buffer.alloc(2048),tag=Buffer.alloc(16);
  try { await handle.read(prefix,0,prefix.length,0);await handle.read(tag,0,16,size-16); }
  finally { await handle.close(); }
  const head=prefix.subarray(0,prefix.indexOf(10)+1);
  const metadata=JSON.parse(head.toString());
  if(metadata.format==='municipio-backup-v2'){
    async function check(folder){
      const decoder=createDecipheriv('aes-256-gcm',key,Buffer.from(metadata.iv,'base64'));
      decoder.setAAD(head);
      decoder.setAuthTag(tag);
      return pipeline(createReadStream(path,{start:head.length,end:size-17}),decoder,createGunzip(),
        async source=>verifyLines(createInterface({input:source,crlfDelay:Infinity}),folder));
    }
    const count=await check();
    console.log('Respaldo SQL verificado. Adjuntos íntegros:',count);
    if(process.argv[2]==='--files'){
      const folder=resolve(root,'recuperacion-'+randomUUID());
      await mkdir(folder,{mode:0o700});
      await check(folder);
      console.log('Directorio independiente de recuperación:',folder);
    }
  } else {
  if(size>100*1024*1024)throw new Error('El respaldo supera el límite local de verificación.');
  const bytes=await readFile(path),index=bytes.indexOf(10);if(index<0||index>2000)throw new Error('Formato de respaldo no válido.');
  const header=bytes.subarray(0,index+1),meta=JSON.parse(header.toString('utf8'));
  if(meta.format!=='municipio-backup-v1'||meta.algorithm!=='AES-256-GCM')throw new Error('Formato de respaldo no compatible.');
  const decipher=createDecipheriv('aes-256-gcm',key,Buffer.from(meta.iv,'base64'));decipher.setAAD(header);decipher.setAuthTag(bytes.subarray(-16));
  const sql=gunzipSync(Buffer.concat([decipher.update(bytes.subarray(index+1,-16)),decipher.final()]),{maxOutputLength:512*1024*1024});
  if(!sql.includes(Buffer.from('CREATE TABLE')))throw new Error('El respaldo no contiene un esquema SQL.');
  console.log('Respaldo descifrado y autenticado correctamente; esquema SQL recuperable. No se restauraron datos.');
  }
}else{
  const files=await listFiles();
  const binary=[process.env.MYSQLDUMP_PATH,'C:/Program Files/MySQL/MySQL Server 8.0/bin/mysqldump.exe'].find(path=>path&&existsSync(path));
  if(!binary)throw new Error('Configura MYSQLDUMP_PATH con el ejecutable mysqldump de tu instalación.');
  if(!/^[a-zA-Z_][a-zA-Z0-9_]{0,63}$/.test(process.env.DB_NAME||''))throw new Error('Configura DB_NAME.');
  await mkdir(root,{recursive:true});const id=randomUUID(),config=resolve(root,`backup-${id}.cnf`),output=resolve(root,`respaldo-${new Date().toISOString().replaceAll(':','-')}-${id.slice(0,8)}.sql.gz.enc`);
  const quote=value=>`"${String(value||'').replaceAll('\\','\\\\').replaceAll('"','\\"')}"`;
  await writeFile(config,`[client]\nhost=${quote(process.env.DB_HOST||'127.0.0.1')}\nport=${Number(process.env.DB_PORT||3306)}\nuser=${quote(process.env.DB_USER)}\npassword=${quote(process.env.DB_PASSWORD)}\n`,{mode:0o600,flag:'wx'});
  try{
    const iv=randomBytes(12),header=Buffer.from(JSON.stringify({format:'municipio-backup-v2',algorithm:'AES-256-GCM',iv:iv.toString('base64'),createdAt:new Date().toISOString(),database:process.env.DB_NAME})+'\n');
    await writeFile(output,header,{mode:0o600,flag:'wx'});
    const cipher=createCipheriv('aes-256-gcm',key,iv);cipher.setAAD(header);
    const child=spawn(binary,[`--defaults-extra-file=${config}`,'--hex-blob','--single-transaction','--skip-lock-tables','--no-tablespaces','--set-gtid-purged=OFF',process.env.DB_NAME],{windowsHide:true,stdio:['ignore','pipe','pipe']});
    child.stderr.resume();const done=new Promise((accept,reject)=>{child.once('error',reject);child.once('close',code=>code===0?accept():reject(new Error('mysqldump no pudo completar el respaldo.')));});
    await Promise.all([pipeline(withFiles(child.stdout,files),createGzip(),cipher,createWriteStream(output,{flags:'a'})),done]);await appendFile(output,cipher.getAuthTag());
    console.log(`Respaldo cifrado guardado: ${output}`);
  }catch(error){await unlink(output).catch(()=>{});throw error;}
  finally{await unlink(config);}
}
