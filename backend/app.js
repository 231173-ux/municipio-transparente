import express from "express";
import cors from "cors";
import { crearRepositorio } from "./repositories/portalRepository.js";
import { crearServicio } from "./services/portalService.js";
import { crearRutas } from "./routes/portalRoutes.js";
import { ApiError, errorHandler } from "./middleware/errors.js";
import { crearAutenticacion } from "./services/authService.js";
import { crearPagos } from "./services/paymentService.js";
import { crearRutasPagos } from "./routes/paymentRoutes.js";
import { cabecerasSeguras, limitarEscrituras } from "./middleware/security.js";
import { servePortal } from './routes/publicPages.js';
import { randomUUID } from 'node:crypto';
import { crearPublicoV1 } from './routes/publicV1.js';

export const origenesLocales = ["http://localhost:5173", "http://127.0.0.1:5173", "http://localhost:4173", "http://127.0.0.1:4173"];

export function crearApp({ origenes = origenesLocales, repositorio = crearRepositorio(), autenticacion = crearAutenticacion({ usuario: process.env.ADMIN_USER, clave: process.env.ADMIN_PASSWORD }), pagos = crearPagos(), almacenamiento = 'memoria', comprobarAlmacenamiento, municipal, extensiones = [], controlAdmin, pagosLegados = true, stripeMunicipalWebhook } = {}) {
  const app = express();
  const servicio = crearServicio(repositorio);
  app.disable("x-powered-by");
  // Evita que un valor JSON con "<", ">" o "&" se interprete como HTML al incrustarlo.
  app.set("json escape", true);
  // El parser simple no crea objetos anidados desde la URL.
  app.set("query parser", "simple");
  if (process.env.TRUST_PROXY === '1') app.set('trust proxy', 1);
  app.use(cabecerasSeguras);
  app.use((req, res, next) => { req.requestId = randomUUID(); res.set('X-Request-Id', req.requestId); next(); });
  app.use(cors({
    credentials: true,
    origin(origin, callback) {
      if (!origin || origenes.includes(origin)) callback(null, true);
      else callback(new ApiError(403, "Origen no permitido."));
    },
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Idempotency-Key"],
    exposedHeaders: ["Location", "Content-Disposition"],
  }));
  // La firma depende de los bytes originales; debe preceder al parser JSON.
  if (stripeMunicipalWebhook) app.post('/api/v1/integrations/payments/stripe/webhook', express.raw({ type: 'application/json', limit: '256kb' }), async (req, res) => {
    res.json(await stripeMunicipalWebhook(req.body, req.get('stripe-signature'), req.requestId));
  });
  if (pagosLegados) app.post('/api/pagos/webhook/stripe', express.raw({ type: 'application/json', limit: '256kb' }), async (req, res) => {
    await pagos.webhook(req.body, req.get('stripe-signature'));
    res.json({ recibido: true });
  });
  // Los eventos voluntarios no consumen el cupo de solicitudes o pagos del vecino.
  const limitarMetricas = limitarEscrituras();
  const limitarOperaciones = limitarEscrituras();
  app.use((req, res, next) => req.path === '/api/v1/public/metrics'
    ? limitarMetricas(req, res, next) : limitarOperaciones(req, res, next));
  // 10 MB binarios ocupan unos 13,4 MB al codificarse como base64.
  app.use(express.json({ limit: "15mb" }));
  app.use((req, res, next) => {
    res.set("Cache-Control", "no-store");
    next();
  });
  app.get('/api/salud', async (req, res) => {
    if (comprobarAlmacenamiento) {
      try { await comprobarAlmacenamiento(); }
      catch { throw new ApiError(503, 'La base de datos no está disponible.'); }
    }
    res.json({ estado: 'ok', almacenamiento });
  });
  app.get('/api/seguridad/tls', (req, res) => res.json({ data: { seguro: req.secure, protocolo: req.socket.getProtocol?.() || null, cifrado: req.socket.getCipher?.().name || null } }));
  app.use("/api/auth", autenticacion.router);
  app.use('/api/v1/auth', autenticacion.router);
  app.use('/api/v1', crearPublicoV1(repositorio));
  for (const extension of extensiones) app.use('/api/v1', extension);
  if (municipal) app.use('/api/v1', municipal);
  if (pagosLegados) app.use('/api/admin/pagos', autenticacion.requerirSesion, crearRutasPagos(pagos));
  else app.use('/api/admin/pagos', autenticacion.requerirSesion, (req, res) => res.status(410).json({ error: { mensaje: 'La tienda académica fue retirada. Consulta las obligaciones y transacciones municipales.' } }));
  app.use("/api/admin", autenticacion.requerirSesion, ...(controlAdmin ? [controlAdmin] : []), crearRutas(servicio, { admin: true }));
  app.use("/api", crearRutas(servicio));
  servePortal(app, servicio, process.env.SERVE_FRONTEND === 'true' || process.env.NODE_ENV === 'production');
  app.use((req, res, next) => next(new ApiError(404, "Ruta no encontrada.")));
  app.use(errorHandler);
  return app;
}
