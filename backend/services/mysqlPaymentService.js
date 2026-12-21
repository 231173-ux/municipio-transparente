import { randomUUID } from 'node:crypto';
import { transaccion, leerJson } from '../database/connection.js';
import { crearPasarelas } from './paymentProviders.js';
import { crearCriptografia } from './receiptCrypto.js';
import { validarCarrito } from './paymentValidation.js';
import { calcularTotales } from '../../shared/cart.js';
import { ApiError } from '../middleware/errors.js';

export function crearPagosMySQL(pool, { pasarelas = crearPasarelas(), cripto = crearCriptografia(), moneda = process.env.PAYMENT_CURRENCY || 'USD', frontend = process.env.FRONTEND_URL || 'http://127.0.0.1:5173' } = {}) {
  if (!['USD', 'PEN'].includes(moneda)) throw new Error('PAYMENT_CURRENCY debe ser USD o PEN.');
  const origen = new URL(frontend);
  if (!['http:', 'https:'].includes(origen.protocol) || origen.username || origen.password || origen.pathname !== '/' || origen.search || origen.hash || (origen.protocol !== 'https:' && !['localhost', '127.0.0.1', '[::1]'].includes(origen.hostname))) throw new Error('FRONTEND_URL requiere un origen HTTPS, salvo localhost.');
  const representar = fila => fila ? {
    id: fila.id, claveIdempotencia: fila.clave_idempotencia, huella: fila.huella,
    proveedor: fila.proveedor, estado: fila.estado, moneda: fila.moneda, totales: leerJson(fila.totales),
    detalle: leerJson(fila.detalle_cifrado), creadoEn: fila.creado_en, pagadoEn: fila.pagado_en,
    pasarelaId: fila.pasarela_id, capturaId: fila.captura_id, url: fila.url_pago,
    operacion: fila.operacion, leaseToken: fila.lease_token, leaseHasta: Number(fila.lease_hasta || 0),
  } : null;
  async function cargar(id, cx = pool, bloquear = false) {
    const [[fila]] = await cx.execute(`SELECT * FROM pedidos WHERE id=?${bloquear ? ' FOR UPDATE' : ''}`, [id]);
    if (!fila) throw new ApiError(404, 'Orden no encontrada.');
    return representar(fila);
  }
  function vista(p) {
    const { items, cupon } = cripto.descifrar(p.detalle);
    return { id: p.id, proveedor: p.proveedor, estado: p.estado, moneda: p.moneda, items, cupon, totales: p.totales, creadoEn: p.creadoEn, pagadoEn: p.pagadoEn || null };
  }
  async function productos(cx = pool) {
    const [filas] = await cx.query('SELECT id,nombre,descripcion,precio_centimos,stock-reservado AS disponibles FROM productos ORDER BY id');
    return filas.map(p => ({ id: p.id, nombre: p.nombre, descripcion: p.descripcion, precioCentimos: p.precio_centimos, stock: p.disponibles }));
  }
  async function reclamar(id, accion) {
    return transaccion(pool, async cx => {
      const p = await cargar(id, cx, true);
      if (p.leaseHasta > Date.now()) throw new ApiError(409, 'Hay una operación pendiente. Actualiza el estado antes de reintentar.');
      if (accion === 'crear' && p.url) return { p, token: null };
      if (accion === 'capturar' && ['pagado', 'reembolsado'].includes(p.estado)) return { p, token: null };
      if (accion === 'reembolsar' && p.estado === 'reembolsado') return { p, token: null };
      if (accion === 'cancelar' && p.estado === 'cancelado') return { p, token: null };
      if (p.operacion && p.operacion !== accion) throw new ApiError(409, `Debe resolverse primero la operación ${p.operacion} de esta orden.`);
      if (accion === 'reembolsar' ? p.estado !== 'pagado' : p.estado !== 'pendiente') throw new ApiError(409, 'El estado de la orden no permite esta operación.');
      const token = randomUUID();
      await cx.execute('UPDATE pedidos SET operacion=?,lease_token=?,lease_hasta=? WHERE id=?', [accion, token, Date.now() + 90000, id]);
      return { p, token };
    });
  }
  async function liberar(id, token, incierto) {
    // Tras un timeout, solo se permite reintentar la MISMA operación con el mismo ID del proveedor.
    await pool.execute('UPDATE pedidos SET lease_hasta=0,lease_token=NULL,operacion=IF(?,operacion,NULL) WHERE id=? AND lease_token=?', [incierto, id, token]);
  }
  async function ejecutar(id, accion, proveedor, completar) {
    const { p, token } = await reclamar(id, accion);
    if (!token) return p;
    let respuesta;
    try { respuesta = await proveedor(p); }
    catch (error) {
      await liberar(id, token, !(error instanceof ApiError && [400, 409, 503].includes(error.status)));
      throw error instanceof ApiError ? error : new ApiError(502, 'No se pudo confirmar la respuesta de la pasarela. Reintenta la misma operación.');
    }
    try {
      return await transaccion(pool, async cx => {
        const actual = await cargar(id, cx, true);
        if (actual.leaseToken !== token) throw new ApiError(409, 'Otra operación está comprobando esta orden.');
        await completar(cx, actual, respuesta);
        await cx.execute('UPDATE pedidos SET operacion=NULL,lease_token=NULL,lease_hasta=NULL WHERE id=? AND lease_token=?', [id, token]);
        return cargar(id, cx);
      });
    } catch (error) {
      // La respuesta ya puede representar un cobro: conservar el tipo para conciliar mediante un reintento idempotente.
      await liberar(id, token, true);
      throw error;
    }
  }
  async function cambiarStock(cx, p, accion) {
    const [items] = await cx.execute('SELECT producto_id,cantidad FROM pedido_items WHERE pedido_id=? ORDER BY producto_id', [p.id]);
    for (const item of items) {
      let sql;
      if (accion === 'pagar') sql = 'UPDATE productos SET stock=stock-?,reservado=reservado-? WHERE id=? AND stock>=? AND reservado>=?';
      else if (accion === 'cancelar') sql = 'UPDATE productos SET reservado=reservado-? WHERE id=? AND reservado>=?';
      else sql = 'UPDATE productos SET stock=stock+? WHERE id=?';
      const valores = accion === 'pagar' ? [item.cantidad, item.cantidad, item.producto_id, item.cantidad, item.cantidad] : accion === 'cancelar' ? [item.cantidad, item.producto_id, item.cantidad] : [item.cantidad, item.producto_id];
      const [resultado] = await cx.execute(sql, valores);
      if (resultado.affectedRows !== 1) throw new ApiError(409, 'No se pudo conciliar el stock de la orden.');
    }
  }
  async function confirmar(cx, p, captura) {
    if (['pagado', 'reembolsado'].includes(p.estado)) return;
    if (p.estado !== 'pendiente') throw new ApiError(409, 'La orden ya no admite confirmación.');
    await cambiarStock(cx, p, 'pagar');
    await cx.execute('UPDATE pedidos SET estado=?,captura_id=?,pagado_en=?,operacion=NULL,lease_token=NULL,lease_hasta=NULL WHERE id=?', ['pagado', captura, new Date().toISOString(), p.id]);
  }
  async function preparar(body) {
    const { items, cupon, huella } = validarCarrito(body);
    try {
      return await transaccion(pool, async cx => {
        const [[existente]] = await cx.execute('SELECT * FROM pedidos WHERE clave_idempotencia=? FOR UPDATE', [body.claveIdempotencia]);
        if (existente) {
          if (existente.huella !== huella) throw new ApiError(409, 'Esta clave ya corresponde a otro carrito.');
          return representar(existente);
        }
        const config = pasarelas.configuracion;
        if (!config[body.proveedor].disponible || (body.proveedor === 'stripe' && !config.stripe.webhook) || (body.proveedor === 'paypal' && moneda !== 'USD')) throw new ApiError(503, 'Configura las credenciales sandbox y el webhook de la pasarela.');
        const carrito = [];
        for (const item of items) {
          const [[p]] = await cx.execute('SELECT * FROM productos WHERE id=? FOR UPDATE', [item.id]);
          if (!p) throw new ApiError(400, 'La referencia no existe en el catálogo.');
          if (p.stock - p.reservado < item.cantidad) throw new ApiError(409, `Existencias insuficientes: ${p.nombre}.`);
          carrito.push({ id: p.id, nombre: p.nombre, precioCentimos: p.precio_centimos, stock: p.stock - p.reservado, cantidad: item.cantidad });
        }
        const id = randomUUID();
        await cx.execute('INSERT INTO pedidos (id,clave_idempotencia,huella,proveedor,estado,moneda,totales,detalle_cifrado,creado_en) VALUES (?,?,?,?,?,?,?,?,?)', [id, body.claveIdempotencia, huella, body.proveedor, 'pendiente', moneda, JSON.stringify(calcularTotales(carrito, cupon)), JSON.stringify(cripto.cifrar({ items: carrito, cupon })), new Date().toISOString()]);
        for (const item of carrito) {
          await cx.execute('INSERT INTO pedido_items (pedido_id,producto_id,cantidad,precio_centimos) VALUES (?,?,?,?)', [id, item.id, item.cantidad, item.precioCentimos]);
          await cx.execute('UPDATE productos SET reservado=reservado+? WHERE id=?', [item.cantidad, item.id]);
        }
        return cargar(id, cx);
      });
    } catch (error) {
      if (error.code === 'ER_DUP_ENTRY' || error.code === 'ER_LOCK_DEADLOCK') {
        const [[existente]] = await pool.execute('SELECT * FROM pedidos WHERE clave_idempotencia=?', [body.claveIdempotencia]);
        if (existente && existente.huella === huella) return representar(existente);
        throw new ApiError(409, 'Hay otra operación para este carrito. Reintenta con la misma clave.');
      }
      throw error;
    }
  }
  return {
    configuracion: () => ({ ...pasarelas.configuracion, paypal: { disponible: pasarelas.configuracion.paypal.disponible && moneda === 'USD' }, moneda }),
    catalogo: productos,
    async listar() { const [filas] = await pool.query('SELECT * FROM pedidos ORDER BY creado_en DESC'); return filas.map(f => vista(representar(f))); },
    obtener: async id => vista(await cargar(id)),
    async checkout(body) {
      const preparado = await preparar(body);
      const p = await ejecutar(preparado.id, 'crear', p => pasarelas.crear(vista(p), `${origen.origin}/admin/pagos`), async (cx, actual, pago) => {
        const url = new URL(pago.url);
        const dominio = actual.proveedor === 'stripe' ? 'checkout.stripe.com' : 'www.sandbox.paypal.com';
        if (!pago.id || url.protocol !== 'https:' || url.hostname !== dominio || url.username || url.password || (url.port && url.port !== '443')) throw new ApiError(502, 'La pasarela devolvió una URL inválida.');
        await cx.execute('UPDATE pedidos SET pasarela_id=?,url_pago=? WHERE id=?', [pago.id, url.href, actual.id]);
      });
      if (p.estado !== 'pendiente') throw new ApiError(409, 'Esta orden ya fue procesada. Consulta su estado.');
      return { pedido: vista(p), url: p.url };
    },
    capturar: async id => vista(await ejecutar(id, 'capturar', p => {
      if (p.proveedor !== 'paypal' || !p.pasarelaId) throw new ApiError(409, 'La orden no admite captura.');
      return pasarelas.capturar(p);
    }, async (cx, p, orden) => {
      const unidades = orden.purchase_units;
      const captura = unidades?.[0]?.payments?.captures?.[0];
      if (orden.id !== p.pasarelaId || orden.status !== 'COMPLETED' || unidades.length !== 1 || captura?.status !== 'COMPLETED' || captura.amount?.currency_code !== p.moneda || captura.amount?.value !== (p.totales.total / 100).toFixed(2) || !captura.id) throw new ApiError(409, 'PayPal no confirmó el importe esperado.');
      await confirmar(cx, p, captura.id);
    })),
    cancelar: async id => vista(await ejecutar(id, 'cancelar', async p => {
      if (!p.pasarelaId) throw new ApiError(409, 'Reintenta primero la creación para resolver el estado de la pasarela.');
      await pasarelas.cancelar(p);
    }, async (cx, p) => {
      await cambiarStock(cx, p, 'cancelar');
      await cx.execute('UPDATE pedidos SET estado=? WHERE id=?', ['cancelado', p.id]);
    })),
    reembolsar: async id => vista(await ejecutar(id, 'reembolsar', p => pasarelas.reembolsar(p), async (cx, p, respuesta) => {
      if (respuesta.status !== (p.proveedor === 'stripe' ? 'succeeded' : 'COMPLETED')) throw new ApiError(409, 'El proveedor todavía no confirmó el reembolso.');
      await cambiarStock(cx, p, 'reembolsar');
      await cx.execute('UPDATE pedidos SET estado=? WHERE id=?', ['reembolsado', p.id]);
    })),
    async webhook(cuerpo, firma) {
      const evento = pasarelas.verificarEvento(cuerpo, firma);
      if (evento.livemode !== false || typeof evento.id !== 'string') throw new ApiError(400, 'Solo se permiten eventos sandbox identificados.');
      if (!['checkout.session.completed', 'checkout.session.async_payment_succeeded', 'checkout.session.async_payment_failed', 'checkout.session.expired'].includes(evento.type)) return;
      const sesion = evento.data?.object;
      await transaccion(pool, async cx => {
        const [[fila]] = await cx.execute('SELECT * FROM pedidos WHERE id=? FOR UPDATE', [sesion?.metadata?.pedido_id || '']);
        if (!fila) return; // Otras aplicaciones pueden compartir una cuenta sandbox.
        const p = representar(fila);
        const [[previo]] = await cx.execute('SELECT id FROM eventos_pago WHERE id=?', [evento.id]);
        if (previo) return;
        if (p.leaseHasta > Date.now()) throw new ApiError(409, 'Orden en proceso. El proveedor debe reintentar el evento.');
        if (p.proveedor !== 'stripe' || p.pasarelaId !== sesion.id) throw new ApiError(400, 'La sesión no corresponde a esta orden.');
        if (['checkout.session.expired', 'checkout.session.async_payment_failed'].includes(evento.type)) {
          if (p.estado === 'pendiente' && (!p.operacion || p.operacion === 'crear')) {
            await cambiarStock(cx, p, 'cancelar');
            await cx.execute('UPDATE pedidos SET estado=?,operacion=NULL,lease_token=NULL,lease_hasta=NULL WHERE id=?', ['cancelado', p.id]);
          }
        } else if (sesion.payment_status === 'paid') {
          if (sesion.amount_total !== p.totales.total || sesion.currency !== p.moneda.toLowerCase() || typeof sesion.payment_intent !== 'string') throw new ApiError(400, 'El importe o moneda del evento no coincide.');
          await confirmar(cx, p, sesion.payment_intent);
        }
        await cx.execute('INSERT INTO eventos_pago (id,pedido_id,tipo) VALUES (?,?,?)', [evento.id, p.id, evento.type]);
      });
    },
    async comprobante(id) {
      const p = await cargar(id);
      if (!['pagado', 'reembolsado'].includes(p.estado)) throw new ApiError(409, 'El comprobante requiere un pago confirmado.');
      return cripto.firmar({ ...vista(p), entorno: 'sandbox', aviso: 'Comprobante académico sin valor fiscal.' });
    },
    verificarComprobante: datos => cripto.verificar(datos),
  };
}
