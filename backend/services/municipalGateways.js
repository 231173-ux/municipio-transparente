import Stripe from 'stripe';
import { createHash } from 'node:crypto';
import { ApiError } from '../middleware/errors.js';

const PAYPAL_API = 'https://api-m.sandbox.paypal.com';
// Stripe admite hasta ocho dígitos en importes; el mismo límite se aplica a ambos.
const MAX_AMOUNT = 99_999_999;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const IDENTIFIER = /^[A-Za-z0-9_-]{1,127}$/;
const upstreamError = () => new ApiError(502, 'La pasarela no pudo confirmar la operación. Consulta su estado antes de reintentar.');
const invalid = () => new ApiError(400, 'Los datos del pago municipal no son válidos.');

function assertProviderId(provider, id) {
  if (typeof id !== 'string' || !IDENTIFIER.test(id)
    || (provider === 'STRIPE' && !/^cs_test_[A-Za-z0-9_]+$/.test(id))) throw invalid();
}

function validatePayment(payment, creating = false) {
  if (!payment || !['STRIPE', 'PAYPAL'].includes(payment.provider)
    || typeof payment.orderId !== 'string' || !IDENTIFIER.test(payment.orderId)
    || !Number.isSafeInteger(payment.amount) || payment.amount <= 0 || payment.amount > MAX_AMOUNT
    || payment.currency !== (payment.provider === 'STRIPE' ? 'PEN' : 'USD')) throw invalid();
  if (!creating) assertProviderId(payment.provider, payment.providerId);
}

function frontendOrigin(value) {
  try {
    const url = new URL(value);
    const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
    if ((url.protocol !== 'https:' && !(local && url.protocol === 'http:'))
      || url.username || url.password || url.pathname !== '/' || url.search || url.hash) throw invalid();
    return url.origin;
  } catch { throw new ApiError(503, 'FRONTEND_URL debe configurar un origen seguro.'); }
}

function returnDestination(value, origin, orderId) {
  try {
    if (typeof value !== 'string') throw invalid();
    const url = new URL(value);
    if (url.origin !== origin || url.username || url.password || url.hash
      || url.pathname !== `/mi-cuenta/pagos/${orderId}`) throw invalid();
    const entries = [...url.searchParams];
    const allowed = { source: /^[A-Za-z0-9_-]{1,64}$/, resultado: /^(exito|cancelado)$/, proveedor: /^(STRIPE|PAYPAL)$/ };
    if (entries.length > 2 || new Set(entries.map(([key]) => key)).size !== entries.length || entries.some(([key, val]) => !allowed[key]?.test(val))) throw invalid();
    return url.href;
  } catch { throw invalid(); }
}

function checkoutDestination(value, provider, providerId) {
  try {
    if (typeof value !== 'string') throw upstreamError();
    const url = new URL(value);
    const hosts = provider === 'STRIPE' ? ['checkout.stripe.com'] : ['www.sandbox.paypal.com', 'sandbox.paypal.com'];
    if (url.protocol !== 'https:' || !hosts.includes(url.hostname) || url.port
      || url.username || url.password) throw upstreamError();
    // Stripe incluye un fragmento #fid... en sus enlaces oficiales de Checkout.
    if (provider === 'PAYPAL' && (url.hash || url.pathname !== '/checkoutnow'
      || [...url.searchParams].length !== 1 || url.searchParams.get('token') !== providerId)) throw upstreamError();
    return url.href;
  } catch { throw upstreamError(); }
}

// Formato decimal exacto: nunca convertir dinero del proveedor a float.
function decimalAmount(amount) {
  const cents = BigInt(amount);
  return `${cents / 100n}.${String(cents % 100n).padStart(2, '0')}`;
}

function result(payment, status, transactionId) {
  return { status, providerId: payment.providerId, amount: payment.amount, currency: payment.currency,
    ...(transactionId ? { transactionId } : {}) };
}

