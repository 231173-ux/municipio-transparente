import { camposModulo } from "../../shared/records.js";
import { tiposArchivo } from "../../shared/files.js";

const API_URL = (import.meta.env.VITE_API_URL || "/api").replace(/\/$/, "");

async function solicitar(ruta, { signal, body, ...options } = {}) {
  const timeout = AbortSignal.timeout(20000);
  let response;
  try {
    response = await fetch(`${API_URL}${ruta}`, {
      ...options,
      credentials: "include",
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
      headers: body === undefined ? undefined : { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new Error(timeout.aborted ? "La solicitud tardó demasiado. Comprueba la conexión y vuelve a intentarlo." : "Backend desactivado. Inicia el servidor para consultar la información.", { cause: error });
  }
  if (response.status === 204) return null;
  const resultado = await response.json().catch(() => null);
  if (!response.ok) {
    const unavailable = [502, 503, 504].includes(response.status) || (response.status >= 500 && !resultado);
    const error = new Error(unavailable ? "Backend desactivado. Inicia el servidor para consultar la información." : resultado?.error?.mensaje || "No se pudo completar la operación.");
    error.status = response.status;
    throw error;
  }
  if (!resultado || !("data" in resultado)) throw new Error("El servidor devolvió una respuesta no válida.");
  return resultado.data;
}

export const consultarSesion = signal => solicitar("/auth/sesion", { signal });
export const iniciarSesion = (usuario, clave, portal, otp) => solicitar("/auth/login", { method: "POST", body: { usuario, clave, ...(portal?{portal}:{}), ...(otp?{otp}:{}) } });
export const cerrarSesion = () => solicitar("/auth/logout", { method: "POST", body: {} });

function prepararRegistro(registro) {
  return registro.archivoUrl ? {
    ...registro,
    archivoUrl: new URL(registro.archivoUrl, new URL(API_URL, window.location.origin)).href,
  } : registro;
}

function leerArchivo(archivo) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve({
      nombre: archivo.name,
      tipo: tiposArchivo[archivo.name.split(".").pop().toLowerCase()],
      contenido: reader.result.split(",")[1],
    });
    reader.onerror = () => reject(new Error("No se pudo leer el archivo seleccionado."));
    reader.readAsDataURL(archivo);
  });
}

export async function cargarDatos(admin, signal, claves = Object.keys(camposModulo)) {
  const recursos = await Promise.allSettled(claves.map(async clave => {
    const registros = await solicitar(`/${admin ? 'admin/' : ''}${clave}`, { signal });
    return registros.map(prepararRegistro);
  }));
  const datos = {}, errores = [];
  recursos.forEach((r,i)=>{
    if (r.status === 'fulfilled') datos[claves[i]] = r.value;
    else if (admin || r.reason.status === 401) throw r.reason;
    else errores.push(claves[i]);
  });
  return { datos, errores };
}

export async function guardarRegistro(clave, registro) {
  const campos = ["anio", "publicado", "descripcion", ...camposModulo[clave].map(campo => campo.nombre)];
  const body = Object.fromEntries(campos.map(campo => [campo, registro[campo]]));
  if (clave === "documentos" && registro.archivo) body.archivo = await leerArchivo(registro.archivo);
  const nuevo = registro.id == null;
  return prepararRegistro(await solicitar(`/admin/${clave}${nuevo ? "" : `/${registro.id}`}`, { method: nuevo ? "POST" : "PUT", body }));
}

export async function publicarRegistro(clave, id, publicado) {
  return prepararRegistro(await solicitar(`/admin/${clave}/${id}/publicacion`, { method: "PATCH", body: { publicado } }));
}

export function eliminarRegistro(clave, id) {
  return solicitar(`/admin/${clave}/${id}`, { method: "DELETE" });
}
export const enviarRevision = (clave, id) => solicitar(`/admin/${clave}/${id}/revision`, { method: 'POST', body: {} });

export function urlDescarga(url) {
  if (!url || url.startsWith("blob:")) return url;
  const descarga = new URL(url, window.location.origin);
  descarga.searchParams.set("descargar", "1");
  return descarga.href;
}
