import { Router } from 'express';
import { ApiError } from '../middleware/errors.js';

export function crearRutasPagos(pagos) {
  const router = Router();
  router.use((req, res, next) => {
    if (req.method === 'POST' && !req.is('application/json')) return next(new ApiError(415, 'Utiliza Content-Type: application/json.'));
    next();
  });
  router.get('/config', (req, res) => res.json({ data: pagos.configuracion() }));
  router.get('/catalogo', async (req, res) => res.json({ data: await pagos.catalogo() }));
  router.get('/pedidos', async (req, res) => res.json({ data: await pagos.listar() }));
  router.get('/pedidos/:id', async (req, res) => res.json({ data: await pagos.obtener(req.params.id) }));
  router.post('/checkout', async (req, res) => res.status(201).json({ data: await pagos.checkout(req.body) }));
  for (const accion of ['capturar', 'cancelar', 'reembolsar']) router.post(`/pedidos/:id/${accion}`, async (req, res) => res.json({ data: await pagos[accion](req.params.id) }));
  router.get('/pedidos/:id/comprobante', async (req, res) => {
    const data = await pagos.comprobante(req.params.id);
    res.attachment(`comprobante-${req.params.id}.json`).json(data);
  });
  router.post('/comprobantes/verificar', (req, res) => res.json({ data: { valido: pagos.verificarComprobante(req.body) } }));
  return router;
}
