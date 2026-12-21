import test from 'node:test';
import assert from 'node:assert/strict';
import Stripe from 'stripe';
import { crearAdaptadoresMunicipales } from '../services/municipalGateways.js';
import { ApiError } from '../middleware/errors.js';

const env = { FRONTEND_URL: 'https://municipio.example', STRIPE_SECRET_KEY: 'sk_test_unit',
  PAYPAL_CLIENT_ID: 'sandbox-client', PAYPAL_CLIENT_SECRET: 'sandbox-secret' };
const orderId = 'municipal-order-123';
const uuid = '8c05f683-9467-4ed8-82b7-781c79bc8b0f';
const payment = (provider = 'STRIPE') => ({ orderId, provider, providerId: provider === 'STRIPE' ? 'cs_test_123' : 'PAYPAL123',
  amount: 12345, currency: provider === 'STRIPE' ? 'PEN' : 'USD' });
const creation = (provider = 'STRIPE') => ({ ...payment(provider), idempotencyKey: uuid,
  returnUrl: `${env.FRONTEND_URL}/mi-cuenta/pagos/${orderId}?source=return`,
  cancelUrl: `${env.FRONTEND_URL}/mi-cuenta/pagos/${orderId}?source=cancel`, expiresAt: Date.now() + 35 * 60_000 });
const stripeSession = () => ({ id: 'cs_test_123', mode: 'payment', livemode: false,
  client_reference_id: orderId, metadata: { municipal_order_id: orderId }, amount_total: 12345, currency: 'pen',
  status: 'open', payment_status: 'unpaid', payment_intent: null,
  url: 'https://checkout.stripe.com/c/pay/cs_test_123' });
const paypalOrder = () => ({ id: 'PAYPAL123', intent: 'CAPTURE', status: 'APPROVED', purchase_units: [{
  reference_id: orderId, custom_id: orderId, amount: { currency_code: 'USD', value: '123.45' },
}], links: [{ rel: 'payer-action', href: 'https://www.sandbox.paypal.com/checkoutnow?token=PAYPAL123' }] });
const paypalPaid = () => {
  const order = paypalOrder();
  order.status = 'COMPLETED';
  order.purchase_units[0].payments = { captures: [{ id: 'CAPTURE123', status: 'COMPLETED', final_capture: true,
    amount: { currency_code: 'USD', value: '123.45' } }] };
  return order;
};
const apiError = status => error => error instanceof ApiError && error.status === status;

function stripeHarness(session = stripeSession(), overrides = {}) {
  const calls = [];
  const client = { checkout: { sessions: {
    async create(body, options) { calls.push({ operation: 'create', body, options }); return { ...session, expires_at: body.expires_at }; },
    async retrieve(id) { calls.push({ operation: 'retrieve', id }); return session; },
    async expire(id) { calls.push({ operation: 'expire', id }); session.status = 'expired'; return session; },
    ...overrides,
  } } };
  return { adapter: crearAdaptadoresMunicipales(env, { stripeClient: client }), calls, session, client };
}

function paypalHarness({ order = paypalOrder(), handle, environment = env } = {}) {
  const calls = [];
  let current = order;
  const fetchImpl = async (url, options) => {
    assert.equal(new URL(url).origin, 'https://api-m.sandbox.paypal.com');
    assert.equal(options.redirect, 'error');
    assert.ok(options.signal instanceof AbortSignal);
    const call = { path: new URL(url).pathname, ...options };
    calls.push(call);
    if (handle) {
      const response = await handle(call, calls);
      if (response) return response;
    }
    if (call.path === '/v1/oauth2/token') return Response.json({ access_token: 'sandbox-token', expires_in: 3600 });
    if (call.path.endsWith('/capture')) { current = paypalPaid(); return Response.json(current); }
    return Response.json(current);
  };
  return { adapter: crearAdaptadoresMunicipales(environment, { fetchImpl }), calls, fetchImpl };
}

