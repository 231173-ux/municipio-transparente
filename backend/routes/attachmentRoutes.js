import { Router } from 'express';
import { randomUUID } from 'node:crypto';
import { ApiError } from '../middleware/errors.js';
import { esCuentaCiudadana } from '../../shared/citizens.js';

export function crearRutasAdjuntos(servicio, autenticacion, exigirPermiso) {
  const router = Router();
  const actor = req => ({ ...req.admin, requestId: req.requestId || req.admin?.requestId });
  const privado = (req, res, next) => {
    req.requestId ||= req.admin?.requestId || randomUUID();
    res.set({ 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' });
    next();
  };
  const listar = admin => async (req, res) => {
    res.json({ data: await servicio.listar(actor(req), req.params.id, admin) });
  };
  const descargar = admin => async (req, res) => {
    const archivo = await servicio.descargar(actor(req), req.params.id, req.params.fileId, admin);
    // Express codifica filename/filename* y escapa caracteres especiales.
    res.attachment(archivo.name).type(archivo.mime).set('Content-Length', String(archivo.bytes.length)).send(archivo.bytes);
  };
  // Middleware sólo en estas rutas: el router se monta antes de municipalRoutes
  // sin interceptar sus endpoints públicos ni introducir nuevas rutas públicas.
  const sesion = [autenticacion.requerirSesion, privado];
  const ciudadano = (req, res, next) => esCuentaCiudadana(req.admin) ? next() : next(new ApiError(403, 'Utiliza una cuenta ciudadana para acceder a tus trámites.'));
  router.get('/me/cases/:id/attachments', ...sesion, ciudadano, listar(false));
  router.post('/me/cases/:id/attachments', ...sesion, ciudadano, async (req, res) => {
    if (!req.is('application/json')) throw new ApiError(415, 'Utiliza Content-Type: application/json.');
    res.status(201).json({ data: await servicio.cargar(actor(req), req.params.id, req.body) });
  });
  router.get('/me/cases/:id/attachments/:fileId/download', ...sesion, ciudadano, descargar(false));
  router.get('/admin/cases/:id/attachments', ...sesion, exigirPermiso('tramites.gestionar'), listar(true));
  router.get('/admin/cases/:id/attachments/:fileId/download', ...sesion, exigirPermiso('tramites.gestionar'), descargar(true));
  return router;
}
