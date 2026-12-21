export class ApiError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

// Los cuatro argumentos son necesarios para que Express reconozca este middleware.
export function errorHandler(error, req, res, next) {
  if (res.headersSent) return next(error);
  if (error.type === "entity.too.large") {
    return res.status(413).json({ error: { mensaje: "El contenido supera el tamaño permitido." } });
  }
  if (error.type === "entity.parse.failed") {
    return res.status(400).json({ error: { mensaje: "El cuerpo de la solicitud debe ser JSON válido." } });
  }
  const status = error instanceof ApiError ? error.status : 500;
  // Evitar que errores de SDK registren credenciales o respuestas completas del proveedor.
  if (status === 500) console.error('Error interno de la API:', error.name);
  const mensaje = status === 500 ? 'No se pudo completar la operación.' : error.message;
  res.status(status).json({ error: { mensaje, ...(req.originalUrl?.startsWith('/api/v1') ? { message: mensaje, code: `HTTP_${status}`, requestId: req.requestId } : {}) } });
}
