import { ApiError } from "../middleware/errors.js";
import { validarEntrada, validarObjeto } from "./validation.js";

const normalizar = texto => String(texto).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

export function crearServicio(repositorio) {
  async function obtener(clave, id, admin) {
    const registro = await repositorio.obtener(clave, id);
    if (!registro || (!admin && !registro.publicado)) throw new ApiError(404, "El registro no existe o no está publicado.");
    return registro;
  }
  function representar(clave, registro, admin) {
    const visible = { ...registro };
    if (!admin) { delete visible.creadorId; delete visible.estadoEditorial; delete visible.version; }
    return { ...visible, ...(clave === "documentos" ? {
      archivoUrl: `/api/${admin ? "admin/" : ""}documentos/${registro.id}/archivo`,
    } : {}) };
  }
  return {
    async listar(clave, query, admin) {
      const permitidos = ["q", "anio", "categoria", "estado", ...(admin ? ["publicado"] : [])];
      for (const [key, value] of Object.entries(query)) {
        if (!permitidos.includes(key) || typeof value !== "string") throw new ApiError(400, "Filtro no válido.");
      }
      if (query.anio && (!/^\d{4}$/.test(query.anio) || +query.anio < 2000 || +query.anio > 2100)) throw new ApiError(400, "El año debe estar entre 2000 y 2100.");
      if (query.publicado !== undefined && !["true", "false"].includes(query.publicado)) throw new ApiError(400, "Publicado debe ser true o false.");
      if (query.q?.length > 180) throw new ApiError(400, "La búsqueda supera los 180 caracteres.");
      return (await repositorio.listar(clave)).filter(item => (admin || item.publicado)
        && (!query.anio || item.anio === Number(query.anio))
        && (!query.categoria || item.categoria === query.categoria)
        && (!query.estado || item.estado === query.estado)
        && (query.publicado === undefined || item.publicado === (query.publicado === "true"))
        && (!query.q || ["nombre", "titulo", "categoria", "ubicacion", "codigo", "proveedor", "descripcion"].some(key => normalizar(item[key] || "").includes(normalizar(query.q).trim()))))
        .map(item => representar(clave, item, admin));
    },
    obtener: async (clave, id, admin) => representar(clave, await obtener(clave, id, admin), admin),
    async guardar(clave, body, id, actor) {
      const anterior = id === undefined ? undefined : await obtener(clave, id, true);
      const { registro, archivo } = validarEntrada(clave, body, anterior);
      if (clave === "contrataciones" && (await repositorio.listar(clave)).some(item => normalizar(item.codigo) === normalizar(registro.codigo) && String(item.id) !== String(id))) {
        throw new ApiError(409, "Ya existe una contratación con ese código.");
      }
      return representar(clave, await repositorio.guardar(clave, registro, anterior?.id, archivo, actor), true);
    },
    async publicar(clave, id, body, actor) {
      validarObjeto(body);
      if (Object.keys(body).length !== 1 || typeof body.publicado !== "boolean") throw new ApiError(400, "Envía únicamente el campo publicado como booleano.");
      const anterior = await obtener(clave, id, true);
      if (actor?.id && repositorio.publicar) return representar(clave, await repositorio.publicar(clave, id, body.publicado, actor), true);
      return representar(clave, await repositorio.guardar(clave, { ...anterior, publicado: body.publicado }, anterior.id), true);
    },
    async solicitarRevision(clave, id, actor) {
      await obtener(clave, id, true);
      if (!repositorio.solicitarRevision) throw new ApiError(409, 'La revisión requiere almacenamiento persistente.');
      return repositorio.solicitarRevision(clave, id, actor);
    },
    async eliminar(clave, id, actor) {
      await obtener(clave, id, true);
      await repositorio.eliminar(clave, id, actor);
    },
    async archivo(id, admin) {
      await obtener("documentos", id, admin);
      const archivo = await repositorio.archivo(id);
      if (!archivo) throw new ApiError(404, "Archivo no disponible.");
      return archivo;
    },
  };
}