test('configuración aislada, claves test, origen seguro y API sandbox fija', () => {
  assert.deepEqual(crearAdaptadoresMunicipales({}).configuration, {
    stripe: { available: false, webhook: false }, paypal: { available: false }, environment: 'sandbox',
  });
  assert.equal(stripeHarness().adapter.configuration.stripe.available, true);
  for (const key of ['sk_live_FORBIDDEN', 'rk_test_restricted', 123]) {
    assert.throws(() => crearAdaptadoresMunicipales({ ...env, STRIPE_SECRET_KEY: key }), apiError(503));
  }
  for (const base of ['https://api-m.paypal.com', 'https://evil.example', 'https://api-m.sandbox.paypal.com/']) {
    assert.throws(() => crearAdaptadoresMunicipales({ ...env, PAYPAL_BASE_URL: base }), apiError(503));
  }
  for (const origin of ['http://municipio.example', 'https://municipio.example/path', 'https://user@municipio.example',
    'https://municipio.example/?x=1', 'https://municipio.example/#fragment', 'garbage']) {
    assert.throws(() => crearAdaptadoresMunicipales({ FRONTEND_URL: origin }), apiError(503));
  }
  for (const origin of ['http://localhost:5173', 'http://127.0.0.1:5173', 'http://[::1]:5173']) {
    assert.doesNotThrow(() => crearAdaptadoresMunicipales({ FRONTEND_URL: origin }));
  }
});

test('Stripe crea descripción municipal y total PEN fijo sin requerir webhook', async () => {
  const { adapter, calls } = stripeHarness();
  const input = creation();
  const created = await adapter.create(input);
  assert.deepEqual(created, { providerId: 'cs_test_123', url: 'https://checkout.stripe.com/c/pay/cs_test_123',
    expiresAt: Math.floor(input.expiresAt / 1000) * 1000 });
  const { body, options } = calls[0];
  assert.equal(options.idempotencyKey, uuid);
  assert.equal(body.mode, 'payment');
  assert.deepEqual(body.adaptive_pricing, { enabled: false });
  assert.equal(body.client_reference_id, orderId);
  assert.deepEqual(body.metadata, { municipal_order_id: orderId });
  assert.equal(body.line_items[0].price_data.product_data.name, 'Obligaciones municipales');
  assert.equal(body.line_items[0].price_data.unit_amount, 12345);
  assert.equal(body.line_items[0].price_data.currency, 'pen');
  assert.equal(body.success_url, input.returnUrl);
  assert.equal(body.cancel_url, input.cancelUrl);
  for (const minutes of [29, 1441]) {
    await assert.rejects(adapter.create({ ...input, expiresAt: Date.now() + minutes * 60_000 }), apiError(400));
  }
});

test('entrada estricta: proveedores, moneda, enteros, límite, referencias e idempotencia', async () => {
  const { adapter, calls } = stripeHarness();
  for (const patch of [{ amount: 0 }, { amount: -1 }, { amount: 1.5 }, { amount: '12345' }, { amount: NaN },
    { amount: Infinity }, { amount: Number.MAX_SAFE_INTEGER }, { amount: 100_000_000 }, { currency: 'pen' },
    { currency: 'USD' }, { provider: 'stripe' }, { provider: 'OTHER' }, { orderId: '../x' }, { orderId: '' },
    { idempotencyKey: 'arbitrary' }, { expiresAt: '123' }]) {
    await assert.rejects(adapter.create({ ...creation(), ...patch }), apiError(400));
  }
  await assert.rejects(adapter.verify({ ...payment(), providerId: 'cs_live_123' }), apiError(400));
  await assert.rejects(adapter.verify({ ...payment('PAYPAL'), currency: 'PEN' }), apiError(400));
  assert.equal(calls.length, 0);
  await assert.rejects(crearAdaptadoresMunicipales({}).verify(payment()), apiError(503));
  await assert.rejects(crearAdaptadoresMunicipales({ STRIPE_SECRET_KEY: env.STRIPE_SECRET_KEY },
    { stripeClient: stripeHarness().client }).create(creation()), apiError(503));
});

