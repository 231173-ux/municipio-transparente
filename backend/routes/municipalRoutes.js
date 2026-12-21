import { Router } from 'express';
import { randomUUID } from 'node:crypto';
import { ApiError } from '../middleware/errors.js';
import { uuid } from '../services/municipalMappers.js';
import { esCuentaCiudadana } from '../../shared/citizens.js';

export function crearRutasMunicipales(servicio, autenticacion, exigirPermiso, { pagosLocales = false, checkout } = {}) {
  const router = Router();
  const actor = req => ({ ...req.admin, requestId: req.requestId || req.admin?.requestId });
  const responder = (handler, status = 200) => async (req, res) => {
    const result = await handler(req);
    res.status(status).json(result?.pagination && Array.isArray(result.items) ? { data: result.items, pagination: result.pagination } : { data: result });
  };
  router.use((req, res, next) => {
    req.requestId ||= req.admin?.requestId || randomUUID();
    if (['POST', 'PATCH'].includes(req.method) && !req.is('application/json')) return next(new ApiError(415, 'Utiliza Content-Type: application/json.'));
    res.set('Cache-Control', 'no-store');
    next();
  });
  // Las rutas públicas deben quedar antes del middleware de sesión.
  router.get('/public/service-catalog', responder(req => servicio.catalogoServicios(req.query)));
  router.get('/public/fee-catalog', responder(req => servicio.catalogoTarifas(req.query)));
  router.post('/public/metrics', async (req, res) => {
    await servicio.metrics.count(req.body);
    res.sendStatus(204);
  });
  router.get('/public/summary', responder(req => servicio.resumen(req.query)));
  router.post('/public/information-requests', responder(req => servicio.crearExpediente({ requestId: req.requestId }, req.body, true), 201));
  router.post('/public/information-requests/:id/track', responder(req => servicio.seguirSolicitud(req.params.id, req.body)));

  router.use(autenticacion.requerirSesion);
  router.use((req,res,next)=>{
    const personalProfile=req.path==='/me/profile';
    if(!personalProfile&&(req.path.startsWith('/me/')||req.method==='POST'&&req.path.startsWith('/payment-orders'))&&!esCuentaCiudadana(req.admin))return next(new ApiError(403,'Esta sección requiere una cuenta ciudadana.'));
    next();
  });
  router.get('/me/profile', responder(req => servicio.perfil(actor(req))));
  router.get('/me/taxpayers', responder(req => servicio.contribuyentes(actor(req), req.query)));
  router.get('/me/obligations', responder(req => servicio.obligaciones(actor(req), req.query)));
  router.get('/me/obligations/:id', responder(req => servicio.obtenerObligacion(actor(req), req.params.id)));
  router.get('/me/payment-orders', responder(req => servicio.ordenes(actor(req), req.query)));
  router.post('/payment-orders', responder(req => {
    const method = req.body?.paymentMethod;
    if (!method || method === 'LOCAL') {
      if (!pagosLocales) throw new ApiError(409, 'Selecciona una pasarela disponible para pagar.');
    } else if (!checkout?.options().methods.some(option => option.code === method && option.available)) {
      throw new ApiError(409, 'La forma de pago seleccionada no está disponible.');
    }
    return servicio.crearOrden(actor(req), req.get('Idempotency-Key'), req.body);
  }, 201));
  router.get('/payment-orders/:id', responder(req => servicio.obtenerOrden(actor(req), req.params.id)));
  router.get('/payment-orders/:id/status', responder(req => servicio.obtenerOrden(actor(req), req.params.id)));
  router.post('/payment-orders/:id/simulate', responder(req => {
    if (!pagosLocales) throw new ApiError(409, 'Solo la pasarela puede confirmar el resultado del pago.');
    return servicio.simular(actor(req), req.params.id, req.body);
  }));
  router.get('/me/payments', responder(req => servicio.pagos(actor(req), req.query)));
  router.get('/me/payments/:id/receipt', async (req, res) => {
    const id = uuid(req.params.id);
    const receipt = await servicio.constancia(actor(req), id);
    res.attachment(`constancia-${id}.json`).json(receipt);
  });
  router.get('/me/cases', responder(req => servicio.expedientes(actor(req), req.query)));
  router.post('/me/cases', responder(req => servicio.crearExpediente(actor(req), req.body), 201));
  router.get('/me/cases/:id', responder(req => servicio.obtenerExpediente(actor(req), req.params.id)));
  router.post('/me/cases/:id/subsanar', responder(req => servicio.cambiarEstadoExpediente(actor(req), req.params.id, req.body)));

  router.get('/admin/reports/usage', exigirPermiso('reportes.leer'), responder(req => servicio.metrics.report(actor(req), req.query)));
  router.get('/admin/dashboard', exigirPermiso('reportes.leer'), responder(req => servicio.dashboard(actor(req), req.query)));
  router.get('/admin/taxpayers', exigirPermiso('obligaciones.leer'), responder(req => servicio.contribuyentes(actor(req), req.query, true)));
  router.get('/admin/concepts', exigirPermiso('conceptos.leer'), responder(req => servicio.conceptos(actor(req), req.query)));
  router.post('/admin/concepts', exigirPermiso('conceptos.editar'), responder(req => servicio.guardarConcepto(actor(req), null, req.body), 201));
  router.patch('/admin/concepts/:id', exigirPermiso('conceptos.editar'), responder(req => servicio.guardarConcepto(actor(req), req.params.id, req.body)));
  router.post('/admin/concepts/:id/submit', exigirPermiso('conceptos.editar'), responder(req => servicio.transicionarConcepto(actor(req), req.params.id, req.body)));
  router.post('/admin/concepts/:id/approve', exigirPermiso('conceptos.aprobar'), responder(req => servicio.transicionarConcepto(actor(req), req.params.id, req.body, true)));
  router.get('/admin/obligations', exigirPermiso('obligaciones.leer'), responder(req => servicio.obligaciones(actor(req), req.query, true)));
  router.post('/admin/obligations/import', exigirPermiso('obligaciones.cargar'), responder(req => servicio.importarObligaciones(actor(req), req.body), 201));
  router.get('/admin/payments', exigirPermiso('pagos.leer'), responder(req => servicio.pagos(actor(req), req.query, true)));
  router.get('/admin/transactions', exigirPermiso('pagos.leer'), responder(req => servicio.ordenes(actor(req), req.query, true)));
  router.post('/admin/payments/:id/verify-refund', exigirPermiso('pagos.devolver'), responder(req => checkout.verifyReturn(actor(req),req.params.id,req.body)));
  router.post('/admin/payments/:id/refund', exigirPermiso('pagos.devolver'), responder(req => servicio.devolver(actor(req), req.params.id, req.body)));
  router.post('/admin/reconciliations/statement', exigirPermiso('pagos.conciliar'), responder(req => servicio.cotejar(actor(req),req.body)));
  router.post('/admin/reconciliations/run', exigirPermiso('pagos.conciliar'), responder(req => servicio.conciliar(actor(req), req.body)));
  router.get('/admin/audit-logs', exigirPermiso('auditoria.leer'), responder(req => servicio.auditoria(actor(req), req.query)));
  router.get('/admin/reports/revenue', exigirPermiso('reportes.leer'), responder(req => servicio.reporte(actor(req), req.query)));
  router.get('/admin/reports/revenue.csv', exigirPermiso('reportes.leer'), async (req, res) => {
    const csv = await servicio.reporteCsv(actor(req), req.query);
    res.attachment('recaudacion-simulacion.csv').type('text/csv; charset=utf-8').send(csv);
  });
  router.get('/admin/cases', exigirPermiso('tramites.gestionar'), responder(req => servicio.expedientes(actor(req), req.query, true)));
  router.patch('/admin/cases/:id/status', exigirPermiso('tramites.gestionar'), responder(req => servicio.cambiarEstadoExpediente(actor(req), req.params.id, req.body, true)));
  return router;
}
