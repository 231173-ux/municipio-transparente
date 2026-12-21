import { camposModulo, validarRegistro } from "../../shared/records.js";
import { tiposArchivo, MAX_FILE_BYTES } from "../../shared/files.js";
import { ApiError } from "../middleware/errors.js";

export function validarObjeto(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new ApiError(400, "Envía un objeto JSON con los campos del registro.");
  }
}

function validarArchivo(archivo) {
  validarObjeto(archivo);
  if (Object.keys(archivo).some(key => !["nombre", "tipo", "contenido"].includes(key))) throw new ApiError(400, "El archivo contiene campos desconocidos.");
  const { nombre, tipo, contenido } = archivo;
  if (typeof nombre !== "string" || !nombre.trim() || nombre.length > 180 || /[\\/]/.test(nombre) || [...nombre].some(char => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127)) {
    throw new ApiError(400, "El nombre del archivo no es válido.");
  }
  const extension = nombre.split(".").pop().toLowerCase();
  if (!Object.hasOwn(tiposArchivo, extension) || tipo !== tiposArchivo[extension]) throw new ApiError(400, "Formato de archivo no admitido.");
  if (typeof contenido !== "string" || !contenido.length || contenido.length > Math.ceil(MAX_FILE_BYTES / 3) * 4) {
    throw new ApiError(413, "El archivo debe tener contenido y pesar como máximo 10 MB.");
  }
  const buffer = Buffer.from(contenido, "base64");
  if (buffer.toString("base64") !== contenido) throw new ApiError(400, "El contenido del archivo debe estar codificado en base64.");
  if (!buffer.length || buffer.length > MAX_FILE_BYTES) throw new ApiError(413, "El archivo supera los 10 MB.");
  const firmas = {
    pdf: Buffer.from("%PDF-"), png: Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    jpg: Buffer.from([255, 216, 255]), jpeg: Buffer.from([255, 216, 255]),
    docx: Buffer.from([80, 75, 3, 4]), xlsx: Buffer.from([80, 75, 3, 4]),
    doc: Buffer.from([208, 207, 17, 224, 161, 177, 26, 225]), xls: Buffer.from([208, 207, 17, 224, 161, 177, 26, 225]),
  };
  if (!buffer.subarray(0, firmas[extension].length).equals(firmas[extension])) throw new ApiError(400, "El contenido no coincide con el formato del archivo.");
  return { nombre: nombre.trim(), tipo, contenido: buffer };
}

export function validarEntrada(clave, body, anterior) {
  validarObjeto(body);
  const campos = camposModulo[clave];
  const permitidos = [...campos.map(campo => campo.nombre), "anio", "publicado", "descripcion", ...(clave === "documentos" ? ["archivo"] : [])];
  if (Object.keys(body).some(key => !permitidos.includes(key))) throw new ApiError(400, "El registro contiene campos desconocidos.");
  if (typeof body.anio !== "number" || typeof body.publicado !== "boolean") throw new ApiError(400, "El año debe ser numérico y publicado debe ser un booleano.");
  for (const campo of campos) {
    const tipo = campo.tipo === "number" ? "number" : "string";
    if (typeof body[campo.nombre] !== tipo) throw new ApiError(400, `Revisa el campo ${campo.etiqueta}.`);
  }
  if (body.descripcion !== undefined && typeof body.descripcion !== "string") throw new ApiError(400, "La descripción debe ser texto.");
  const registro = Object.fromEntries(permitidos.filter(key => key !== "archivo" && key in body).map(key => [key, typeof body[key] === "string" ? body[key].trim() : body[key]]));
  registro.descripcion ??= "";
  const archivo = clave === "documentos" && body.archivo !== undefined ? validarArchivo(body.archivo) : undefined;
  if (clave === "documentos") {
    if (!archivo && !anterior) throw new ApiError(400, "Selecciona un archivo para el documento.");
    registro.archivoNombre = archivo?.nombre ?? anterior.archivoNombre;
    registro.formato = archivo ? archivo.nombre.split(".").pop().toUpperCase() : anterior.formato;
  }
  const problema = validarRegistro(clave, { ...registro, archivo: archivo || anterior?.archivoNombre });
  if (problema) throw new ApiError(400, problema);
  return { registro, archivo };
}
