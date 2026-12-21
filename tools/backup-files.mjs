import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { lstat, readFile, realpath, writeFile } from 'node:fs/promises';
import { crearPool } from '../backend/database/connection.js';

const valid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const digest = bytes => createHash('sha256').update(bytes).digest('hex');

export async function listFiles() {
  if(process.env.DATABASE_URL) throw new Error('El respaldo con mysqldump requiere usar DB_HOST y DB_NAME sin DATABASE_URL.');
  const pool=crearPool();
  try {
    const [files]=await pool.query('SELECT storage_key,sha256,tamano FROM expediente_archivos ORDER BY storage_key');
    return files;
  } finally { await pool.end(); }
}

// El SQL continúa siendo importable. Los adjuntos viajan como comentarios del mismo flujo cifrado.
export async function* withFiles(sql, files) {
  yield* sql;
  const root=resolve(process.env.STORAGE_PATH || '.storage');
  if (files.length && await realpath(root)!==root) throw new Error('Ruta privada no válida.');
  yield '\n-- MUNICIPIO-FILES '+files.length+'\n';
  for(const row of files){
    const name=row.storage_key;
    if(!valid.test(name)) throw new Error('Nombre privado no válido.');
    const path=resolve(root,name), stat=await lstat(path);
    if(!stat.isFile() || stat.size!==Number(row.tamano) || stat.size>5242880) throw new Error('Adjunto inconsistente.');
    const bytes=await readFile(path);
    if(digest(bytes)!==row.sha256) throw new Error('El adjunto no coincide con su registro.');
    yield '-- MUNICIPIO-FILE '+name+' '+row.sha256+' '+bytes.toString('base64')+'\n';
  }
  if(JSON.stringify(files)!==JSON.stringify(await listFiles())) throw new Error('Cambió el inventario durante el respaldo. Reintenta en una ventana de mantenimiento.');
}

export async function verifyLines(lines, destination) {
  let count=0, expected, schema=false;
  for await (const line of lines){
    if(line.startsWith('CREATE TABLE')) schema=true;
    if(line.startsWith('-- MUNICIPIO-FILES ')) expected=Number(line.split(' ')[2]);
    if(!line.startsWith('-- MUNICIPIO-FILE '))continue;
    const [, , name, hash, encoded]=line.split(' ');
    const bytes=Buffer.from(encoded,'base64');
    if(!valid.test(name)||digest(bytes)!==hash) throw new Error('Error de integridad en el adjunto.');
    if(destination) await writeFile(resolve(destination,name),bytes,{flag:'wx',mode:0o600});
    count++;
  }
  if(!schema || expected!==count) throw new Error('Respaldo incompleto.');
  return count;
}
