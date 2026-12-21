import { randomUUID } from 'node:crypto';
import { calcularTotales } from '../../shared/cart.js';
import { ApiError } from '../middleware/errors.js';
import { crearCriptografia } from './receiptCrypto.js';
import { crearPasarelas } from './paymentProviders.js';
// Adaptador de pruebas sin BD. La aplicación real utiliza mysqlPaymentService.

import { catalogoInicial } from '../data/products.js';
import { validarCarrito } from './paymentValidation.js';

export function crearPagos({ pasarelas = crearPasarelas(), cripto = crearCriptografia(), moneda = process.env.PAYMENT_CURRENCY || 'USD', frontend = process.env.FRONTEND_URL || 'http://127.0.0.1:5173', catalogo = catalogoInicial } = {}) {
  if (!['USD', 'PEN'].includes(moneda)) throw new Error('PAYMENT_CURRENCY debe ser USD o PEN.');
  const origen = new URL(frontend);
  if (!['http:', 'https:'].includes(origen.protocol) || origen.username || origen.password || origen.pathname !== '/' || origen.search || origen.hash) throw new Error('FRONTEND_URL debe ser un origen válido, sin ruta.');
  if (origen.protocol !== 'https:' && !['localhost', '127.0.0.1', '[::1]'].includes(origen.hostname)) throw new Error('FRONTEND_URL debe utilizar HTTPS fuera del entorno local.');
  const productos = structuredClone(catalogo);
  const pedidos = new Map();
  const claves = new Map();
  const bloqueados = new Set();
  function obtener(id) {
    const pedido = pedidos.get(id);
    if (!pedido) throw new ApiError(404, 'Orden no encontrada.');
    return pedido;
  }
  const reservado = id => [...pedidos.values()].filter(p => p.estado === 'pendiente').reduce((suma, p) => suma + cripto.descifrar(p.detalle).items.filter(i => i.id === id).reduce((s, i) => s + i.cantidad, 0), 0);
  function listarCatalogo() { return productos.map(p => ({ ...p, stock: p.stock - reservado(p.id) })); }
  function vista(pedido) {
    const { items, cupon } = cripto.descifrar(pedido.detalle);
    return { id: pedido.id, proveedor: pedido.proveedor, estado: pedido.estado, moneda, items, cupon, totales: pedido.totales, creadoEn: pedido.creadoEn, pagadoEn: pedido.pagadoEn || null };
  }
  async function exclusivo(id, accion) {
    if (bloqueados.has(id)) throw new ApiError(409, 'Hay una operación pendiente para esta orden. Vuelve a consultar su estado.');
    bloqueados.add(id);
    try { return await accion(obtener(id)); } finally { bloqueados.delete(id); }
  }
  function confirmar(pedido, captura) {
    if (pedido.estado === 'pagado' || pedido.estado === 'reembolsado') return;
    if (pedido.estado !== 'pendiente') throw new ApiError(409, 'La orden ya no admite confirmación.');
    const { items } = cripto.descifrar(pedido.detalle);
    for (const item of items) {
      const p = productos.find(p => p.id === item.id);
      if (p.stock < item.cantidad) throw new ApiError(409, 'Las existencias no permiten confirmar la orden.');
    }
    for (const item of items) productos.find(p => p.id === item.id).stock -= item.cantidad;
    pedido.estado = 'pagado'; pedido.pagadoEn = new Date().toISOString(); pedido.capturaId = captura;
  }
  return {
    configuracion: () => ({ ...pasarelas.configuracion, paypal: { disponible: pasarelas.configuracion.paypal.disponible && moneda === 'USD' }, moneda }),
    catalogo: listarCatalogo,
    listar: () => [...pedidos.values()].reverse().map(vista),
    obtener: id => vista(obtener(id)),
    async checkout(body) {
      const { items, cupon, huella } = validarCarrito(body);
      let pedido = claves.has(body.claveIdempotencia) ? obtener(claves.get(body.claveIdempotencia)) : null;
      if (pedido && pedido.huella !== huella) throw new ApiError(409, 'Esta clave ya corresponde a otro carrito.');
      if (!pedido) {
        if (pedidos.size >= 1000) throw new ApiError(503, 'Se alcanzó el límite de órdenes de esta sesión del servidor.');
        const config = pasarelas.configuracion;
        if (!config[body.proveedor].disponible || (body.proveedor === 'stripe' && !config.stripe.webhook) || (body.proveedor === 'paypal' && moneda !== 'USD')) throw new ApiError(503, 'Configura las credenciales sandbox y el webhook de la pasarela.');
        const disponibles = listarCatalogo();
        const carrito = items.map(item => {
          const producto = disponibles.find(p => p.id === item.id);
          if (!producto) throw new ApiError(400, 'La referencia no existe en el catálogo.');
          if (item.cantidad > producto.stock) throw new ApiError(409, `Existencias insuficientes: ${producto.nombre}.`);
          // Se ignoran precios y descripciones del navegador: autoridad del servidor.
          return { ...producto, cantidad: item.cantidad };
        });
        pedido = { id: randomUUID(), proveedor: body.proveedor, estado: 'pendiente', creadoEn: new Date().toISOString(), moneda, totales: calcularTotales(carrito, cupon), detalle: cripto.cifrar({ items: carrito, cupon }), huella };
        pedidos.set(pedido.id, pedido); claves.set(body.claveIdempotencia, pedido.id);
      }
      return exclusivo(pedido.id, async actual => {
        if (actual.estado !== 'pendiente') throw new ApiError(409, 'Esta orden ya fue procesada. Consulta su estado.');
        if (!actual.url) {
          try {
            const pago = await pasarelas.crear(vista(actual), `${origen.origin}/admin/pagos`);
            const url = new URL(pago.url);
            const host = actual.proveedor === 'stripe' ? 'checkout.stripe.com' : 'www.sandbox.paypal.com';
            if (!pago.id || url.protocol !== 'https:' || url.hostname !== host || url.username || url.password || (url.port && url.port !== '443')) throw new Error('Retorno de pasarela inválido');
            actual.pasarelaId = pago.id; actual.url = url.href;
          } catch (error) {
            // Un timeout no demuestra que el proveedor no creó la orden. El mismo ID permite reintentar sin duplicarla.
            throw error instanceof ApiError ? error : new ApiError(502, 'No se pudo iniciar el pago. Reintenta con el mismo carrito.');
          }
        }
        return { pedido: vista(actual), url: actual.url };
      });
    },
    async capturar(id) {
      return exclusivo(id, async p => {
        if (p.estado === 'pagado' || p.estado === 'reembolsado') return vista(p);
        if (p.proveedor !== 'paypal' || p.estado !== 'pendiente' || !p.pasarelaId) throw new ApiError(409, 'La orden no admite captura.');
        const orden = await pasarelas.capturar(p);
        const unidades = orden.purchase_units;
        const captura = unidades?.[0]?.payments?.captures?.[0];
        if (orden.id !== p.pasarelaId || orden.status !== 'COMPLETED' || unidades.length !== 1 || captura?.status !== 'COMPLETED' || captura.amount?.currency_code !== moneda || captura.amount?.value !== (p.totales.total / 100).toFixed(2) || !captura.id) throw new ApiError(409, 'PayPal no confirmó el importe esperado.');
        confirmar(p, captura.id);
        return vista(p);
      });
    },
    cancelar: id => exclusivo(id, async p => {
      if (p.estado === 'cancelado') return vista(p);
      if (p.estado !== 'pendiente') throw new ApiError(409, 'Una orden pagada no puede cancelarse; corresponde un reembolso.');
      if (p.pasarelaId) await pasarelas.cancelar(p);
      else throw new ApiError(409, 'Reintenta primero la creación para resolver el estado de la pasarela.');
      p.estado = 'cancelado'; return vista(p);
    }),
    reembolsar: id => exclusivo(id, async p => {
      if (p.estado === 'reembolsado') return vista(p);
      if (p.estado !== 'pagado') throw new ApiError(409, 'Solo se reembolsan órdenes pagadas.');
      const respuesta = await pasarelas.reembolsar(p);
      const estado = p.proveedor === 'stripe' ? 'succeeded' : 'COMPLETED';
      if (respuesta.status !== estado) throw new ApiError(409, 'El proveedor todavía no confirmó el reembolso.');
      for (const item of cripto.descifrar(p.detalle).items) productos.find(p => p.id === item.id).stock += item.cantidad;
      p.estado = 'reembolsado'; return vista(p);
    }),
    async webhook(cuerpo, firma) {
      const evento = pasarelas.verificarEvento(cuerpo, firma);
      if (evento.livemode !== false) throw new ApiError(400, 'Solo se permiten eventos sandbox.');
      if (!['checkout.session.completed', 'checkout.session.async_payment_succeeded', 'checkout.session.async_payment_failed', 'checkout.session.expired'].includes(evento.type)) return;
      const sesion = evento.data?.object;
      const p = pedidos.get(sesion?.metadata?.pedido_id);
      if (!p) return; // Otros proyectos pueden compartir la cuenta de pruebas.
      return exclusivo(p.id, async actual => {
        if (actual.proveedor !== 'stripe' || actual.pasarelaId !== sesion.id) throw new ApiError(400, 'La sesión de pago no corresponde a esta orden.');
        if (['checkout.session.expired', 'checkout.session.async_payment_failed'].includes(evento.type)) { if (actual.estado === 'pendiente') actual.estado = 'cancelado'; return; }
        if (sesion.payment_status !== 'paid') return;
        if (sesion.amount_total !== actual.totales.total || sesion.currency !== moneda.toLowerCase() || typeof sesion.payment_intent !== 'string') throw new ApiError(400, 'El importe o moneda del evento no coincide.');
        confirmar(actual, sesion.payment_intent);
      });
    },
    comprobante(id) {
      const p = obtener(id);
      if (!['pagado', 'reembolsado'].includes(p.estado)) throw new ApiError(409, 'El comprobante requiere un pago confirmado.');
      return cripto.firmar({ ...vista(p), entorno: 'sandbox', aviso: 'Comprobante académico sin valor fiscal.' });
    },
    verificarComprobante: datos => cripto.verificar(datos),
  };
}
