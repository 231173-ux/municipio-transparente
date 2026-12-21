// Reglas del laboratorio 9: funciones puras y dinero en unidades menores enteras.
export const ENVIO_CENTIMOS = 1000;
export const ENVIO_GRATIS_DESDE = 15000;
const cupones = { AIS10: 10, BIENVENIDA5: 5 };
export function agregar(carrito, producto, cantidad = 1) {
  if (!Number.isInteger(cantidad) || cantidad <= 0 || producto.stock <= 0) return carrito;
  const anterior = carrito.find(item => item.id === producto.id);
  return anterior ? carrito.map(item => item.id === producto.id ? { ...item, cantidad: Math.min(item.cantidad + cantidad, producto.stock), stock: producto.stock } : item)
    : [...carrito, { ...producto, cantidad: Math.min(cantidad, producto.stock) }];
}
export const quitar = (carrito, id) => carrito.filter(item => item.id !== id);
export function cambiarCantidad(carrito, id, cantidad) {
  if (!Number.isInteger(cantidad)) return carrito;
  if (cantidad <= 0) return quitar(carrito, id);
  return carrito.map(item => item.id === id ? { ...item, cantidad: Math.min(cantidad, item.stock) } : item);
}
export const contarUnidades = carrito => carrito.reduce((total, item) => total + item.cantidad, 0);
export function calcularTotales(carrito, cupon = '') {
  const subtotal = carrito.reduce((suma, item) => suma + item.precioCentimos * item.cantidad, 0);
  const codigo = String(cupon).trim().toUpperCase();
  const porcentaje = Object.hasOwn(cupones, codigo) ? cupones[codigo] : 0;
  const descuento = Math.round(subtotal * porcentaje / 100);
  const envio = !carrito.length || subtotal - descuento >= ENVIO_GRATIS_DESDE ? 0 : ENVIO_CENTIMOS;
  const total = subtotal - descuento + envio;
  const igv = Math.round(total * 18 / 118);
  return { subtotal, descuento, envio, total, igv, base: total - igv, cuponValido: porcentaje > 0, faltaParaEnvioGratis: envio ? ENVIO_GRATIS_DESDE - subtotal + descuento : 0 };
}
export const formatearDinero = (centimos, moneda = 'USD') => new Intl.NumberFormat('es-PE', { style: 'currency', currency: moneda }).format(centimos / 100);
