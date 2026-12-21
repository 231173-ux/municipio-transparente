import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { crearDatosIniciales } from '../data/portal.js';
import { tiposArchivo } from '../../shared/files.js';
import { transaccion } from './connection.js';

const version = '008_publicaciones_iniciales';

// Solo se incluyen contenidos públicos verificados contra el origen. Nunca cuentas ni operaciones.
export function publicacionesIniciales() {
  const lote = [];
  const origen = crearDatosIniciales();
  for (const tipo of ['presupuestos', 'obras', 'contrataciones', 'documentos']) {
    for (const datos of origen[tipo]) {
      if (datos.publicado !== true) continue;
      const archivo = tipo === 'documentos' ? {
        mime: tiposArchivo[datos.formato.toLowerCase()],
        contenido: readFileSync(new URL('../assets/' + datos.archivoNombre, import.meta.url)),
      } : null;
      lote.push({ tipo, datos, archivo });
    }
  }
  return lote;
}

export function huellaPublicaciones(lote) {
  const hash = createHash('sha256');
  for (const { tipo, datos, archivo } of lote) {
    hash.update(JSON.stringify([tipo, datos, archivo?.mime, archivo?.contenido.length]));
    if (archivo) hash.update(archivo.contenido);
  }
  return hash.digest('hex');
}

export function importarPublicaciones(pool, huella) {
  return transaccion(pool, async cx => {
    // Coordinar con las escrituras del portal y con otras réplicas.
    const [[cuota]] = await cx.execute('SELECT valor FROM configuracion WHERE clave=? FOR UPDATE', ['archivos_bytes']);
    const [[aplicada]] = await cx.execute('SELECT version FROM migraciones WHERE version=?', [version]);
    if (aplicada) return 0;

    const [[existentes]] = await cx.query('SELECT 1 FROM registros LIMIT 1');
    const [[revisiones]] = await cx.query('SELECT 1 FROM revisiones_publicacion LIMIT 1');
    if (existentes || revisiones || Number(cuota?.valor) !== 0) {
      throw Error('La importación inicial requiere un portal sin registros ni revisiones.');
    }
    const lote = publicacionesIniciales();
    if (!lote.length || huella !== huellaPublicaciones(lote)) throw Error('El contenido no coincide con el origen autorizado.');
    const bytes = lote.reduce((total, item) => total + (item.archivo?.contenido.length || 0), 0);
    if (bytes > 64 * 1024 * 1024) throw Error('La importación excede la cuota de archivos.');

    for (const { tipo, datos, archivo } of lote) {
      const id = String(datos.id);
      await cx.execute('INSERT INTO registros (tipo,id,datos,publicado,codigo) VALUES (?,?,?,1,?)',
        [tipo, id, JSON.stringify(datos), tipo === 'contrataciones' ? datos.codigo : null]);
      await cx.execute('INSERT INTO revisiones_publicacion (tipo,registro_id,estado) VALUES (?,?,?)',
        [tipo, id, 'PUBLICADO']);
      if (archivo) {
        await cx.execute('INSERT INTO archivos (tipo,registro_id,nombre,mime,contenido) VALUES (?,?,?,?,?)',
          [tipo, id, datos.archivoNombre, archivo.mime, archivo.contenido]);
      }
    }
    await cx.execute('UPDATE configuracion SET valor=? WHERE clave=?', [JSON.stringify(bytes), 'archivos_bytes']);
    await cx.execute('INSERT INTO migraciones (version) VALUES (?)', [version]);
    return lote.length;
  });
}
