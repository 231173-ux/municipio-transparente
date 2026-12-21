import { Router } from "express";
import { camposModulo } from "../../shared/records.js";
import { ApiError } from "../middleware/errors.js";

export function crearRutas(servicio, { admin = false } = {}) {
  const router = Router();
  router.param("recurso", (req, res, next, recurso) => {
    if (!Object.hasOwn(camposModulo, recurso)) return next(new ApiError(404, "Módulo no encontrado."));
    next();
  });
  router.get("/documentos/:id/archivo", async (req, res) => {
    const archivo = await servicio.archivo(req.params.id, admin);
    res.set("X-Content-Type-Options", "nosniff");
    res.set("Content-Security-Policy", "default-src 'none'; sandbox");
    const nombre = encodeURIComponent(archivo.nombre).replace(/['()*]/g, char => `%${char.charCodeAt(0).toString(16)}`);
    // Content-Disposition permite descargar también desde otro origen.
    res.set("Content-Disposition", `${req.query.descargar === "1" ? "attachment" : "inline"}; filename*=UTF-8''${nombre}`);
    res.type(archivo.tipo).send(archivo.contenido);
  });
  router.get("/:recurso", async (req, res) => {
    const data = await servicio.listar(req.params.recurso, req.query, admin);
    res.json({ data, total: data.length });
  });
  router.get("/:recurso/:id", async (req, res) => {
    res.json({ data: await servicio.obtener(req.params.recurso, req.params.id, admin) });
  });
  if (admin) {
    // La aplicación exige una sesión del servidor antes de entrar a estas rutas.
    router.use((req, res, next) => {
      if (["POST", "PUT", "PATCH"].includes(req.method) && !req.is("application/json")) return next(new ApiError(415, "Utiliza Content-Type: application/json."));
      next();
    });
    router.post("/:recurso", async (req, res) => {
      const data = await servicio.guardar(req.params.recurso, req.body, undefined, req.admin);
      res.location(`/api/admin/${req.params.recurso}/${data.id}`).status(201).json({ data });
    });
    router.put("/:recurso/:id", async (req, res) => {
      res.json({ data: await servicio.guardar(req.params.recurso, req.body, req.params.id, req.admin) });
    });
    router.patch("/:recurso/:id/publicacion", async (req, res) => {
      res.json({ data: await servicio.publicar(req.params.recurso, req.params.id, req.body, req.admin) });
    });
    router.post('/:recurso/:id/revision', async (req, res) => res.json({ data: await servicio.solicitarRevision(req.params.recurso, req.params.id, req.admin) }));
    router.delete("/:recurso/:id", async (req, res) => {
      await servicio.eliminar(req.params.recurso, req.params.id, req.admin);
      res.status(204).end();
    });
  }
  return router;
}
