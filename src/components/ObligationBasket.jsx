import { Link } from 'react-router-dom';
import { basketTotal } from '../../shared/obligationBasket';
import { paypalPreview } from '../../shared/municipalPayments';
import { money } from '../services/municipal';
import { Feedback, Resource } from './MunicipalUI';
import { PaymentMethods } from './MunicipalCheckout';
import Icon from './Icon';

export default function ObligationBasket({ items, onRemove, onClear, method, onMethod, options, busy, locked, onPay, error, resumeId, onClose }) {
  const total = basketTotal(items);
  const rate = options.data?.methods.find(value => value.code === 'PAYPAL')?.exchangeRate;
  const usd = method === 'PAYPAL' && paypalPreview(total, rate);
  return <><header className="basket-heading"><div><span className="eyebrow">PAGO DE OBLIGACIONES</span><h2>Tu cesta <span>{items.length}</span></h2></div>{onClose && <button type="button" className="basket-close" aria-label="Cerrar cesta" onClick={onClose}><Icon name="close" /></button>}</header>
    {items.length ? <><button type="button" className="basket-clear" disabled={busy || locked} onClick={onClear}>Vaciar cesta</button><ul className="basket-items">{items.map(item => <li key={item.id}><div><strong>{item.conceptName}</strong><small>{item.period}</small><span>{money(item.balance)}</span></div><button type="button" aria-label={`Quitar ${item.conceptName}, ${item.period}`} className="basket-remove" disabled={busy || locked} onClick={() => onRemove(item.id)}><Icon name="close" width="18" height="18" /></button></li>)}</ul></> : <p className="basket-empty"><Icon name="briefcase" />Añade una obligación para comenzar.<small>Puedes agrupar varios periodos en un solo pago.</small></p>}
    <Resource resource={options}>{options.data?.enabled && <PaymentMethods options={options.data} value={method} onChange={onMethod} disabled={busy || locked} />}</Resource>
    {method === 'STRIPE' && <details className="basket-card-help"><summary>Cómo pagar con tarjeta</summary><p>Revisa el total en soles. Completa la autorización en Stripe y vuelve al portal para consultar el estado del pago.</p></details>}
    {method === 'PAYPAL' && <details className="basket-card-help"><summary>Cómo pagar con PayPal</summary><p>Comprueba el importe en dólares e ingresa a tu cuenta de validación únicamente en PayPal. Al regresar podrás verificar el pago.</p></details>}
    {options.data && !method && <p role="status">El pago en línea no está disponible en este momento. Tus obligaciones siguen disponibles para consulta.</p>}
    <div className="basket-checkout"><div className="basket-total" aria-live="polite"><span>Total a pagar</span><strong>{money(total)}</strong></div>{usd && <p className="basket-usd">En PayPal: <strong>{usd}</strong><small>La deuda se registra en soles. Tipo fijo: S/ {Number(rate).toFixed(2)} por USD.</small></p>}
      <button className="button button-primary basket-pay" disabled={busy || !items.length || options.loading || Boolean(options.error) || !method} onClick={onPay}>{busy ? 'Conectando con la pasarela…' : locked ? 'Reintentar pago' : method === 'PAYPAL' ? 'Pagar con PayPal' : method === 'STRIPE' ? 'Pagar con tarjeta' : 'Continuar al pago'}<Icon name="arrow" width="20" height="20" /></button>
      {!items.length && <p className="basket-help">Selecciona al menos una obligación de la lista.</p>}
      <Feedback error={error} />{resumeId && <Link className="basket-resume" to={`/mi-cuenta/pagos/${resumeId}`}>Retomar el pago pendiente →</Link>}
    </div></>;
}