test('destinos de retorno falsos se rechazan antes de HTTP para ambos proveedores', async () => {
  for (const provider of ['STRIPE', 'PAYPAL']) {
    const { adapter, calls } = provider === 'STRIPE' ? stripeHarness() : paypalHarness();
    for (const url of ['https://evil.example', `http://municipio.example/mi-cuenta/pagos/${orderId}`,
      `https://municipio.example.evil.test/mi-cuenta/pagos/${orderId}`, `https://municipio.example/mi-cuenta/pagos/other`,
      `https://user@municipio.example/mi-cuenta/pagos/${orderId}`, `${env.FRONTEND_URL}/mi-cuenta/pagos/${orderId}#x`,
      `${env.FRONTEND_URL}/mi-cuenta/pagos/${orderId}?redirect=https://evil.example`,
      `${env.FRONTEND_URL}/mi-cuenta/pagos/${orderId}?source=a&source=b`, '/relative']) {
      for (const field of ['returnUrl', 'cancelUrl']) await assert.rejects(adapter.create({ ...creation(provider), [field]: url }), apiError(400));
    }
    assert.equal(calls.length, 0);
  }
});

test('Stripe verifica servidor a servidor: pendiente, pagado y expirado', async () => {
  const { adapter, session, calls } = stripeHarness();
  assert.deepEqual(await adapter.verify({ ...payment(), status: 'PAID', payment_status: 'paid' }), {
    status: 'PENDING', providerId: 'cs_test_123', amount: 12345, currency: 'PEN',
  });
  session.status = 'complete';
  assert.equal((await adapter.verify(payment())).status, 'PENDING');
  session.status = 'expired';
  assert.equal((await adapter.verify(payment())).status, 'EXPIRED');
  session.payment_status = 'paid';
  session.payment_intent = 'pi_confirmed';
  assert.equal((await adapter.verify(payment())).status, 'PAID');
  assert.equal((await adapter.capture(payment())).transactionId, 'pi_confirmed');
  assert.ok(calls.every(call => call.operation === 'retrieve' && call.id === 'cs_test_123'));
});

test('Stripe rechaza referencias, importe, moneda, livemode e intent manipulados', async () => {
  const changes = [s => { s.id = 'cs_test_other'; }, s => { s.mode = 'subscription'; },
    s => { s.client_reference_id = 'other'; }, s => { s.metadata.municipal_order_id = 'other'; },
    s => { delete s.metadata; }, s => { s.amount_total = 12346; }, s => { s.amount_total = '12345'; },
    s => { s.currency = 'usd'; }, s => { s.currency = 'PEN'; }, s => { s.livemode = true; },
    s => { delete s.livemode; }, s => { s.payment_intent = ''; }, s => { s.payment_intent = null; },
    s => { s.payment_intent = { id: 'pi_live', livemode: true }; }];
  for (const change of changes) {
    const session = { ...stripeSession(), payment_status: 'paid', payment_intent: 'pi_confirmed' };
    change(session);
    await assert.rejects(stripeHarness(session).adapter.verify(payment()), apiError(502));
  }
});

test('Stripe cancel expira y verifica; una carrera pagada conserva PAID', async () => {
  const { adapter, calls } = stripeHarness();
  assert.equal((await adapter.cancel(payment())).status, 'EXPIRED');
  assert.deepEqual(calls.map(call => call.operation), ['retrieve', 'expire', 'retrieve']);
  const session = stripeSession();
  const race = stripeHarness(session, { async expire() {
    session.payment_status = 'paid'; session.payment_intent = 'pi_race'; session.status = 'complete';
    throw new Error('raw upstream error');
  } });
  assert.equal((await race.adapter.cancel(payment())).status, 'PAID');
  const paid = stripeHarness({ ...stripeSession(), payment_status: 'paid', payment_intent: 'pi_done' });
  assert.equal((await paid.adapter.cancel(payment())).status, 'PAID');
  assert.equal(paid.calls.length, 1);
});

test('URL Stripe de respuesta requiere HTTPS y host exacto', async () => {
  const officialUrl = 'https://checkout.stripe.com/c/pay/cs_test_123#fidkdWxOYH';
  assert.equal((await stripeHarness({ ...stripeSession(), url: officialUrl }).adapter.create(creation())).url, officialUrl);
  for (const url of ['https://checkout.stripe.com.evil.test/pay', 'http://checkout.stripe.com/pay',
    'https://evil.test@checkout.stripe.com/pay', 'https://checkout.stripe.com:444/pay', 'https://evil.test/pay']) {
    await assert.rejects(stripeHarness({ ...stripeSession(), url }).adapter.create(creation()), apiError(502));
  }
});

