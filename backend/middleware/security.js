import helmet from 'helmet';
import { ApiError } from './errors.js';

const cabecerasBase = helmet({
  // El frontend y API pueden tener distintos orígenes durante el desarrollo.
  crossOriginResourcePolicy: { policy: 'cross-origin' },
  // SAMEORIGIN permite la vista previa de PDF en un iframe propio y bloquea el encuadre externo.
  xFrameOptions: { action: 'sameorigin' },
  strictTransportSecurity: process.env.NODE_ENV === 'production' ? { maxAge: 15552000 } : false,
  referrerPolicy: { policy: 'no-referrer' },
  contentSecurityPolicy: { directives: {
    defaultSrc: ["'self'"], scriptSrc: ["'self'"], styleSrc: ["'self'", "'unsafe-inline'"],
    imgSrc: ["'self'", 'data:', 'blob:'], frameSrc: ["'self'", 'blob:'], objectSrc: ["'none'"],
    frameAncestors: ["'self'"],
    upgradeInsecureRequests: process.env.NODE_ENV === 'production' ? [] : null,
  } },
});

export function cabecerasSeguras(req, res, next) {
  cabecerasBase(req, res, error => {
    if (error) return next(error);
    // Ninguna función del portal necesita cámara, micrófono ni ubicación.
    res.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=(self)');
    next();
  });
}

const rutasWebhook = new Set(['/api/pagos/webhook/stripe', '/api/v1/integrations/payments/stripe/webhook']);

export function limitarEscrituras() {
  const entradas = new Map();
  return (req, res, next) => {
    if (['GET', 'HEAD', 'OPTIONS'].includes(req.method) || rutasWebhook.has(req.path)) return next();
    if (req.get('Sec-Fetch-Site') === 'cross-site') return next(new ApiError(403, 'Solicitud de otro sitio no permitida.'));
    const clave = req.ip || req.socket?.remoteAddress || 'desconocida';
    const ahora = Date.now();
    for (const [ip, entrada] of entradas) if (entrada.expira <= ahora) entradas.delete(ip);
    const entrada = entradas.get(clave) || { cantidad: 0, expira: ahora + 60000 };
    if (entrada.cantidad >= 60 || (!entradas.has(clave) && entradas.size >= 2000)) {
      res.set('Retry-After', '60');
      return next(new ApiError(429, 'Demasiadas operaciones. Espera un minuto.'));
    }
    entrada.cantidad++; entradas.set(clave, entrada); next();
  };
}
