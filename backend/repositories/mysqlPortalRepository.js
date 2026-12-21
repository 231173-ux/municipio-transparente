import { randomUUID } from "node:crypto";
import { leerJson, transaccion } from "../database/connection.js";
import { ApiError } from "../middleware/errors.js";
import { crearEditorial, registrarEditorial } from '../services/editorial.js';

const tipos = new Set(["presupuestos", "obras", "contrataciones", "documentos"]);
const maximoArchivos = 64 * 1024 * 1024;
const noExiste = () => new ApiError(404, "El registro no existe o no está publicado.");

function validarTipo(clave) {
  if (!tipos.has(clave)) throw new ApiError(404, "Módulo no encontrado.");
}

function representar(fila) {
  if (!fila) return null;
  const datos = leerJson(fila.datos);
  const id = typeof datos.id === "number" && String(datos.id) === fila.id ? datos.id : fila.id;
  return { ...datos, id, publicado: Boolean(fila.publicado), ...(fila.estado ? { estadoEditorial: fila.estado, creadorId: fila.creador_id, version: fila.version } : {}) };
}

async function bloquearCuota(conexion) {
  const [filas] = await conexion.execute("SELECT valor FROM configuracion WHERE clave = ? FOR UPDATE", ["archivos_bytes"]);
  const bytes = filas.length ? Number(leerJson(filas[0].valor)) : NaN;
  if (!Number.isSafeInteger(bytes) || bytes < 0) throw new Error("Cuota de archivos sin configurar.");
  return bytes;
}

export function crearRepositorioMySQL(pool) {
  const editorial = crearEditorial(pool);
  return {
    solicitarRevision: (tipo, id, actor) => editorial.solicitar(tipo, id, actor),
    publicar: (tipo, id, publicado, actor) => editorial.publicar(tipo, id, publicado, actor),
    async listar(clave) {
      validarTipo(clave);
      const [filas] = await pool.execute("SELECT r.id,r.datos,r.publicado,v.estado,v.creador_id,v.version FROM registros r LEFT JOIN revisiones_publicacion v ON v.tipo=r.tipo AND v.registro_id=r.id WHERE r.tipo=? AND COALESCE(v.estado,'BORRADOR') <> 'ARCHIVADO'", [clave]);
      return filas.map(representar);
    },
    async obtener(clave, id) {
      validarTipo(clave);
      const [filas] = await pool.execute("SELECT r.id,r.datos,r.publicado,v.estado,v.creador_id,v.version FROM registros r LEFT JOIN revisiones_publicacion v ON v.tipo=r.tipo AND v.registro_id=r.id WHERE r.tipo=? AND r.id=?", [clave, String(id)]);
      return representar(filas[0]);
    },
    async archivo(id) {
      const [filas] = await pool.execute("SELECT nombre, mime, contenido FROM archivos WHERE tipo = ? AND registro_id = ?", ["documentos", String(id)]);
      return filas.length ? { nombre: filas[0].nombre, tipo: filas[0].mime, contenido: filas[0].contenido } : null;
    },
    async guardar(clave, registro, id, archivo, actor) {
      validarTipo(clave);
      if (actor?.id && registro.publicado) throw new ApiError(409, 'Guarda como borrador y envía a un aprobador distinto antes de publicar.');
      try {
        return await transaccion(pool, async conexion => {
          const bytes = await bloquearCuota(conexion);
          let identificador = id ?? randomUUID();
          if (id != null) {
            const [filas] = await conexion.execute("SELECT id, datos, publicado FROM registros WHERE tipo = ? AND id = ? FOR UPDATE", [clave, String(id)]);
            if (!filas.length) throw noExiste();
            identificador = representar(filas[0]).id;
          }
          const guardado = { ...registro, id: identificador, publicado: Boolean(registro.publicado) };
          // archivoUrl es una representación HTTP, nunca parte de los datos persistidos.
          delete guardado.archivoUrl;
          let siguientes = bytes;
          if (archivo) {
            const [anteriores] = await conexion.execute("SELECT OCTET_LENGTH(contenido) AS bytes FROM archivos WHERE tipo = ? AND registro_id = ?", [clave, String(identificador)]);
            siguientes += archivo.contenido.length - Number(anteriores[0]?.bytes || 0);
            if (siguientes > maximoArchivos) throw new ApiError(413, "No hay espacio disponible para más archivos. Elimina archivos que ya no necesites.");
          }
          const codigo = clave === "contrataciones" ? registro.codigo : null;
          if (id == null) {
            await conexion.execute("INSERT INTO registros (tipo, id, datos, publicado, codigo) VALUES (?, ?, ?, ?, ?)", [clave, String(identificador), JSON.stringify(guardado), guardado.publicado, codigo]);
          } else {
            await conexion.execute("UPDATE registros SET datos = ?, publicado = ?, codigo = ? WHERE tipo = ? AND id = ?", [JSON.stringify(guardado), guardado.publicado, codigo, clave, String(id)]);
          }
          if (archivo) {
            await conexion.execute("INSERT INTO archivos (tipo, registro_id, nombre, mime, contenido) VALUES (?, ?, ?, ?, ?) ON DUPLICATE KEY UPDATE nombre = ?, mime = ?, contenido = ?", [clave, String(identificador), archivo.nombre, archivo.tipo, archivo.contenido, archivo.nombre, archivo.tipo, archivo.contenido]);
            await conexion.execute("UPDATE configuracion SET valor = ? WHERE clave = ?", [JSON.stringify(siguientes), "archivos_bytes"]);
          }
          if (actor?.id) await registrarEditorial(conexion, { tipo: clave, id: identificador, datos: guardado, actor, accion: id == null ? 'PUBLICACION_CREADA' : 'PUBLICACION_EDITADA' });
          return { ...guardado, ...(actor?.id ? { estadoEditorial: 'BORRADOR', creadorId: actor.id } : {}) };
        });
      } catch (error) {
        if (clave === "contrataciones" && error.code === "ER_DUP_ENTRY") throw new ApiError(409, "Ya existe una contratación con ese código.");
        throw error;
      }
    },
    async eliminar(clave, id, actor) {
      validarTipo(clave);
      return transaccion(pool, async conexion => {
        const bytes = await bloquearCuota(conexion);
        const [filas] = await conexion.execute("SELECT id, datos, publicado FROM registros WHERE tipo = ? AND id = ? FOR UPDATE", [clave, String(id)]);
        if (!filas.length) return null;
        if (actor?.id) {
          await conexion.execute('UPDATE registros SET publicado=FALSE WHERE tipo=? AND id=?', [clave, String(id)]);
          await registrarEditorial(conexion, { tipo: clave, id, datos: representar(filas[0]), actor, accion: 'PUBLICACION_ARCHIVADA', estado: 'ARCHIVADO' });
          return representar(filas[0]);
        }
        const [archivos] = await conexion.execute("SELECT OCTET_LENGTH(contenido) AS bytes FROM archivos WHERE tipo = ? AND registro_id = ?", [clave, String(id)]);
        await conexion.execute("DELETE FROM registros WHERE tipo = ? AND id = ?", [clave, String(id)]);
        await conexion.execute("UPDATE configuracion SET valor = ? WHERE clave = ?", [JSON.stringify(bytes - Number(archivos[0]?.bytes || 0)), "archivos_bytes"]);
        return representar(filas[0]);
      });
    },
  };
}