test('PayPal crea Orders v2 con USD decimal exacto, refs, descripción y OAuth cacheado', async () => {
  const { adapter, calls } = paypalHarness();
  const created = await adapter.create(creation('PAYPAL'));
  assert.deepEqual(created, { providerId: 'PAYPAL123', url: 'https://www.sandbox.paypal.com/checkoutnow?token=PAYPAL123' });
  const create = calls.find(call => call.path === '/v2/checkout/orders');
  const body = JSON.parse(create.body);
  assert.equal(create.method, 'POST');
  assert.equal(create.headers['PayPal-Request-Id'], uuid);
  assert.equal(body.intent, 'CAPTURE');
  assert.deepEqual(body.purchase_units, [{ reference_id: orderId, custom_id: orderId, description: 'Obligaciones municipales',
    amount: { currency_code: 'USD', value: '123.45' } }]);
  assert.equal(body.payment_source.paypal.experience_context.return_url, creation('PAYPAL').returnUrl);
  await Promise.all([adapter.verify(payment('PAYPAL')), adapter.verify(payment('PAYPAL'))]);
  assert.equal(calls.filter(call => call.path === '/v1/oauth2/token').length, 1);
  assert.ok(calls.filter(call => call.method === 'GET').every(call => call.path === '/v2/checkout/orders/PAYPAL123'));
});

test('PayPal decimal de centavos se construye sin redondeo ni cambio de moneda', async () => {
  for (const [amount, value] of [[1, '0.01'], [100, '1.00'], [101, '1.01'], [99_999_999, '999999.99']]) {
    const order = paypalOrder(); order.purchase_units[0].amount.value = value;
    const { adapter, calls } = paypalHarness({ order });
    await adapter.create({ ...creation('PAYPAL'), amount });
    assert.equal(JSON.parse(calls.at(-1).body).purchase_units[0].amount.value, value);
  }
});

test('PayPal CREATED, APPROVED y COMPLETED sin captura nunca son PAID', async () => {
  for (const status of ['CREATED', 'APPROVED', 'COMPLETED']) {
    const order = { ...paypalOrder(), status };
    const { adapter } = paypalHarness({ order });
    assert.equal((await adapter.verify({ ...payment('PAYPAL'), status: 'PAID', token: 'redirect' })).status, 'PENDING');
  }
  const pending = paypalPaid(); pending.purchase_units[0].payments.captures[0].status = 'PENDING';
  assert.equal((await paypalHarness({ order: pending }).adapter.verify(payment('PAYPAL'))).status, 'PENDING');
  const failed = paypalPaid(); failed.purchase_units[0].payments.captures[0].status = 'DECLINED';
  assert.equal((await paypalHarness({ order: failed }).adapter.verify(payment('PAYPAL'))).status, 'FAILED');
  const paid = await paypalHarness({ order: paypalPaid() }).adapter.verify(payment('PAYPAL'));
  assert.deepEqual(paid, { status: 'PAID', providerId: 'PAYPAL123', transactionId: 'CAPTURE123', amount: 12345, currency: 'USD' });
});

test('PayPal valida orden, unidad, refs y dinero antes de inspeccionar capturas', async () => {
  const changes = [o => { o.id = 'OTHER'; }, o => { o.intent = 'AUTHORIZE'; },
    o => { o.purchase_units.push(structuredClone(o.purchase_units[0])); }, o => { o.purchase_units = []; },
    o => { o.purchase_units[0].reference_id = 'other'; }, o => { o.purchase_units[0].custom_id = 'other'; },
    o => { o.purchase_units[0].amount.value = '123.46'; }, o => { o.purchase_units[0].amount.value = 123.45; },
    o => { o.purchase_units[0].amount.currency_code = 'PEN'; }, o => { o.purchase_units[0].amount.value = '123.450'; },
    o => { o.purchase_units[0].payments.captures[0].amount.value = '123.44'; },
    o => { o.purchase_units[0].payments.captures[0].amount.currency_code = 'PEN'; },
    o => { o.purchase_units[0].payments.captures[0].final_capture = false; },
    o => { o.purchase_units[0].payments.captures[0].id = ''; },
    o => { o.purchase_units[0].payments.captures.push(structuredClone(o.purchase_units[0].payments.captures[0])); },
    o => { o.purchase_units[0].payments.captures = {}; }];
  for (const change of changes) {
    const order = paypalPaid(); change(order);
    await assert.rejects(paypalHarness({ order }).adapter.verify(payment('PAYPAL')), apiError(502));
  }
  const order = paypalOrder(); order.purchase_units[0].reference_id = 'wrong';
  let inspected = false;
  Object.defineProperty(order.purchase_units[0], 'payments', { get() { inspected = true; return {}; } });
  const { adapter } = paypalHarness({ handle: call => call.method === 'GET' ? { ok: true, json: async () => order } : undefined });
  await assert.rejects(adapter.verify(payment('PAYPAL')), apiError(502));
  assert.equal(inspected, false);
});