function stripeResult(session, payment) {
  if (!session || session.id !== payment.providerId || session.mode !== 'payment'
    || session.livemode !== false || session.client_reference_id !== payment.orderId
    || session.metadata?.municipal_order_id !== payment.orderId || session.amount_total !== payment.amount
    || session.currency !== payment.currency.toLowerCase()) throw upstreamError();
  // Un pago confirmado prevalece incluso si el estado de expiración es contradictorio.
  if (session.payment_status === 'paid') {
    const intent = typeof session.payment_intent === 'string' ? session.payment_intent : session.payment_intent?.id;
    if (typeof intent !== 'string' || !intent.trim() || session.payment_intent?.livemode === true) throw upstreamError();
    return result(payment, 'PAID', intent);
  }
  return result(payment, session.status === 'expired' ? 'EXPIRED' : 'PENDING');
}

function paypalResult(order, payment) {
  if (!order || order.id !== payment.providerId || order.intent !== 'CAPTURE'
    || !Array.isArray(order.purchase_units) || order.purchase_units.length !== 1) throw upstreamError();
  const unit = order.purchase_units[0];
  const moneyMatches = money => money?.currency_code === payment.currency && money?.value === decimalAmount(payment.amount);
  if (!unit || unit.reference_id !== payment.orderId || unit.custom_id !== payment.orderId
    || !moneyMatches(unit.amount)) throw upstreamError();
  const captures = unit.payments?.captures;
  if (captures !== undefined && (!Array.isArray(captures) || captures.length > 1)) throw upstreamError();
  if (captures?.length === 1) {
    const capture = captures[0];
    if (!capture || !moneyMatches(capture.amount) || typeof capture.id !== 'string' || !capture.id.trim()) throw upstreamError();
    if (capture.status === 'COMPLETED') {
      if (capture.final_capture !== true) throw upstreamError();
      return result(payment, 'PAID', capture.id);
    }
    if (['REFUNDED','PARTIALLY_REFUNDED'].includes(capture.status)) throw new ApiError(409,'Reversión pendiente de revisión por Tesorería.');
    if (['DECLINED', 'FAILED'].includes(capture.status)) return result(payment, 'FAILED');
  }
  return result(payment, order.status === 'VOIDED' ? 'FAILED' : 'PENDING');
}

