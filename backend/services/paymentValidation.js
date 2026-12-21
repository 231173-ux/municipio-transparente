import { createHash } from 'node:crypto';
import { calcularTotales } from '../../shared/cart.js';
import { ApiError } from '../middleware/errors.js';
const uuid = value => typeof value === 'string' && /^[a-f\d]{8}(-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(value);
export function validarCarrito(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).some(k => !['proveedor', 'items', 'cupon', 'claveIdempotencia'].includes(k)) || !['stripe', 'paypal'].includes(body.proveedor) || !uuid(body.claveIdempotencia)) throw new ApiError(400, 'Proveedor o clave de idempotencia inválidos.');
  if (!Array.isArray(body.items) || !body.items.length || body.items.length > 30 || typeof (body.cupon ?? '') !== 'string' || (body.cupon || '').length > 30) throw new ApiError(400, 'El carrito o cupón no es válido.');
  const ids = new Set();
  const items = body.items.map(item => {
    if (!item || !Number.isInteger(item.id) || !Number.isInteger(item.cantidad) || item.cantidad < 1 || item.cantidad > 100 || ids.has(item.id)) throw new ApiError(400, 'Utiliza referencias únicas y cantidades enteras positivas.');
    ids.add(item.id); return { id: item.id, cantidad: item.cantidad };
  }).sort((a, b) => a.id - b.id);
  const cupon = (body.cupon || '').trim().toUpperCase();
  if (cupon && !calcularTotales([], cupon).cuponValido) throw new ApiError(400, 'El cupón no es válido.');
  const huella = createHash('sha256').update(JSON.stringify({ items, cupon, proveedor: body.proveedor })).digest('hex');
  return { items, cupon, huella };
}
