// Ensayo local y desechable: nunca importa en la instancia configurada del portal.
import { randomBytes,createDecipheriv } from 'node:crypto';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createReadStream } from 'node:fs';
import { migrarBase } from '../backend/database/migrate.js';
import { checkCleanInstall } from './check-clean-install.mjs';
import { fileURLToPath } from 'node:url';
import { verifyInventory, rehearseFiles } from './rehearse-files.mjs';
import { verifyLines } from './backup-files.mjs';
import { createInterface } from 'node:readline';
import { mkdir,mkdtemp,writeFile,rm,open,stat,realpath } from 'node:fs/promises';
import { resolve,dirname,join } from 'node:path';
import { createGunzip } from 'node:zlib';
import { pipeline } from 'node:stream/promises';
import { setTimeout as wait } from 'node:timers/promises';
import { createServer } from 'node:net';
import mysql from 'mysql2/promise';
import { crearCriptografia } from '../backend/services/receiptCrypto.js';

const file=resolve(process.argv[2]||'');
const root=await realpath('.runtime');
if(dirname(await realpath(file))!==root || !file.endsWith('.enc'))throw Error('Indica un respaldo .enc propio en .runtime.');
const bin=process.env.MYSQL_BIN || 'C:/Program Files/MySQL/MySQL Server 8.0/bin';
const work=await mkdtemp(join(root,'rehearsal-'));
const data=join(work,'mysql');
const exe=name=>join(bin,name+(process.platform==='win32'?'.exe':''));
const password=randomBytes(32).toString('hex');
const options={windowsHide:true,stdio:'ignore'};
async function run(command,args,opts=options){
  const child=spawn(command,args,opts);
  const [code]=await once(child,'exit');
  if(code!==0)throw Error('No se completó '+command+' (código '+code+').');
}
let server,db;
try {
  await run(process.execPath,[fileURLToPath(new URL('./db-backup.mjs',import.meta.url)),'--verify',file]);
  const handle=await open(file,'r'),head=Buffer.alloc(2048),tag=Buffer.alloc(16);
  const size=(await stat(file)).size;
  try {await handle.read(head,0,head.length,0);await handle.read(tag,0,16,size-16);}finally{await handle.close();}
  const header=head.subarray(0,head.indexOf(10)+1),meta=JSON.parse(header);
  if(meta.format!=='municipio-backup-v2')throw Error('Se requiere respaldo integral v2.');
  const init=join(work,'init.sql');
  await writeFile(init,"ALTER USER 'root'@'localhost' IDENTIFIED BY '"+password+"';\n",{mode:0o600});
  const common=['--no-defaults','--datadir='+data,'--mysqlx=OFF','--secure-file-priv=NULL','--skip-log-bin','--innodb-buffer-pool-size=64M'];
  await run(exe('mysqld'),[...common,'--initialize']);
  const socket=createServer();
  socket.listen(0,'127.0.0.1');await once(socket,'listening');
  const port=socket.address().port;
  await new Promise(done=>socket.close(done));
  server=spawn(exe('mysqld'),[...common,'--port='+port,'--bind-address=127.0.0.1','--init-file='+init],options);
  for(let i=0;i<80&&!db&&server.exitCode===null;i++){
    await wait(300);
    try {db=await mysql.createConnection({host:'127.0.0.1',port,user:'root',password});}catch{ /* iniciando */ }
  }
  if(!db)throw Error('No inició la instancia aislada.');
  const [[target]]=await db.query('SELECT @@datadir AS path');
  if(await realpath(target.path)!==await realpath(data))throw Error('Directorio inesperado.');
  await db.query('CREATE DATABASE rehearsal CHARACTER SET utf8mb4');
  const conf=join(work,'client.cnf');
  await writeFile(conf,'[client]\nuser=root\npassword='+password+'\nhost=127.0.0.1\nport='+port+'\n',{mode:0o600});
  const client=spawn(exe('mysql'),['--defaults-file='+conf,'--protocol=TCP','--binary-mode','--max-allowed-packet=128M','rehearsal'],{...options,stdio:['pipe','ignore','ignore']});
  const exit=once(client,'exit');
  const decoder=createDecipheriv('aes-256-gcm',Buffer.from(process.env.DATA_ENCRYPTION_KEY,'base64'),Buffer.from(meta.iv,'base64'));
  decoder.setAAD(header);decoder.setAuthTag(tag);
  await pipeline(createReadStream(file,{start:header.length,end:size-17}),decoder,createGunzip(),client.stdin);
  if((await exit)[0])throw Error('Falló la importación aislada.');
  const files = join(work,'files');
  await mkdir(files,{mode:0o700});
  const attachments=createDecipheriv('aes-256-gcm',Buffer.from(process.env.DATA_ENCRYPTION_KEY,'base64'),Buffer.from(meta.iv,'base64'));
  attachments.setAAD(header);
  attachments.setAuthTag(tag);
  const extracted = await pipeline(createReadStream(file,{start:header.length,end:size-17}),attachments,createGunzip(),
    async input=>verifyLines(createInterface({input,crlfDelay:Infinity}),files));
  await db.query('USE rehearsal');
  const [receipts]=await db.query('SELECT documento FROM constancias');
  const crypto=crearCriptografia();
  if(!receipts.every(row=>crypto.verificar(typeof row.documento==='string'?JSON.parse(row.documento):row.documento)))throw Error('Constancia sin verificar.');
  const [[counts]]=await db.query('SELECT (SELECT COUNT(*) FROM obligaciones) obligaciones, (SELECT COUNT(*) FROM pagos_municipales) pagos, (SELECT COUNT(*) FROM expediente_archivos) adjuntos');
  if(extracted!==Number(counts.adjuntos))throw Error('Diferencia de adjuntos.');
  await verifyInventory(db,files);
  console.log('Restauración aislada:',counts,'Constancias verificadas:',receipts.length);
  if(process.argv.includes('--integration')){
    const restored = mysql.createPool({host:'127.0.0.1',port,user:'root',password,database:'rehearsal'});
    try { await migrarBase(restored); } finally { await restored.end(); }
    await db.query('CREATE DATABASE fresh CHARACTER SET utf8mb4');
    await checkCleanInstall(port,password);
    const env={...process.env,DB_HOST:'127.0.0.1',DB_USER:'root',DB_PASSWORD:password,DB_PORT:String(port),DB_NAME:'rehearsal',DATABASE_URL:'',DB_SSL:'false',STORAGE_PATH:join(work,'files')};
    if(process.argv.includes('--scale')) await rehearseFiles(db,work,env,run);
    await run(process.execPath,['--test','--test-concurrency=1','backend/integration/*.test.js'],{...options,env,stdio:'inherit'});
  }
} finally {
  if(db){await db.query('SHUTDOWN').catch(()=>{});await db.end().catch(()=>{});}
  if(server && server.exitCode===null){
    for(let i=0;i<50 && server.exitCode===null;i++)await wait(150);
    if(server.exitCode===null){server.kill();await once(server,'exit');}
  }
  if(dirname(work)===root && await realpath(work)===work)await rm(work,{recursive:true,maxRetries:4});
}
