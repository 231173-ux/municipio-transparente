import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { municipalRequest, money, useMunicipalResource } from '../services/municipal';
import { Feedback, Resource } from './MunicipalUI';

const amount = checkout => checkout.currency === 'PEN' ? money(checkout.amount) : new Intl.NumberFormat('es-PE', { style: 'currency', currency: 'USD' }).format(checkout.amount / 100);
export function PaymentMethods({ options, value, onChange, disabled }) {
  const group = useId();
  return <fieldset className="payment-methods" disabled={disabled}><legend>Elige cómo pagar</legend>
    {options.methods.map(method => <label className={`payment-method ${value === method.code ? 'is-selected' : ''}`} key={method.code}>
      <input type="radio" name={group} value={method.code} checked={value === method.code} disabled={!method.available} onChange={() => onChange(method.code)} />
      <span><strong>{method.label}</strong><small>{method.code === 'STRIPE' ? 'Tarjeta en soles · Checkout seguro' : `Cuenta PayPal · Dólares estadounidenses`}</small>{method.code === 'PAYPAL' && method.exchangeRate && <small>Conversión fija: 1 USD = S/ {Number(method.exchangeRate).toFixed(2)}</small>}{!method.available && <small>No disponible</small>}</span>
    </label>)}
    <p className="form-help">Entorno de validación sin cargos reales. No introduzcas datos bancarios reales.</p>
  </fieldset>;
}

export default function MunicipalCheckout({ order, onChange }) {
  const resource = useMunicipalResource(`/payment-orders/${encodeURIComponent(order.id)}/checkout`);
  const [params] = useSearchParams();
  const [updated, setUpdated] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const running = useRef(false), returned = useRef(false);
  const checkout = updated || resource.data;
  const handleError = resource.handleError;
  const action = useCallback(async (operation, redirect = false) => {
    if (running.current) return;
    running.current = true; setBusy(true); setError(''); setMessage('');
    try {
      const { data } = await municipalRequest(`/payment-orders/${encodeURIComponent(order.id)}/${operation}`, { method: 'POST', body: {} });
      onChange(data.order); setUpdated(data.checkout);
      if (redirect && data.checkout?.url && data.order.status === 'PENDING') {
        const destination = new URL(data.checkout.url);
        const hosts = data.checkout.provider === 'STRIPE' ? ['checkout.stripe.com'] : ['www.sandbox.paypal.com', 'sandbox.paypal.com'];
        if (destination.protocol !== 'https:' || !hosts.includes(destination.hostname)) throw new Error('El enlace de la pasarela no es válido.');
        window.location.assign(destination.href);
      } else setMessage(({PAID:'Pago confirmado por la pasarela. Tu constancia ya está disponible.',EXPIRED:'La pasarela confirmó que la sesión expiró. Puedes iniciar un pago nuevo desde tus obligaciones.',FAILED:'La pasarela no aprobó esta operación. Puedes iniciar un pago nuevo desde tus obligaciones.'})[data.order.status] || (data.checkout?.provider === 'PAYPAL' ? 'PayPal todavía no ha confirmado el pago. Aprueba la operación con tu cuenta de validación y vuelve a verificar.' : 'La pasarela todavía no ha confirmado el pago. Puedes consultar nuevamente su estado.'));
    } catch (problem) { setError(handleError(problem)); }
    finally { running.current = false; setBusy(false); }
  }, [order.id, onChange, handleError]);
  const result = params.get('resultado');
  useEffect(() => {
    if (result !== 'exito' || !checkout?.providerId || returned.current || order.status !== 'PENDING') return;
    returned.current = true;
    // El retorno del navegador no acredita un pago. El servidor consulta/captura su estado real.
    void action(checkout.provider === 'PAYPAL' ? 'capture' : 'verify');
  }, [result, checkout?.providerId, checkout?.provider, order.status, action]);
  return <section className="checkout-panel" aria-label="Pago con pasarela"><h3>{order.status === 'PAID' ? 'Pago confirmado por la pasarela' : order.status === 'PENDING' ? 'Continúa con tu pago' : 'Estado de la pasarela'}</h3>
    {order.status==='PENDING' && <p className="access-help">Estamos verificando tu pago. No pagues de nuevo esta obligación. Si el estado no cambia, solicita a Tesorería la revisión de la orden {order.id.slice(0,8).toUpperCase()}.</p>}
    <Resource resource={resource}>{checkout && <><dl className="checkout-totals"><div><dt>Obligaciones en soles</dt><dd>{money(order.total)}</dd></div><div><dt>Importe en {checkout.provider === 'PAYPAL' ? 'PayPal' : 'Stripe'}</dt><dd>{amount(checkout)}</dd></div></dl>
      {checkout.exchangeRate && <p>Tipo de cambio fijo: <strong>1 USD = S/ {Number(checkout.exchangeRate).toFixed(2)}</strong>. La obligación se registra en soles.</p>}
      {result === 'cancelado' && order.status === 'PENDING' && <p role="status">Regresaste sin completar el pago. Tu orden sigue pendiente y puedes retomarla.</p>}
      {checkout.provider === 'PAYPAL' && order.status === 'PENDING' && <p className="form-help">Aprueba el importe en PayPal con una cuenta de validación distinta de la cuenta del comercio. Después, el portal confirma la captura y emite tu constancia. Si ya aprobaste y cerraste la página, utiliza «Verificar pago».</p>}
      {order.status === 'PENDING' && <div className="municipal-actions"><button className="button button-primary" disabled={busy} onClick={() => action('start', true)}>Ir a {checkout.provider === 'PAYPAL' ? 'PayPal' : 'Stripe'}</button>{checkout.providerId && <button className="button button-outline" disabled={busy} onClick={() => action(checkout.provider === 'PAYPAL' ? 'capture' : 'verify')}>Verificar pago</button>}</div>}
      {checkout.transactionId && <p className="form-help">Referencia de la pasarela: {checkout.transactionId}</p>}
    </>}</Resource><Feedback busy={busy} error={error} message={message} />
  </section>;
}