/** Solo HTTP de pruebas: amount ya está fijado por el core, sin conversión PEN/USD. */
export function crearAdaptadoresMunicipales(env = process.env, { stripeClient, fetchImpl = globalThis.fetch } = {}) {
  if (env.STRIPE_SECRET_KEY && (typeof env.STRIPE_SECRET_KEY !== 'string' || !/^sk_test_[A-Za-z0-9_]+$/.test(env.STRIPE_SECRET_KEY))) {
    throw new ApiError(503, 'Stripe solo admite claves de prueba sk_test_.');
  }
  if (env.PAYPAL_BASE_URL && env.PAYPAL_BASE_URL !== PAYPAL_API) throw new ApiError(503, 'PayPal solo admite la API sandbox.');
  const origin = env.FRONTEND_URL ? frontendOrigin(env.FRONTEND_URL) : null;
  let stripe;
  try {
    stripe = env.STRIPE_SECRET_KEY ? (stripeClient ?? new Stripe(env.STRIPE_SECRET_KEY, { timeout: 15000, maxNetworkRetries: 1 })) : null;
  } catch { throw new ApiError(503, 'No se pudo configurar Stripe de pruebas.'); }
  const hasPaypal = Boolean(env.PAYPAL_CLIENT_ID && env.PAYPAL_CLIENT_SECRET && typeof fetchImpl === 'function');
  const configuration = Object.freeze({ stripe: Object.freeze({ available: Boolean(stripe), webhook: Boolean(stripe && env.STRIPE_WEBHOOK_SECRET) }),
    paypal: Object.freeze({ available: hasPaypal }), environment: 'sandbox' });
  let token;
  let pendingToken;
  const pendingCaptures = new Map();

  function requireProvider(provider) {
    if (!(provider === 'STRIPE' ? configuration.stripe.available : configuration.paypal.available)) {
      throw new ApiError(503, 'La pasarela de pruebas no está configurada.');
    }
  }

  async function guarded(operation) {
    try { return await operation(); }
    catch (error) { if (error instanceof ApiError) throw error; throw upstreamError(); }
  }

  async function request(path, options) {
    // No seguir redirecciones: tampoco enviar credenciales a otro host.
    const response = await fetchImpl(`${PAYPAL_API}${path}`, { ...options, redirect: 'error', signal: AbortSignal.timeout(15000) });
    let data;
    try { data = await response.json(); } catch { throw upstreamError(); }
    return { response, data };
  }

  async function accessToken() {
    if (token && token.expiresAt > Date.now()) return token.value;
    if (!pendingToken) pendingToken = (async () => {
      const { response, data } = await request('/v1/oauth2/token', { method: 'POST',
        headers: { Authorization: `Basic ${Buffer.from(`${env.PAYPAL_CLIENT_ID}:${env.PAYPAL_CLIENT_SECRET}`).toString('base64')}`,
          'Content-Type': 'application/x-www-form-urlencoded' }, body: 'grant_type=client_credentials' });
      if (!response.ok || typeof data?.access_token !== 'string' || !data.access_token.trim()
        || !Number.isFinite(data.expires_in) || data.expires_in <= 0) throw upstreamError();
      token = { value: data.access_token, expiresAt: Date.now() + Math.max(0, Math.min(data.expires_in, 86400) - 60) * 1000 };
      return token.value;
    })().finally(() => { pendingToken = null; });
    return pendingToken;
  }

  async function paypalRequest(path, method = 'GET', body, requestId, retry = true, recoverCaptured = false) {
    const { response, data } = await request(path, { method,
      headers: { Authorization: `Bearer ${await accessToken()}`, 'Content-Type': 'application/json',
        ...(requestId ? { 'PayPal-Request-Id': requestId, Prefer: 'return=representation' } : {}) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    if (response.status === 401 && retry) {
      token = null;
      return paypalRequest(path, method, body, requestId, false, recoverCaptured);
    }
    if (!response.ok) {
      if (recoverCaptured && response.status === 422
        && data?.details?.some(detail => detail.issue === 'ORDER_ALREADY_CAPTURED')) return null;
      throw upstreamError();
    }
    return data;
  }

  async function retrievePaypal(payment) {
    const order = await paypalRequest(`/v2/checkout/orders/${encodeURIComponent(payment.providerId)}`);
    return { order, verified: paypalResult(order, payment) };
  }

  async function verify(payment) {
    validatePayment(payment);
    requireProvider(payment.provider);
    return guarded(async () => payment.provider === 'STRIPE'
      ? stripeResult(await stripe.checkout.sessions.retrieve(payment.providerId), payment)
      : (await retrievePaypal(payment)).verified);
  }

  return {
    configuration,
    async create(payment) {
      validatePayment(payment, true);
      requireProvider(payment.provider);
      if (!origin) throw new ApiError(503, 'Configura FRONTEND_URL antes de crear pagos.');
      if (typeof payment.idempotencyKey !== 'string' || !UUID.test(payment.idempotencyKey)) throw invalid();
      const returnUrl = returnDestination(payment.returnUrl, origin, payment.orderId);
      const cancelUrl = returnDestination(payment.cancelUrl, origin, payment.orderId);
      if (!Number.isSafeInteger(payment.expiresAt) || payment.expiresAt <= Date.now()) throw invalid();
      return guarded(async () => {
        if (payment.provider === 'STRIPE') {
          const expiresAt = Math.floor(payment.expiresAt / 1000);
          const now = Math.floor(Date.now() / 1000);
          if (expiresAt < now + 1800 || expiresAt > now + 86400) throw invalid();
          const session = await stripe.checkout.sessions.create({ mode: 'payment', adaptive_pricing: { enabled: false },
            client_reference_id: payment.orderId, metadata: { municipal_order_id: payment.orderId },
            line_items: [{ quantity: 1, price_data: { currency: 'pen', unit_amount: payment.amount,
              product_data: { name: 'Obligaciones municipales', description: `Pago municipal · ${payment.orderId}` } } }],
            success_url: returnUrl, cancel_url: cancelUrl, expires_at: expiresAt,
          }, { idempotencyKey: payment.idempotencyKey });
          if (typeof session?.id !== 'string' || !IDENTIFIER.test(session.id) || !/^cs_test_[A-Za-z0-9_]+$/.test(session.id)) throw upstreamError();
          stripeResult(session, { ...payment, providerId: session.id });
          if (session.expires_at !== expiresAt) throw upstreamError();
          return { providerId: session.id, url: checkoutDestination(session.url, 'STRIPE', session.id), expiresAt: session.expires_at * 1000 };
        }
        const order = await paypalRequest('/v2/checkout/orders', 'POST', { intent: 'CAPTURE',
          purchase_units: [{ reference_id: payment.orderId, custom_id: payment.orderId,
            description: 'Obligaciones municipales', amount: { currency_code: 'USD', value: decimalAmount(payment.amount) } }],
          payment_source: { paypal: { experience_context: { user_action: 'PAY_NOW', return_url: returnUrl, cancel_url: cancelUrl } } },
        }, payment.idempotencyKey);
        if (typeof order?.id !== 'string' || !IDENTIFIER.test(order.id)) throw upstreamError();
        paypalResult(order, { ...payment, providerId: order.id });
        const link = order.links?.find(link => ['approve', 'payer-action'].includes(link.rel));
        // Orders v2 no garantiza el TTL local del core; no inventar expiresAt.
        return { providerId: order.id, url: checkoutDestination(link?.href, 'PAYPAL', order.id) };
      });
    },
    verify,
    async capture(payment) {
      validatePayment(payment);
      requireProvider(payment.provider);
      if (payment.provider === 'STRIPE') return verify(payment);
      const key = JSON.stringify([payment.orderId, payment.providerId, payment.amount, payment.currency]);
      if (!pendingCaptures.has(key)) {
        const pending = guarded(async () => {
          const { order, verified } = await retrievePaypal(payment);
          if (verified.status !== 'PENDING' || order.status !== 'APPROVED'
            || order.purchase_units[0].payments?.captures?.length) {
            // No hubo POST /capture: el vecino todavía puede volver a aprobar.
            const awaitingApproval=verified.status==='PENDING'&&['CREATED','SAVED','PAYER_ACTION_REQUIRED'].includes(order.status)&&!order.purchase_units[0].payments?.captures?.length;
            return awaitingApproval?{...verified,awaitingApproval:true}:verified;
          }
          // 36 caracteres, estable entre procesos y distinto del UUID usado al crear.
          const requestId = `cap-${createHash('sha256').update(key).digest('hex').slice(0, 32)}`;
          const captured = await paypalRequest(`/v2/checkout/orders/${encodeURIComponent(payment.providerId)}/capture`, 'POST', {}, requestId, true, true);
          return captured ? paypalResult(captured, payment) : (await retrievePaypal(payment)).verified;
        }).finally(() => { pendingCaptures.delete(key); });
        pendingCaptures.set(key, pending);
      }
      return pendingCaptures.get(key);
    },
    async cancel(payment) {
      validatePayment(payment);
      requireProvider(payment.provider);
      if (payment.provider === 'PAYPAL') return result(payment, 'PENDING');
      return guarded(async () => {
        const session = await stripe.checkout.sessions.retrieve(payment.providerId);
        const current = stripeResult(session, payment);
        if (current.status !== 'PENDING' || session.status !== 'open') return current;
        try { await stripe.checkout.sessions.expire(payment.providerId); }
        catch { /* Una carrera con el pago se resuelve recuperando el estado real. */ }
        return verify(payment);
      });
    },
    // Consulta de solo lectura. No crea devoluciones ni solicita movimientos de dinero.
    async fullRefund(payment) {
      validatePayment(payment);
      requireProvider(payment.provider);
      if (typeof payment.transactionId !== 'string' || !IDENTIFIER.test(payment.transactionId)) throw invalid();
      const id = payment.transactionId;
      const unavailable = () => new ApiError(409,'La pasarela aún no confirma la devolución total de este pago.');
      if (payment.provider === 'PAYPAL') {
        const capture = await paypalRequest('/v2/payments/captures/'+encodeURIComponent(id));
        if (capture?.id !== id || capture.status !== 'REFUNDED' ||
            capture.supplementary_data?.related_ids?.order_id !== payment.providerId ||
            capture.amount?.currency_code !== payment.currency || capture.amount?.value !== decimalAmount(payment.amount))
          throw unavailable();
        return true;
      }
      const refunds = await stripe.refunds.list({payment_intent:id,limit:100}).catch(()=>{throw upstreamError();});
      if (refunds.has_more || !Array.isArray(refunds.data)) throw unavailable();
      const confirmed = refunds.data.filter(r=>r.status==='succeeded');
      if (new Set(confirmed.map(r=>r.id)).size!==confirmed.length ||
          confirmed.some(r=>!r.id || r.livemode!==false || r.payment_intent!==id ||
            r.currency!=='pen' || !Number.isSafeInteger(r.amount) || r.amount<=0) ||
          confirmed.reduce((sum,r)=>sum+r.amount,0)!==payment.amount) throw unavailable();
      return true;
    },
    async checkPaypalWebhook() {
      if (!hasPaypal) throw new ApiError(503,'Faltan credenciales del comercio.');
      const response = await paypalRequest('/v1/notifications/webhooks');
      if (!Array.isArray(response?.webhooks)) throw upstreamError();
      const required = ['CHECKOUT.ORDER.APPROVED','PAYMENT.CAPTURE.COMPLETED','PAYMENT.CAPTURE.DECLINED','PAYMENT.CAPTURE.PENDING'];
      const hook = response.webhooks.find(item => item.id && item.id === env.PAYPAL_WEBHOOK_ID);
      const events = new Set(hook?.event_types?.map(item => item.name));
      const expected = env.PAYPAL_WEBHOOK_ORIGIN || origin;
      return {
        registered: response.webhooks.length,
        identified: Boolean(hook),
        endpoint: Boolean(hook && expected?.startsWith('https://') &&
          hook.url === expected.replace(/\/$/,'') + '/api/v1/integrations/payments/paypal/webhook'),
        missing: events.has('*') ? [] : required.filter(name => !events.has(name)),
      };
    },
    async verifyPaypalEvent(headers, event) {
      if (!env.PAYPAL_WEBHOOK_ID || !hasPaypal) throw new ApiError(503, 'Avisos de PayPal no configurados.');
      const check = { webhook_id: env.PAYPAL_WEBHOOK_ID, webhook_event: event };
      for (const field of ['auth_algo','cert_url','transmission_id','transmission_sig','transmission_time']) {
        const value = headers['paypal-' + field.replaceAll('_','-')];
        if (!value || typeof value !== 'string') throw invalid();
        check[field] = value;
      }
      const verdict = await paypalRequest('/v1/notifications/verify-webhook-signature','POST',check);
      if (verdict?.verification_status !== 'SUCCESS') throw new ApiError(400,'Aviso de PayPal inválido.');
    },
    verifyStripeEvent(rawBuffer, signature) {
      if (!configuration.stripe.webhook) throw new ApiError(503, 'El webhook de Stripe no está configurado.');
      if (!Buffer.isBuffer(rawBuffer) || typeof signature !== 'string' || !signature.trim()) throw new ApiError(400, 'Webhook de Stripe inválido.');
      try {
        const event = stripe.webhooks.constructEvent(rawBuffer, signature, env.STRIPE_WEBHOOK_SECRET);
        if (event.livemode !== false || event.data?.object?.livemode === true) throw invalid();
        return event;
      } catch { throw new ApiError(400, 'Webhook de Stripe inválido.'); }
    },
  };
}
