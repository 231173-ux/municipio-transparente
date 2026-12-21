import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { crearDatosIniciales } from "../data/portal.js";
import { tiposArchivo } from "../../shared/files.js";
import { ApiError } from "../middleware/errors.js";

// Adaptador aislado para pruebas rápidas. El servidor utiliza mysqlPortalRepository.
export function crearRepositorio() {
  const datos = crearDatosIniciales();
  const archivos = new Map(datos.documentos.map(item => [String(item.id), {
    contenido: readFileSync(new URL(`../assets/${item.archivoNombre}`, import.meta.url)),
    nombre: item.archivoNombre,
    tipo: tiposArchivo[item.formato.toLowerCase()],
  }]));
  const maximoArchivos = 64 * 1024 * 1024;
  let bytesUsados = [...archivos.values()].reduce((total, archivo) => total + archivo.contenido.length, 0);

  function guardarArchivo(id, archivo) {
    const anteriores = archivos.get(String(id))?.contenido.length || 0;
    const siguientes = bytesUsados - anteriores + archivo.contenido.length;
    if (siguientes > maximoArchivos) throw new ApiError(413, "No hay espacio disponible para más archivos. Elimina archivos que ya no necesites.");
    archivos.set(String(id), archivo);
    bytesUsados = siguientes;
  }

  return {
    listar: clave => datos[clave].map(item => ({ ...item })),
    obtener: (clave, id) => datos[clave].find(item => String(item.id) === String(id)),
    archivo: id => archivos.get(String(id)),
    guardar(clave, registro, id, archivo) {
      const guardado = { ...registro, id: id ?? randomUUID() };
      if (archivo) guardarArchivo(guardado.id, archivo);
      if (id == null) datos[clave].push(guardado);
      else datos[clave] = datos[clave].map(item => String(item.id) === String(id) ? guardado : item);
      return { ...guardado };
    },
    eliminar(clave, id) {
      datos[clave] = datos[clave].filter(item => String(item.id) !== String(id));
      if (clave === "documentos") {
        bytesUsados -= archivos.get(String(id))?.contenido.length || 0;
        archivos.delete(String(id));
      }
    },
  };
}
