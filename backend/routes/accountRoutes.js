import { Router } from 'express';
import { randomUUID } from 'node:crypto';
import { ApiError } from '../middleware/errors.js';

export function crearRutasCuentas(servicio, autenticacion, exigirPermiso) {
  const router = Router();
  const actor = req => ({ ...req.admin, requestId: req.requestId || req.admin?.requestId });
  const respond = (handler, status = 200) => async (req, res) => res.status(status).json({ data: await handler(req) });
  // Middleware por ruta: no interceptar rutas públicas de routers montados después.
  const own = [autenticacion.requerirSesion, (req, res, next) => {
    req.requestId ||= req.admin?.requestId || randomUUID();
    res.set('Cache-Control', 'no-store');
    if (['POST', 'PATCH'].includes(req.method) && !req.is('application/json')) return next(new ApiError(415, 'Utiliza Content-Type: application/json.'));
    next();
  }];
  const admin = [...own, exigirPermiso('cuentas.gestionar')];
  router.get('/me/profile', ...own, respond(req => servicio.perfil(actor(req))));
  router.patch('/me/profile', ...own, respond(req => servicio.actualizarPerfil(actor(req), req.body)));
  router.post('/me/security/password', ...own, respond(req => servicio.cambiarClave(actor(req), req.body)));
  router.get('/me/security/sessions', ...own, respond(req => servicio.sesiones(actor(req))));
  router.post('/me/security/sessions/:id/revoke', ...own, respond(req => servicio.revocarSesion(actor(req), req.params.id, req.body)));
  router.post('/access/activate', (req,res,next) => {
    res.set('Cache-Control','no-store');
    if (!req.is('application/json')) return next(new ApiError(415,'Se requiere JSON.'));
    next();
  },respond(req => servicio.activar(req.body)));
  router.post('/admin/accounts/:id/recovery/revoke', ...admin, respond(req => servicio.revocarCodigo(actor(req),req.params.id,req.body)));
  router.post('/admin/accounts/:id/recovery', ...admin, respond(req => servicio.recuperar(actor(req),req.params.id,req.body)));
  router.get('/admin/accounts', ...admin, respond(req => servicio.cuentas(actor(req), req.query)));
  router.post('/admin/accounts', ...admin, respond(req => servicio.crearCuenta(actor(req), req.body), 201));
  router.patch('/admin/accounts/:id', ...admin, respond(req => servicio.actualizarCuenta(actor(req), req.params.id, req.body)));
  router.get('/admin/roles', ...admin, respond(req => servicio.roles(actor(req))));
  router.get('/admin/account-taxpayers', ...admin, respond(req => servicio.contribuyentes(actor(req), req.query)));
  router.get('/admin/accounts/:id/taxpayer-links', ...admin, respond(req => servicio.vinculos(actor(req), req.params.id)));
  router.post('/admin/accounts/:id/taxpayer-links', ...admin, respond(req => servicio.vincular(actor(req), req.params.id, req.body), 201));
  router.post('/admin/accounts/:id/taxpayer-links/:taxpayerId/revoke', ...admin, respond(req => servicio.revocarVinculo(actor(req), req.params.id, req.params.taxpayerId, req.body)));
  return router;
}