test('PayPal capture idempotente, concurrente y recuperable entre instancias', async () => {
  const { adapter, calls } = paypalHarness();
  const responses = await Promise.all([adapter.capture(payment('PAYPAL')), adapter.capture(payment('PAYPAL'))]);
  assert.ok(responses.every(response => response.status === 'PAID' && response.transactionId === 'CAPTURE123'));
  assert.equal((await adapter.capture(payment('PAYPAL'))).status, 'PAID');
  const posts = calls.filter(call => call.path.endsWith('/capture'));
  assert.equal(posts.length, 1);
  assert.notEqual(posts[0].headers['PayPal-Request-Id'], uuid);
  assert.equal(posts[0].headers['PayPal-Request-Id'].length, 36);
  const second = paypalHarness();
  await second.adapter.capture(payment('PAYPAL'));
  assert.equal(second.calls.at(-1).headers['PayPal-Request-Id'], posts[0].headers['PayPal-Request-Id']);
  assert.equal(calls.filter(call => call.method === 'GET').length, 2);
});

test('PayPal no recaptura COMPLETED ni captura CREATED ni captura ya pendiente', async () => {
  const pending = paypalPaid(); pending.purchase_units[0].payments.captures[0].status = 'PENDING';
  for (const order of [paypalPaid(), { ...paypalOrder(), status: 'COMPLETED' }, { ...paypalOrder(), status: 'CREATED' }, pending]) {
    const { adapter, calls } = paypalHarness({ order });
    await adapter.capture(payment('PAYPAL'));
    assert.equal(calls.filter(call => call.path.endsWith('/capture')).length, 0);
  }
});

test('PayPal ORDER_ALREADY_CAPTURED recupera y valida mediante GET', async () => {
  let captured = false;
  const { adapter, calls } = paypalHarness({ handle: call => {
    if (call.path.endsWith('/capture')) {
      captured = true;
      return Response.json({ details: [{ issue: 'ORDER_ALREADY_CAPTURED' }] }, { status: 422 });
    }
    if (captured && call.method === 'GET') return Response.json(paypalPaid());
  } });
  assert.equal((await adapter.capture(payment('PAYPAL'))).status, 'PAID');
  assert.deepEqual(calls.filter(call => call.path !== '/v1/oauth2/token').map(call => call.method), ['GET', 'POST', 'GET']);
});

test('PayPal antes de aprobar distingue la espera del comprador de una captura incierta',async()=>{
  for(const status of ['CREATED','PAYER_ACTION_REQUIRED','SAVED']){
    const {adapter,calls}=paypalHarness({order:{...paypalOrder(),status}});
    const result=await adapter.capture(payment('PAYPAL'));
    assert.equal(result.status,'PENDING');assert.equal(result.awaitingApproval,true);
    assert.equal(calls.filter(call=>call.path.endsWith('/capture')).length,0);
  }
  const order=paypalPaid();order.purchase_units[0].payments.captures[0].status='PENDING';
  const result=await paypalHarness({order}).adapter.capture(payment('PAYPAL'));
  assert.equal(result.status,'PENDING');assert.notEqual(result.awaitingApproval,true);
});

test('PayPal captura rechaza resultado monetario manipulado', async () => {
  const { adapter } = paypalHarness({ handle: call => {
    if (call.path.endsWith('/capture')) {
      const order = paypalPaid(); order.purchase_units[0].payments.captures[0].amount.value = '0.01';
      return Response.json(order);
    }
  } });
  await assert.rejects(adapter.capture(payment('PAYPAL')), apiError(502));
});

