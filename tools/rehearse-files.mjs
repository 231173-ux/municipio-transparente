import { createHash,randomBytes,randomUUID } from 'node:crypto';
import { deflateSync,crc32 } from 'node:zlib';
import { join } from 'node:path';
import { mkdir,readFile,readdir,writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { validarAdjunto } from '../backend/services/attachmentService.js';

function chunk(type, data) {
  const buffer=Buffer.alloc(data.length+12);
  buffer.writeUInt32BE(data.length);
  buffer.write(type,4);
  data.copy(buffer,8);
  buffer.writeUInt32BE(crc32(buffer.subarray(4,-4)),buffer.length-4);
  return buffer;
}

// Imagen RGB válida de baja compresibilidad para medir transferencia y almacenamiento.
function fixture(side) {
  const header=Buffer.alloc(13);
  header.writeUInt32BE(side);
  header.writeUInt32BE(side,4);
  header[8]=8;
  header[9]=2;
  const pixels=randomBytes(side*(side*3+1));
  for(let i=0;i<pixels.length;i+=side*3+1) pixels[i]=0;
  return Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),chunk('IHDR',header),
    chunk('IDAT',deflateSync(pixels,{level:0})),chunk('IEND',Buffer.alloc(0))]);
}

export async function verifyInventory(db, directory) {
  const [rows]=await db.query('SELECT storage_key,sha256,tamano,nombre,mime FROM expediente_archivos');
  let total=0;
  for (const [index,row] of rows.entries()) {
    if(!/^[a-f0-9-]{36}$/.test(row.storage_key)) throw Error('Clave de archivo inesperada.');
    const bytes=await readFile(join(directory,row.storage_key));
    if (bytes.length!==Number(row.tamano) || createHash('sha256').update(bytes).digest('hex')!==row.sha256)
      throw Error('El archivo restaurado no coincide con su expediente.');
    if(index%5===0) validarAdjunto({name:row.nombre,mime:row.mime,content:bytes.toString('base64')});
    total+=bytes.length;
  }
  console.log('Inventario cotejado:',rows.length,'archivos, bytes:',total,'muestra validada:',Math.ceil(rows.length/5));
}

export async function rehearseFiles(db, work, env, run) {
  const directory=join(work,'source');
  await mkdir(directory);
  const [[user]]=await db.query('SELECT id FROM fresh.usuarios LIMIT 1');
  const service=randomUUID();
  await db.execute("INSERT INTO fresh.tramites(id,codigo,nombre,descripcion,requisitos,plazo,fundamento) VALUES (?,'ESCALA','Control','Control','[]','1','Control')",[service]);
  for(let i=0;i<6;i++) {
    const id=randomUUID();
    await db.execute("INSERT INTO fresh.expedientes(id,numero,tramite_id,usuario_id,asunto,detalle) VALUES (?,?,?,?,'Control','Control')",[id,'EXP-'+i,service,user.id]);
    for(const side of [128,256,384,512,640,768,1024,1310]) {
      const key=randomUUID();
      const bytes=fixture(side);
      await writeFile(join(directory,key),bytes,{flag:'wx'});
      await db.execute("INSERT INTO fresh.expediente_archivos(id,expediente_id,uploader_id,nombre,mime,tamano,sha256,storage_key) VALUES (?,?,?,?,'image/png',?,?,?)",
        [randomUUID(),id,user.id,side+'.png',bytes.length,createHash('sha256').update(bytes).digest('hex'),key]);
    }
  }
  const options={cwd:work,windowsHide:true,env:{...env,DB_NAME:'fresh',STORAGE_PATH:directory},stdio:'inherit'};
  const start=performance.now();
  await run(process.execPath,[fileURLToPath(new URL('./db-backup.mjs',import.meta.url))],options);
  const [backup]=await readdir(join(work,'.runtime'));
  const saved=performance.now();
  await run(process.execPath,[fileURLToPath(new URL('./rehearse-backup.mjs',import.meta.url)),join(work,'.runtime',backup)],options);
  console.log('Escala · copia (s):',((saved-start)/1000).toFixed(2),'· restauración y verificación aisladas (s):',((performance.now()-saved)/1000).toFixed(2));
}
