import { Router } from 'express';
import { crearServicio } from '../services/portalService.js';
import { ApiError } from '../middleware/errors.js';
export function crearPublicoV1(repositorio) {
  const router = Router(); const servicio = crearServicio(repositorio);
  for (const [ruta, tipo] of [['budgets','presupuestos'],['works','obras'],['procurements','contrataciones'],['documents','documentos']]) {
    router.get(`/public/${ruta}`, async (req, res) => {
      const query = {};
      for (const [key, value] of Object.entries(req.query)) {
        if (!['year','status','category','q','page','limit'].includes(key) || typeof value !== 'string') throw new ApiError(400, 'Filtro no válido.');
        if (!['page','limit'].includes(key)) query[({ year: 'anio', status: 'estado', category: 'categoria' })[key] || key] = value;
      }
      const page = Number(req.query.page || 1), limit = Number(req.query.limit || 20);
      if (!Number.isInteger(page) || page < 1 || !Number.isInteger(limit) || limit < 1 || limit > 100) throw new ApiError(400, 'Paginación no válida.');
      const items = await servicio.listar(tipo, query, false);
      res.json({ data: items.slice((page - 1) * limit, page * limit).map(item => ({ ...item, environment: 'SIMULATION', source: 'Datos académicos ficticios; sin fuente oficial' })), pagination: { page, limit, total: items.length } });
    });
    router.get(`/public/${ruta}/:id`, async (req, res) => res.json({ data: { ...await servicio.obtener(tipo, req.params.id, false), environment: 'SIMULATION', source: 'Datos académicos ficticios; sin fuente oficial' } }));
  }
  router.get('/public/documents/:id/download', async (req, res) => {
    const file = await servicio.archivo(req.params.id, false);
    res.set('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(file.nombre).replace(/['()*]/g, char => `%${char.charCodeAt(0).toString(16)}`)}`);
    res.type(file.tipo).send(file.contenido);
  });
  return router;
}