test('cancelar PayPal conserva PENDING y no llama una API de cancelación ficticia', async () => {
  const { adapter, calls } = paypalHarness({ order: paypalPaid() });
  assert.deepEqual(await adapter.cancel(payment('PAYPAL')), { status: 'PENDING', providerId: 'PAYPAL123', amount: 12345, currency: 'USD' });
  assert.equal(calls.length, 0);
});

test('PayPal rechaza enlaces falsos de aprobación y tokens ajenos', async () => {
  for (const href of ['https://www.paypal.com/checkoutnow?token=PAYPAL123',
    'https://www.sandbox.paypal.com.evil.test/checkoutnow?token=PAYPAL123',
    'http://www.sandbox.paypal.com/checkoutnow?token=PAYPAL123', 'https://evil@www.sandbox.paypal.com/checkoutnow?token=PAYPAL123',
    'https://www.sandbox.paypal.com/checkoutnow?token=OTHER', 'https://www.sandbox.paypal.com/checkoutnow?token=PAYPAL123&redirect=evil']) {
    const order = paypalOrder(); order.links[0].href = href;
    await assert.rejects(paypalHarness({ order }).adapter.create(creation('PAYPAL')), apiError(502));
  }
});

test('OAuth comparte solicitud inicial y renueva una vez tras 401', async () => {
  let rejected = false;
  const { adapter, calls } = paypalHarness({ handle: call => {
    if (call.method === 'GET' && !rejected) { rejected = true; return Response.json({}, { status: 401 }); }
  } });
  await adapter.verify(payment('PAYPAL'));
  assert.equal(calls.filter(call => call.path === '/v1/oauth2/token').length, 2);
  const concurrent = paypalHarness();
  await Promise.all([concurrent.adapter.verify(payment('PAYPAL')), concurrent.adapter.verify(payment('PAYPAL'))]);
  assert.equal(concurrent.calls.filter(call => call.path === '/v1/oauth2/token').length, 1);
});

test('errores y timeout dan ApiError 502 genérico; no inventan fallo definitivo', async () => {
  for (const response of [Response.json({ access_token: 'private', debug_id: 'secret' }, { status: 500 }),
    new Response('private invalid JSON', { status: 200 })]) {
    const { adapter } = paypalHarness({ handle: call => call.path.endsWith('/capture') ? response : undefined });
    await assert.rejects(adapter.capture(payment('PAYPAL')), error => apiError(502)(error) && !/private|secret/.test(error.message));
  }
  let attempts = 0;
  const { adapter, calls } = paypalHarness({ handle: call => {
    if (call.path.endsWith('/capture') && attempts++ === 0) throw new DOMException('private-token', 'TimeoutError');
  } });
  await assert.rejects(adapter.capture(payment('PAYPAL')), error => apiError(502)(error) && !error.message.includes('private-token'));
  assert.equal((await adapter.capture(payment('PAYPAL'))).status, 'PAID');
  const captures = calls.filter(call => call.path.endsWith('/capture'));
  assert.equal(captures[0].headers['PayPal-Request-Id'], captures[1].headers['PayPal-Request-Id']);
  const stripe = stripeHarness(stripeSession(), { async retrieve() { throw new Error('private-sdk-response'); } });
  await assert.rejects(stripe.adapter.verify(payment()), error => apiError(502)(error) && !error.message.includes('private'));
});

test('webhook Stripe firmado con SDK real: bytes exactos, firma, antigüedad y livemode', () => {
  const secret = 'whsec_unit_test';
  const sdk = new Stripe(env.STRIPE_SECRET_KEY);
  const adapter = crearAdaptadoresMunicipales({ ...env, STRIPE_WEBHOOK_SECRET: secret }, { stripeClient: sdk });
  assert.equal(adapter.configuration.stripe.webhook, true);
  const event = { id: 'evt_test', type: 'checkout.session.completed', livemode: false,
    data: { object: { ...stripeSession(), payment_status: 'paid', payment_intent: 'pi_signed' } } };
  const signed = (value, timestamp) => {
    const payload = JSON.stringify(value);
    return { raw: Buffer.from(payload), signature: sdk.webhooks.generateTestHeaderString({ payload, secret, ...(timestamp ? { timestamp } : {}) }) };
  };
  const valid = signed(event);
  assert.deepEqual(adapter.verifyStripeEvent(valid.raw, valid.signature), event);
  assert.throws(() => adapter.verifyStripeEvent(Buffer.from('{}'), valid.signature), apiError(400));
  assert.throws(() => adapter.verifyStripeEvent(valid.raw, 'bad'), apiError(400));
  assert.throws(() => adapter.verifyStripeEvent(valid.raw.toString(), valid.signature), apiError(400));
  const stale = signed(event, Math.floor(Date.now() / 1000) - 1000);
  assert.throws(() => adapter.verifyStripeEvent(stale.raw, stale.signature), apiError(400));
  for (const changed of [{ ...event, livemode: true }, { ...event, data: { object: { livemode: true } } }]) {
    const live = signed(changed);
    assert.throws(() => adapter.verifyStripeEvent(live.raw, live.signature), apiError(400));
  }
  assert.throws(() => stripeHarness().adapter.verifyStripeEvent(valid.raw, valid.signature), apiError(503));
});

