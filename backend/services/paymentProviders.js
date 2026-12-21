import Stripe from 'stripe';
import { ApiError } from '../middleware/errors.js';

// No se admiten claves Stripe live ni una URL PayPal controlada por el cliente.
export function crearPasarelas(env = process.env) {
  if (env.STRIPE_SECRET_KEY && !env.STRIPE_SECRET_KEY.startsWith('sk_test_')) throw new Error('Stripe solo admite claves sk_test_ en este proyecto.');
  if (env.PAYPAL_BASE_URL && env.PAYPAL_BASE_URL !== 'https://api-m.sandbox.paypal.com') throw new Error('PayPal solo admite la API sandbox.');
  const stripe = env.STRIPE_SECRET_KEY ? new Stripe(env.STRIPE_SECRET_KEY, { timeout: 15000, maxNetworkRetries: 1 }) : null;
  const paypalDisponible = Boolean(env.PAYPAL_CLIENT_ID && env.PAYPAL_CLIENT_SECRET);
  let token;
  let tokenPendiente;
  async function leerRespuesta(respuesta) {
    const datos = await respuesta.json().catch(() => ({}));
    if (!respuesta.ok) throw new ApiError(502, 'La pasarela no pudo completar la operación. Revisa el estado y vuelve a intentarlo.');
    return datos;
  }
  async function obtenerToken() {
    if (token && token.expira > Date.now()) return token.valor;
    if (!tokenPendiente) tokenPendiente = (async () => {
      const respuesta = await fetch('https://api-m.sandbox.paypal.com/v1/oauth2/token', {
        method: 'POST', signal: AbortSignal.timeout(15000),
        headers: { Authorization: `Basic ${Buffer.from(`${env.PAYPAL_CLIENT_ID}:${env.PAYPAL_CLIENT_SECRET}`).toString('base64')}`, 'Content-Type': 'application/x-www-form-urlencoded' },
        body: 'grant_type=client_credentials',
      });
      const data = await leerRespuesta(respuesta);
      if (!data.access_token || !Number.isFinite(data.expires_in)) throw new ApiError(502, 'PayPal no devolvió una sesión válida.');
      token = { valor: data.access_token, expira: Date.now() + Math.max(0, data.expires_in - 60) * 1000 };
      return token.valor;
    })().finally(() => { tokenPendiente = null; });
    return tokenPendiente;
  }
  async function paypal(ruta, body, id, reintento = true) {
    const respuesta = await fetch(`https://api-m.sandbox.paypal.com${ruta}`, { method: 'POST', signal: AbortSignal.timeout(20000), headers: {
      Authorization: `Bearer ${await obtenerToken()}`, 'Content-Type': 'application/json', 'PayPal-Request-Id': id, Prefer: 'return=representation',
    }, body: JSON.stringify(body) });
    if (respuesta.status === 401 && reintento) { token = null; return paypal(ruta, body, id, false); }
    return leerRespuesta(respuesta);
  }
  const configuracion = { stripe: { disponible: Boolean(stripe), webhook: Boolean(env.STRIPE_WEBHOOK_SECRET) }, paypal: { disponible: paypalDisponible }, entorno: 'sandbox' };
  return {
    configuracion,
    verificarEvento(cuerpo, firma) {
      if (!stripe || !env.STRIPE_WEBHOOK_SECRET) throw new ApiError(503, 'El webhook de Stripe no está configurado.');
      try { return stripe.webhooks.constructEvent(cuerpo, firma, env.STRIPE_WEBHOOK_SECRET); }
      catch { throw new ApiError(400, 'Firma del webhook inválida.'); }
    },
    async crear(pedido, retorno) {
      if (pedido.proveedor === 'stripe') {
        if (!stripe || !configuracion.stripe.webhook) throw new ApiError(503, 'Configura Stripe y su webhook antes de iniciar el pago.');
        const sesion = await stripe.checkout.sessions.create({ mode: 'payment',
          line_items: [{ quantity: 1, price_data: { currency: pedido.moneda.toLowerCase(), unit_amount: pedido.totales.total, product_data: { name: 'Material académico · orden de práctica', description: `${pedido.items.length} referencias; descuentos, envío e IGV incluidos` } } }],
          metadata: { pedido_id: pedido.id }, client_reference_id: pedido.id,
          success_url: `${retorno}?pedido=${pedido.id}&resultado=exito`, cancel_url: `${retorno}?pedido=${pedido.id}&resultado=cancelado`,
          expires_at: Math.floor(Date.now() / 1000) + 1800,
        }, { idempotencyKey: pedido.id });
        return { id: sesion.id, url: sesion.url };
      }
      if (!paypalDisponible || pedido.moneda !== 'USD') throw new ApiError(503, 'PayPal sandbox requiere credenciales y moneda USD.');
      const orden = await paypal('/v2/checkout/orders', { intent: 'CAPTURE', purchase_units: [{ reference_id: pedido.id, custom_id: pedido.id, amount: { currency_code: pedido.moneda, value: (pedido.totales.total / 100).toFixed(2) } }],
        payment_source: { paypal: { experience_context: { user_action: 'PAY_NOW', return_url: `${retorno}?pedido=${pedido.id}&resultado=exito`, cancel_url: `${retorno}?pedido=${pedido.id}&resultado=cancelado` } } },
      }, pedido.id);
      const url = orden.links?.find(link => ['payer-action', 'approve'].includes(link.rel))?.href;
      return { id: orden.id, url };
    },
    async capturar(pedido) {
      return paypal(`/v2/checkout/orders/${encodeURIComponent(pedido.pasarelaId)}/capture`, {}, `cap-${pedido.id.slice(0, 32)}`);
    },
    async cancelar(pedido) {
      if (pedido.proveedor === 'stripe' && pedido.pasarelaId) {
        const actual = await stripe.checkout.sessions.retrieve(pedido.pasarelaId);
        if (actual.status === 'complete') throw new ApiError(409, 'El pago ya se procesó. Espera su confirmación.');
        if (actual.status !== 'expired') await stripe.checkout.sessions.expire(pedido.pasarelaId);
      }
    },
    async reembolsar(pedido) {
      if (pedido.proveedor === 'stripe') return stripe.refunds.create({ payment_intent: pedido.capturaId }, { idempotencyKey: `refund-${pedido.id}` });
      return paypal(`/v2/payments/captures/${encodeURIComponent(pedido.capturaId)}/refund`, {}, `ref-${pedido.id.slice(0, 32)}`);
    },
  };
}
