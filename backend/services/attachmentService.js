import { createHash, randomUUID } from 'node:crypto';
import { constants } from 'node:fs';
import { lstat, mkdir, open, realpath, unlink } from 'node:fs/promises';
import path from 'node:path';
import { transaccion } from '../database/connection.js';
import { ApiError } from '../middleware/errors.js';
import { iso, objeto, uuid } from './municipalMappers.js';

export const MAX_ATTACHMENT_SIZE = 5 * 1024 * 1024;
const tipos = { pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg' };
const noExiste = () => new ApiError(404, 'Adjunto o expediente no encontrado.');
const invalido = () => new ApiError(400, 'El archivo no corresponde a un PDF, PNG o JPEG válido.');
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const metadatos = row => ({ id: row.id, name: row.nombre, mime: row.mime, size: Number(row.tamano), sha256: row.sha256, createdAt: iso(row.creado_en) });

function pngValido(bytes) {
  if (!bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return false;
  let offset = 8;
  let imagen = false;
  let cabecera = false;
  while (offset + 12 <= bytes.length) {
    const length = bytes.readUInt32BE(offset);
    if (length > bytes.length - offset - 12) return false;
    const tipo = bytes.toString('ascii', offset + 4, offset + 8);
    if (!/^[A-Za-z]{4}$/.test(tipo)) return false;
    // Verifica CRC de cada chunk para rechazar firmas pegadas a contenido ajeno.
    let crc = 0xffffffff;
    for (let i = offset + 4; i < offset + 8 + length; i++) {
      crc ^= bytes[i];
      for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
    }
    if (((crc ^ 0xffffffff) >>> 0) !== bytes.readUInt32BE(offset + 8 + length)) return false;
    if (!cabecera) {
      if (tipo !== 'IHDR' || length !== 13 || !bytes.readUInt32BE(offset + 8) || !bytes.readUInt32BE(offset + 12)) return false;
      const depth = bytes[offset + 16];
      const color = bytes[offset + 17];
      if (!({ 0: [1, 2, 4, 8, 16], 2: [8, 16], 3: [1, 2, 4, 8], 4: [8, 16], 6: [8, 16] })[color]?.includes(depth)) return false;
      if (bytes[offset + 18] || bytes[offset + 19] || bytes[offset + 20] > 1) return false;
      cabecera = true;
    } else if (tipo === 'IHDR') return false;
    if (tipo === 'IDAT' && length) imagen = true;
    offset += length + 12;
    if (tipo === 'IEND') return length === 0 && imagen && offset === bytes.length;
  }
  return false;
}

function jpegValido(bytes) {
  if (bytes.length < 12 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return false;
  let offset = 2;
  let frame = false;
  let scan = false;
  let entropy = false;
  while (offset < bytes.length) {
    if (entropy && bytes[offset] !== 0xff) { offset++; continue; }
    if (bytes[offset++] !== 0xff) return false;
    while (offset < bytes.length && bytes[offset] === 0xff) offset++;
    const marker = bytes[offset++];
    if (entropy && (marker === 0 || (marker >= 0xd0 && marker <= 0xd7))) continue;
    if (marker === 0xd9) return frame && scan && offset === bytes.length;
    if (marker === undefined || marker === 0 || marker === 0xd8 || (marker >= 0xd0 && marker <= 0xd7)) return false;
    entropy = false;
    if (offset + 2 > bytes.length) return false;
    const length = bytes.readUInt16BE(offset);
    if (length < 2 || offset + length > bytes.length) return false;
    if ([0xc0, 0xc1, 0xc2].includes(marker)) {
      if (length < 11 || !bytes.readUInt16BE(offset + 3) || !bytes.readUInt16BE(offset + 5)) return false;
      const components = bytes[offset + 7];
      if (!components || length !== 8 + components * 3) return false;
      frame = true;
    }
    if (marker === 0xda) {
      const components = bytes[offset + 2];
      if (!frame || !components || length !== 6 + components * 2) return false;
      scan = true;
      entropy = true;
    }
    offset += length;
  }
  return false;
}

function pdfValido(bytes) {
  const header = bytes.subarray(0, 16).toString('latin1');
  const tail = bytes.subarray(Math.max(0, bytes.length - 1024)).toString('latin1');
  const end = /startxref\s+(\d+)\s+%%EOF[\t\r\n ]*$/.exec(tail);
  if (!/^%PDF-(?:1\.[0-7]|2\.0)[\r\n]/.test(header) || !end) return false;
  const offset = Number(end[1]);
  if (!Number.isSafeInteger(offset) || offset < 9 || offset >= bytes.length) return false;
  // Admite tablas xref clásicas y objetos xref comprimidos, sin renderizar el PDF.
  const xref = bytes.subarray(offset).toString('latin1');
  const body = bytes.subarray(0, offset).toString('latin1');
  if (!/\d+\s+\d+\s+obj\s/.test(body) || !/\bendobj\b/.test(body)) return false;
  if (/^xref\s/.test(xref)) {
    return /^xref\s+\d+\s+\d+\s+\d{10}\s+\d{5}\s+[nf]\s/.test(xref) &&
      /trailer\s*<<[\s\S]*\/Root\s+\d+\s+\d+\s+R\b/.test(xref) && /\/Size\s+\d+\b/.test(xref);
  }
  return /^\d+\s+\d+\s+obj\s*<</.test(xref) && /\/Type\s*\/XRef\b/.test(xref) &&
    /\/Root\s+\d+\s+\d+\s+R\b/.test(xref) && /\/W\s*\[/.test(xref) && /stream[\r\n]/.test(xref) && /endstream\s+endobj/.test(xref);
}

export function validarAdjunto(body) {
  objeto(body, ['name', 'mime', 'content']);
  const { name, mime, content } = body;
  if (typeof name !== 'string' || name !== name.trim() || name.length > 180 ||
      !/^[^./\\][^/\\]*\.(pdf|png|jpe?g)$/i.test(name) || /[\p{C}<>:"|?*]/u.test(name)) throw invalido();
  const extension = name.slice(name.lastIndexOf('.') + 1).toLowerCase();
  if (mime !== tipos[extension]) throw invalido();
  if (typeof content !== 'string' || !content.length) throw invalido();
  if (content.length > 4 * Math.ceil(MAX_ATTACHMENT_SIZE / 3)) throw new ApiError(413, 'El archivo supera el límite de 5 MB.');
  if (content.length % 4 || !/^[A-Za-z0-9+/]*={0,2}$/.test(content)) throw invalido();
  const bytes = Buffer.from(content, 'base64');
  if (bytes.length > MAX_ATTACHMENT_SIZE) throw new ApiError(413, 'El archivo supera el límite de 5 MB.');
  if (!bytes.length || bytes.toString('base64') !== content) throw invalido();
  if (!(mime === 'application/pdf' ? pdfValido(bytes) : mime === 'image/png' ? pngValido(bytes) : jpegValido(bytes))) throw invalido();
  return { name, mime, bytes, size: bytes.length, sha256: hash(bytes) };
}

export function crearServicioAdjuntos(pool, { storagePath } = {}) {
  const raiz = path.resolve(storagePath ?? (process.env.STORAGE_PATH || '.storage'));
  if (raiz === path.parse(raiz).root || raiz.split(/[\\/]/).some(part => ['public', 'dist'].includes(part.toLowerCase()))) {
    throw new ApiError(500, 'El almacenamiento privado no está disponible.');
  }

  // Rechaza también junctions de Windows y symlinks en cualquier ancestro.
  // El directorio debe pertenecer al proceso: Node no ofrece openat portable.
  async function comprobarRaiz(crear = false) {
    const base = path.parse(raiz).root;
    let actual = base;
    for (const part of path.relative(base, raiz).split(path.sep)) {
      actual = path.join(actual, part);
      let stat;
      try { stat = await lstat(actual); }
      catch (error) {
        if (!crear || error.code !== 'ENOENT') throw error;
        try { await mkdir(actual, { mode: 0o700 }); }
        catch (problem) { if (problem.code !== 'EEXIST') throw problem; }
        stat = await lstat(actual);
      }
      if (stat.isSymbolicLink() || !stat.isDirectory()) throw new ApiError(500, 'El almacenamiento privado no está disponible.');
    }
    if (path.relative(raiz, await realpath(raiz)) !== '') throw new ApiError(500, 'El almacenamiento privado no está disponible.');
  }

  function destino(key) {
    if (typeof key !== 'string' || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(key)) throw noExiste();
    const target = path.join(raiz, key);
    if (path.dirname(target) !== raiz) throw noExiste();
    return target;
  }

  async function autorizar(db, actor, caseId, admin, bloquear = false) {
    if (!actor?.id) throw new ApiError(401, 'Se requiere una sesión activa.');
    const actorId = uuid(actor.id);
    if (admin && !actor.permisos?.includes('tramites.gestionar')) throw new ApiError(403, 'No tienes permiso para esta operación.');
    const [[usuario]] = await db.execute('SELECT id FROM usuarios WHERE id = ? AND activo = TRUE', [actorId]);
    if (!usuario) throw new ApiError(401, 'Sesión inválida.');
    const [[expediente]] = await db.execute(`SELECT id, usuario_id, estado FROM expedientes WHERE id = ?${bloquear ? ' FOR UPDATE' : ''}`, [uuid(caseId)]);
    if (!expediente || (!admin && expediente.usuario_id !== actorId)) throw noExiste();
    return expediente;
  }

  async function auditar(db, actor, accion, expedienteId, archivo) {
    await db.execute('INSERT INTO auditoria (id, actor_id, accion, recurso, recurso_id, resumen, request_id) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [randomUUID(), uuid(actor.id), accion, 'expediente_archivo', archivo.id,
        JSON.stringify({ caseId: expedienteId, name: archivo.name, mime: archivo.mime, size: archivo.size, sha256: archivo.sha256 }), actor.requestId ? uuid(actor.requestId) : null]);
  }

  async function listar(actor, caseId, admin = false) {
    await autorizar(pool, actor, caseId, admin);
    const [rows] = await pool.execute('SELECT id, nombre, mime, tamano, sha256, creado_en FROM expediente_archivos WHERE expediente_id = ? ORDER BY creado_en, id', [uuid(caseId)]);
    return rows.map(metadatos);
  }

  async function cargar(actor, caseId, body) {
    // Autoriza antes de procesar contenido y vuelve a comprobar bajo bloqueo.
    await autorizar(pool, actor, caseId, false);
    const archivo = validarAdjunto(body);
    const id = randomUUID();
    const key = randomUUID();
    let propio = null;
    try {
      return await transaccion(pool, async db => {
        const expediente = await autorizar(db, actor, caseId, false, true);
        if (!['PRESENTADO', 'OBSERVADO', 'SUBSANACION'].includes(expediente.estado)) throw new ApiError(409, 'El estado del expediente no permite cargar adjuntos.');
        const [[cuota]] = await db.execute('SELECT COUNT(*) AS total FROM expediente_archivos WHERE expediente_id = ?', [expediente.id]);
        if (Number(cuota.total) >= 10) throw new ApiError(409, 'El expediente ya tiene el máximo de 10 adjuntos.');
        await comprobarRaiz(true);
        const target = destino(key);
        const handle = await open(target, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | (constants.O_NOFOLLOW || 0), 0o600);
        try {
          propio = await handle.stat();
          await comprobarRaiz();
          const actual = await lstat(target);
          if (actual.isSymbolicLink() || !actual.isFile() || actual.dev !== propio.dev || actual.ino !== propio.ino) {
            throw new ApiError(500, 'El almacenamiento privado no está disponible.');
          }
          await handle.writeFile(archivo.bytes);
          await handle.sync();
        } finally { await handle.close(); }
        const createdAt = new Date();
        await db.execute('INSERT INTO expediente_archivos (id, expediente_id, uploader_id, nombre, mime, tamano, sha256, storage_key, creado_en) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
          [id, expediente.id, uuid(actor.id), archivo.name, archivo.mime, archivo.size, archivo.sha256, key, createdAt]);
        const result = { id, name: archivo.name, mime: archivo.mime, size: archivo.size, sha256: archivo.sha256, createdAt: createdAt.toISOString() };
        await auditar(db, actor, 'ATTACHMENT_UPLOADED', expediente.id, result);
        return result;
      });
    } catch (error) {
      if (propio) {
        // Un fallo de commit puede ser ambiguo. Si no se puede confirmar que no
        // está publicado, conserva el archivo para reconciliación del operador.
        try {
          const [[publicado]] = await pool.execute('SELECT id FROM expediente_archivos WHERE id = ? OR storage_key = ?', [id, key]);
          if (!publicado) {
            await comprobarRaiz();
            const target = destino(key);
            const actual = await lstat(target);
            if (!actual.isSymbolicLink() && actual.isFile() && actual.dev === propio.dev && actual.ino === propio.ino) await unlink(target);
          }
        } catch { /* Conserva el archivo si no se puede garantizar su identidad. */ }
      }
      throw error;
    }
  }

  async function descargar(actor, caseId, fileId, admin = false) {
    return transaccion(pool, async db => {
      const expediente = await autorizar(db, actor, caseId, admin);
      const [[row]] = await db.execute('SELECT * FROM expediente_archivos WHERE id = ? AND expediente_id = ?', [uuid(fileId), expediente.id]);
      if (!row) throw noExiste();
      let bytes;
      try {
        await comprobarRaiz();
        const target = destino(row.storage_key);
        const stat = await lstat(target);
        if (stat.isSymbolicLink() || !stat.isFile()) throw noExiste();
        const handle = await open(target, constants.O_RDONLY | (constants.O_NOFOLLOW || 0));
        try {
          const actual = await handle.stat();
          const size = Number(row.tamano);
          if (!actual.isFile() || actual.dev !== stat.dev || actual.ino !== stat.ino || !Number.isSafeInteger(size) || size < 1 || size > MAX_ATTACHMENT_SIZE || actual.size !== size) throw new ApiError(409, 'No se pudo verificar la integridad del adjunto.');
          const buffer = Buffer.alloc(size + 1);
          let read = 0;
          while (read < buffer.length) {
            const { bytesRead } = await handle.read(buffer, read, buffer.length - read, read);
            if (!bytesRead) break;
            read += bytesRead;
          }
          bytes = buffer.subarray(0, read);
          if (read !== size || hash(bytes) !== row.sha256) throw new ApiError(409, 'No se pudo verificar la integridad del adjunto.');
        } finally { await handle.close(); }
      } catch (error) {
        if (['ENOENT', 'ENOTDIR', 'ELOOP'].includes(error.code)) throw noExiste();
        throw error;
      }
      const data = metadatos(row);
      await auditar(db, actor, 'ATTACHMENT_DOWNLOADED', expediente.id, data);
      return { ...data, bytes };
    });
  }
  return { listar, cargar, descargar, preparar: () => comprobarRaiz(true) };
}