test('PayPal valida el identificador configurado y exige la confirmación del proveedor', async () => {
  const headers = Object.fromEntries(['auth-algo','cert-url','transmission-id','transmission-sig','transmission-time']
    .map(field => ['paypal-'+field,'fixture']));
  const event = {event_type:'CHECKOUT.ORDER.APPROVED',resource:{id:'PAYPAL123'}};
  let verdict = 'FAILURE';
  const {adapter,calls} = paypalHarness({environment:{...env,PAYPAL_WEBHOOK_ID:'HOOK1'},handle(call) {
    if (call.path.endsWith('verify-webhook-signature')) {
      const body = JSON.parse(call.body);
      assert.deepEqual(body.webhook_event,event);
      assert.equal(body.webhook_id,'HOOK1');
      return Response.json({verification_status:verdict});
    }
  }});
  await assert.rejects(adapter.verifyPaypalEvent({},event));
  assert.equal(calls.length,0);
  await assert.rejects(adapter.verifyPaypalEvent(headers,event),apiError(400));
  verdict = 'SUCCESS';
  await adapter.verifyPaypalEvent(headers,event);
});

test('Devolución Stripe exige reembolsos finales y completos del mismo pago',async()=>{
  const refund={id:'re_1',status:'succeeded',currency:'pen',amount:12345,livemode:false,payment_intent:'pi_1'};
  const gateway=crearAdaptadoresMunicipales(env,{stripeClient:{refunds:{list:async()=>({data:[refund],has_more:false})}}});
  const input={...payment(),transactionId:'pi_1'};
  assert.equal(await gateway.fullRefund(input),true);
  for(const values of [{amount:12200},{status:'pending'},{currency:'usd'},{payment_intent:'pi_2'},{livemode:true}]){
    const original={...refund};
    Object.assign(refund,values);
    await assert.rejects(gateway.fullRefund(input),apiError(409));
    Object.assign(refund,original);
  }
});

test('PayPal coteja la suscripción y el reembolso total contra la orden original',async()=>{
  const capture={id:'CAP1',status:'REFUNDED',amount:{currency_code:'USD',value:'123.45'},
    supplementary_data:{related_ids:{order_id:'PAYPAL123'}}};
  const hook={id:'HOOK1',url:env.FRONTEND_URL+'/api/v1/integrations/payments/paypal/webhook',event_types:[{name:'*'}]};
  const {adapter}=paypalHarness({environment:{...env,PAYPAL_WEBHOOK_ID:'HOOK1'},handle(call) {
    if(call.path.endsWith('/webhooks')) return Response.json({webhooks:[hook]});
    if(call.path.endsWith('/captures/CAP1')) return Response.json(capture);
  }});
  assert.deepEqual(await adapter.checkPaypalWebhook(),{registered:1,identified:true,endpoint:true,missing:[]});
  hook.url='https://otro.example/';
  hook.event_types=[];
  assert.equal((await adapter.checkPaypalWebhook()).endpoint,false);
  assert.equal((await adapter.checkPaypalWebhook()).missing.length,4);
  const input={...payment('PAYPAL'),transactionId:'CAP1'};
  assert.equal(await adapter.fullRefund(input),true);
  capture.status='PARTIALLY_REFUNDED';
  await assert.rejects(adapter.fullRefund(input),apiError(409));
  capture.status='REFUNDED';
  capture.supplementary_data.related_ids.order_id='OTHER';
  await assert.rejects(adapter.fullRefund(input),apiError(409));
});
