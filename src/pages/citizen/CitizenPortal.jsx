import Obligations from './Obligations';
import { nombreCiudadano } from '../../../shared/citizens';
import CaseAttachments from '../../components/CaseAttachments';
import { ListFilters, ListPagination } from '../../components/ListControls';
import ReceiptDetails from '../../components/ReceiptDetails';
import MunicipalCheckout from '../../components/MunicipalCheckout';
import { paymentMethods } from '../../../shared/municipalPayments';
import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { municipalRequest, municipalUrl, money, date, useMunicipalResource, useMunicipalList } from '../../services/municipal';
import { MunicipalPage, Resource, Feedback, Status, Timeline, ServiceCatalog } from '../../components/MunicipalUI';
export default function CitizenPortal({
  section = 'resumen'
}) {
  const {
    id
  } = useParams();
  const titles = {
    resumen: 'Mi cuenta ciudadana',
    obligaciones: 'Mis obligaciones',
    pagos: id ? 'Detalle de orden' : 'Mis pagos',
    tramites: 'Mis trámites'
  };
  return <MunicipalPage title={titles[section] || titles.resumen}><CitizenSection key={`${section}-${id || ''}`} section={section} id={id} /></MunicipalPage>;
}
function CitizenSection({
  section,
  id
}) {
  if (section === 'obligaciones') return <Obligations />;
  if (section === 'pagos') return id ? <PaymentOrder id={id} /> : <Payments />;
  if (section === 'tramites') return <Cases />;
  return <Overview />;
}
function Overview() {
  const profile = useMunicipalResource('/me/profile');
  return <Resource resource={profile}><article className="municipal-card"><h2>Hola, {nombreCiudadano(profile.data)}</h2><p>Consulta tus obligaciones, revisa tus pagos y da seguimiento a tus solicitudes.</p><div className="municipal-actions"><Link className="button button-primary" to="/mi-cuenta/obligaciones">Consultar obligaciones</Link><Link className="button button-outline" to="/mi-cuenta/pagos">Historial de pagos</Link><Link className="button button-outline" to="/mi-cuenta/tramites">Gestionar trámites</Link></div></article></Resource>;
}
function PaymentOrder({
  id
}) {
  const resource = useMunicipalResource(`/payment-orders/${encodeURIComponent(id)}`);
  const [updated, setUpdated] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const order = updated || resource.data;
  const options = useMunicipalResource(order?.paymentMethod === 'LOCAL' ? '/payment-options' : null);
  async function simulate(outcome) {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const {
        data
      } = await municipalRequest(`/payment-orders/${encodeURIComponent(id)}/simulate`, {
        method: 'POST',
        body: {
          outcome
        }
      });
      setUpdated(data);
    } catch (problem) {
      setError(resource.handleError(problem));
    } finally {
      setBusy(false);
    }
  }
  return <><Link to="/mi-cuenta/pagos">← Historial de pagos</Link><Resource resource={resource}>{order && <article className="municipal-card"><h2>Orden {order.id.slice(0, 8).toUpperCase()}</h2><p>{paymentMethods[order.paymentMethod] || paymentMethods.LOCAL}{order.paymentSource === 'ACADEMIC_SEED' && ' · Historial inicial'}</p><Status value={order.paymentStatus || order.status} /><p>Total: <strong className="municipal-amount">{money(order.total)}</strong></p><p>Vence: {date(order.expiresAt)}</p><button className="button button-outline" disabled={busy} onClick={() => {
          setUpdated(null);
          resource.refresh();
        }}>Actualizar estado</button><ul>{order.items?.map(item => <li key={item.obligationId}>{item.conceptCode} · {item.description}: {money(item.amount)}</li>)}</ul>{order.status === 'PAID' && order.paymentStatus === 'CONFIRMED' && <p role="status">Pago registrado correctamente.</p>}{order.status === 'PENDING' && order.paymentMethod === 'LOCAL' && options.data?.localEnabled && <div className="municipal-actions"><button disabled={busy} className="button button-primary" onClick={() => simulate('SUCCESS')}>Confirmar pago</button><button disabled={busy} className="button button-danger" onClick={() => simulate('FAILURE')}>Rechazar operación</button></div>}{['STRIPE','PAYPAL'].includes(order.paymentMethod) && order.paymentStatus !== 'REFUNDED' && order.paymentSource !== 'ACADEMIC_SEED' && <MunicipalCheckout order={order} onChange={setUpdated} />}{order.paymentId && <Receipt paymentId={order.paymentId} refundedAt={order.refundedAt} />}</article>}</Resource><Feedback error={error} busy={busy} /></>;
}
function Receipt({
  paymentId, refundedAt
}) {
  const [preview, setPreview] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const resource = useMunicipalResource(null);
  const path = `/me/payments/${encodeURIComponent(paymentId)}/receipt`;
  async function download(event) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const {
        data
      } = await municipalRequest(path, {
        signedReceipt: true
      });
      const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], {
        type: 'application/json'
      }));
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = 'constancia-' + (refundedAt ? 'historica-devuelta-' : '') + paymentId.slice(0,8) + '.json';
      document.body.append(anchor);
      anchor.click();
      anchor.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (problem) {
      setError(resource.handleError(problem));
    } finally {
      setBusy(false);
    }
  }
  return <>{refundedAt && <p className="refund-notice">Pago devuelto el {date(refundedAt)}. Se restituyó el importe a las obligaciones. Consulta el saldo actual antes de pagar.</p>}<div className="municipal-actions"><a className="button button-outline" href={municipalUrl(path)} download aria-disabled={busy} onClick={download}>Descargar constancia JSON firmada</a><button disabled={busy} className="button button-outline" onClick={async () => {
        setBusy(true);
        setError('');
        try {
          const {
            data
          } = await municipalRequest(path, {
            signedReceipt: true
          });
          setPreview({ signed:data, checkedAt: Date.now() });
        } catch (problem) {
          setError(resource.handleError(problem));
        } finally {
          setBusy(false);
        }
      }}>Vista previa de constancia</button></div><p>Constancia de uso personal sin validez oficial.</p>{preview && <ReceiptDetails signed={preview.signed} checkedAt={preview.checkedAt} refundedAt={refundedAt} />}<Feedback error={error} busy={busy} /></>;
}
function Payments() {
  const payments = useMunicipalList('/me/payments');
  const orders = useMunicipalList('/me/payment-orders');
  return <><h2>Pagos registrados</h2><p className="form-help">Los pagos identificados como «Historial inicial» se incorporaron sin procesamiento en la pasarela.</p><ListFilters list={payments} statuses={['CONFIRMED','REFUNDED']} dates /><Resource resource={payments}>{payments.data?.length ? payments.data.map(payment => <article className="municipal-card" key={payment.id}><h3>{payment.items?.map(item => item.conceptCode).join(' · ') || 'Pago municipal'}</h3><p>{paymentMethods[payment.paymentMethod] || paymentMethods.LOCAL}{payment.paymentSource === 'ACADEMIC_SEED' && ' · Historial inicial'}</p><ul>{payment.items?.map((item,index) => <li key={index}>{item.description}</li>)}</ul><Status value={payment.status} /><p>{money(payment.amount)} · {date(payment.confirmedAt)} · {payment.reconciled ? 'Conciliado' : 'Sin conciliar'}</p><Link to={`/mi-cuenta/pagos/${encodeURIComponent(payment.orderId)}`} aria-label={`Ver orden ${payment.orderId.slice(0,8)}`}>Ver orden</Link>{payment.receiptId && <Receipt paymentId={payment.id} refundedAt={payment.refundedAt} />}</article>) : <p>No hay pagos registrados.</p>}</Resource><ListPagination list={payments} /><h2>Órdenes de pago</h2><ListFilters list={orders} statuses={['PENDING','PAID','FAILED','EXPIRED','CANCELLED']} dates /><Resource resource={orders}>{orders.data?.length ? orders.data.map(order => <article className="municipal-card" key={order.id}><Link to={`/mi-cuenta/pagos/${encodeURIComponent(order.id)}`}>Orden {order.id.slice(0, 8).toUpperCase()}</Link><p>{money(order.total)} · {date(order.createdAt)}</p><Status value={order.paymentStatus === "REFUNDED" ? "REFUNDED" : order.status} /></article>) : <p>No hay órdenes registradas.</p>}</Resource><ListPagination list={orders} /></>;
}
function Cases() {
  const catalog = useMunicipalResource('/public/service-catalog');
  const cases = useMunicipalList('/me/cases');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  async function submit(event) {
    event.preventDefault();
    if (busy) return;
    const form = event.currentTarget;
    const body = Object.fromEntries(new FormData(form));
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const {
        data
      } = await municipalRequest('/me/cases', {
        method: 'POST',
        body
      });
      form.reset();
      cases.refresh();
      setMessage(`Solicitud creada: ${data.number}`);
    } catch (problem) {
      setError(cases.handleError(problem));
    } finally {
      setBusy(false);
    }
  }
  return <><Resource resource={catalog}><ServiceCatalog services={catalog.data || []} /><form className="municipal-form" onSubmit={submit}><h2>Iniciar trámite</h2><fieldset disabled={busy || !catalog.data?.length}><legend>Datos de la solicitud</legend><label>Procedimiento<select name="procedureId" required defaultValue=""><option value="" disabled>Seleccionar</option>{catalog.data?.map(service => <option key={service.id} value={service.id}>{service.name}</option>)}</select></label><label>Asunto<input name="subject" required maxLength={180} /></label><label>Detalle<textarea name="detail" required maxLength={5000} /></label><button className="button button-primary">Presentar solicitud</button></fieldset></form></Resource><Feedback error={error} message={message} busy={busy} /><p>La evaluación del expediente es independiente del estado del pago.</p><h2>Mis expedientes y observaciones</h2><ListFilters list={cases} statuses={['PRESENTADO','EN_REVISION','OBSERVADO','SUBSANACION','APROBADO','DENEGADO','CERRADO']} dates /><Resource resource={cases}>{cases.data?.length ? cases.data.map(item => <article className="municipal-card" key={item.id}><h3>{item.number} · {item.procedureName}</h3><p>{item.subject}</p><p>{item.detail}</p><Status value={item.status} /><Timeline events={item.events} /><CaseAttachments caseId={item.id} canUpload={['PRESENTADO','OBSERVADO','SUBSANACION'].includes(item.status)} />{item.status === 'OBSERVADO' && <form className="municipal-form" onSubmit={async event => {
          event.preventDefault();
          if (busy) return;
          const comment = new FormData(event.currentTarget).get('comment');
          setBusy(true);
          setError('');
          try {
            await municipalRequest(`/me/cases/${encodeURIComponent(item.id)}/subsanar`, {
              method: 'POST',
              body: {
                comment
              }
            });
            cases.refresh();
            setMessage('Subsanación presentada.');
          } catch (problem) {
            setError(cases.handleError(problem));
          } finally {
            setBusy(false);
          }
        }}><label>Respuesta a las observaciones<textarea name="comment" required minLength={3} maxLength={1500} disabled={busy} /></label><button className="button button-primary" disabled={busy}>Presentar subsanación</button></form>}</article>) : <p>No tienes expedientes registrados.</p>}</Resource><ListPagination list={cases} /></>;
}
