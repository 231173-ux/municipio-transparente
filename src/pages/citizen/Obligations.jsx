import { useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { paymentMethods, paypalPreview } from '../../../shared/municipalPayments';
import { addObligation, basketTotal, canPayObligation, sameObligations } from '../../../shared/obligationBasket';
import { municipalRequest, money, useMunicipalList, useMunicipalResource } from '../../services/municipal';
import { Feedback, Resource, Status } from '../../components/MunicipalUI';
import { ListFilters, ListPagination } from '../../components/ListControls';
import ObligationBasket from '../../components/ObligationBasket';
import { legalReference } from '../../utils/catalog';
import Icon from '../../components/Icon';

const shortDate = value => new Intl.DateTimeFormat('es-PE',{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'}).format(new Date(`${value.slice(0,10)}T12:00:00Z`));
export default function Obligations() {
  const list = useMunicipalList('/me/obligations',{status:'PAYABLE'});
  const links = useMunicipalResource('/me/taxpayers');
  const options = useMunicipalResource('/payment-options');
  const previous = useMunicipalResource('/me/payment-orders?status=PENDING&limit=100');
  const [items,setItems] = useState([]), [method,setMethod] = useState('');
  const [busy,setBusy] = useState(false), [error,setError] = useState(''), [resumeId,setResumeId] = useState('');
  const [pending,setPending] = useState(null);
  const work = useRef(false), idempotency = useRef({}), dialog = useRef(null);
  const navigate = useNavigate();
  const chosen = options.data?.enabled ? method || options.data.methods.find(value => value.available)?.code || '' : options.data?.localEnabled ? 'LOCAL' : '';
  const usd = chosen === 'PAYPAL' && paypalPreview(basketTotal(items),
    options.data?.methods?.find(option => option.code === 'PAYPAL')?.exchangeRate);
  function add(item) {
    if (busy || pending) return;
    try { setItems(addObligation(items,item)); setError(''); setResumeId(''); } catch(problem) { setError(problem.message); }
  }
  async function pay() {
    if (work.current || !items.length || !chosen || options.loading || options.error) return;
    work.current = true; setBusy(true); setError('');
    const selection = `${chosen}:${items.map(item=>item.id).sort().join(',')}`;
    if (idempotency.current.selection !== selection) idempotency.current = {selection,key:crypto.randomUUID()};
    try {
      let order = pending;
      if (!order) {
        // Recupera un intento anterior de esta misma cesta, incluso tras recargar.
        let offset = 0;
        while (!order) {
          const page = await municipalRequest(`/me/payment-orders?status=PENDING&limit=100&offset=${offset}`);
          order = page.data.find(candidate => candidate.paymentMethod === chosen && sameObligations(items,candidate));
          const overlapping = page.data.find(candidate => candidate.items.some(row=>items.some(item=>item.id===row.obligationId)));
          if (!order && overlapping) { setResumeId(overlapping.id); throw new Error('Una obligación de la cesta ya tiene un pago pendiente. Retómalo antes de iniciar otro.'); }
          if (order || !page.pagination?.hasMore) break;
          offset += 100;
        }
        if (!order) ({data:order} = await municipalRequest('/payment-orders',{method:'POST',headers:{'Idempotency-Key':idempotency.current.key},body:{obligationIds:items.map(item=>item.id).sort(),paymentChannel:'DEMO',paymentMethod:chosen}}));
        setPending(order); setResumeId(order.id);
      }
      if (chosen === 'LOCAL') { dialog.current?.close(); navigate(`/mi-cuenta/pagos/${order.id}`); return; }
      const {data} = await municipalRequest(`/payment-orders/${order.id}/start`,{method:'POST',body:{}});
      if (data.order.status === 'PAID') { dialog.current?.close(); navigate(`/mi-cuenta/pagos/${order.id}`); return; }
      if (data.order.status !== 'PENDING') {
        setPending(null); setResumeId(''); idempotency.current = {};
        throw new Error('El intento anterior ya terminó. Pulsa Pagar nuevamente para iniciar un pago nuevo.');
      }
      const url = new URL(data.checkout.url), hosts = chosen === 'STRIPE' ? ['checkout.stripe.com'] : ['www.sandbox.paypal.com','sandbox.paypal.com'];
      if (url.protocol !== 'https:' || !hosts.includes(url.hostname)) throw new Error('No se pudo obtener un enlace seguro para el pago.');
      window.location.assign(url.href);
    } catch(problem) { setError(list.handleError(problem)); }
    finally { work.current = false; setBusy(false); }
  }
  const basket = {items,onRemove:id=>{setItems(values=>values.filter(item=>item.id!==id));setError('');},onClear:()=>{setItems([]);setError('');},method:chosen,onMethod:setMethod,options,busy,locked:Boolean(pending),onPay:pay,error,resumeId};
  return <div className="obligations-checkout"><div className="obligations-catalog"><p className="municipal-intro">Añade los conceptos que quieras pagar. La selección se conserva al filtrar y cambiar de página. Al salir o recargar se vacía la cesta. Los pagos iniciados se conservan en Mis pagos.</p>
    <ListFilters list={list} statuses={['PAYABLE','PENDING','OVERDUE','PARTIAL','PAID','CANCELLED']} year />
    <Resource resource={list}>{list.data?.length ? <div className="obligation-cards">{list.data.map(item=>{
      const selected = items.some(value=>value.id===item.id), payable = canPayObligation(item);
      const reserved = previous.data?.find(order=>order.items.some(value=>value.obligationId===item.id));
      return <article key={item.id} className={`obligation-card ${selected?'is-selected':''}`} aria-label={`${item.conceptName}, ${item.period}`}><header><span className="obligation-symbol"><Icon name="building" /></span><div><h2>{item.conceptName}</h2><p>Periodo {item.period}</p></div><Status value={item.status} /></header>
        <div className="obligation-card-main"><div><small>{reserved?'Pago pendiente de verificación':payable?'Saldo por pagar':'Saldo pendiente'}</small><strong>{money(item.balance)}</strong><span>Vence el {shortDate(item.dueDate)}</span></div>{reserved ? <Link className="button button-outline" to={`/mi-cuenta/pagos/${reserved.id}`}>Retomar pago con {reserved.paymentMethod === 'STRIPE' ? 'tarjeta' : reserved.paymentMethod === 'PAYPAL' ? 'PayPal' : paymentMethods.LOCAL}<Icon name="arrow" width="18" height="18" /></Link> : <button type="button" className={`button ${selected?'button-outline':'button-primary'}`} disabled={busy || Boolean(pending) || previous.loading || !payable} aria-pressed={selected} aria-label={`${selected?'En tu cesta · Quitar':payable?'Añadir a la cesta':'Sin saldo pendiente'} · ${item.conceptName}, ${item.period}`} onClick={()=>selected?basket.onRemove(item.id):add(item)}><Icon name={selected?'check':'plus'} width="18" height="18" />{selected?'En tu cesta · Quitar':payable?'Añadir a la cesta':'Sin saldo pendiente'}</button>}</div>
        <details className="obligation-breakdown"><summary>Ver desglose y fundamento</summary><dl><div><dt>Principal</dt><dd>{money(item.principal)}</dd></div><div><dt>Cargos</dt><dd>{money(item.charges)}</dd></div><div><dt>Descuentos</dt><dd>{money(item.discounts)}</dd></div><div><dt>Total emitido</dt><dd>{money(item.total)}</dd></div></dl><p>{legalReference(item.legalBasis)}</p></details>
      </article>;
    })}</div> : <p className="municipal-empty">{links.data?.length===0?'Cuenta sin contribuyente vinculado. Solicita la verificación de titularidad en atención municipal.':list.filters.q || list.filters.year || list.filters.status!=='PAYABLE'?'No hay coincidencias. Limpia los filtros para consultar otros periodos.':'No tienes obligaciones pendientes. Consulta tu historial en Mis pagos.'}</p>}</Resource><ListPagination list={list} />
    <div className="basket-mobile-feedback"><Feedback error={error} /></div>
  </div><aside className="obligations-basket" aria-label="Cesta de obligaciones"><ObligationBasket {...basket} /></aside>
    <div className="basket-dock"><button className="basket-dock-summary" onClick={()=>dialog.current.showModal()}><span>Tu cesta · {items.length} {items.length===1?'obligación':'obligaciones'}</span><strong>{money(basketTotal(items))}</strong><small>{usd ? 'PayPal · ' + usd : chosen === 'STRIPE' ? 'Tarjeta · Stripe' : 'Revisar y elegir método'}</small></button><button className="button button-primary" disabled={!items.length || busy} onClick={()=>dialog.current.showModal()}>Revisar y pagar<Icon name="arrow" width="18" height="18" /></button></div>
    <dialog className="basket-dialog" ref={dialog} aria-label="Revisar cesta de obligaciones" onCancel={event=>{if(busy)event.preventDefault();}}><ObligationBasket {...basket} onClose={()=>{if(!busy)dialog.current.close();}} /></dialog>
  </div>;
}
