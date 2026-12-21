import '../styles/Municipal.css';
import { serviceInfo, legalReference } from '../utils/catalog';
import { date, money } from '../services/municipal';
export function MunicipalPage({
  title,
  children
}) {
  return <section className="municipal"><header className="municipal-heading"><p>Municipio Transparente</p><h1>{title}</h1></header>{children}</section>;
}
export function Feedback({
  error,
  message,
  busy
}) {
  return <>{busy && <p role="status">Procesando…</p>}{error && <p className="municipal-error" role="alert">{error}</p>}{message && <p className="municipal-notice" role="status">{message}</p>}</>;
}
export function Resource({
  resource,
  children
}) {
  if (resource.loading) return <p role="status">Cargando información…</p>;
  if (resource.error) return <><Feedback error={resource.error} /><button className="button button-outline" onClick={resource.refresh}>Reintentar consulta</button></>;
  return children;
}
export function Status({
  value
}) {
  const nombres = { PENDING: 'Pendiente', PARTIAL: 'Pago parcial', PAID: 'Pagada', FAILED: 'Rechazada', EXPIRED: 'Expirada', CANCELLED: 'Anulada', CONFIRMED: 'Confirmado', REFUNDED: 'Devuelto', OVERDUE: 'Vencida', BORRADOR: 'Borrador', VIGENTE: 'Vigente', SUSPENDIDO: 'Suspendido', PENDIENTE_APROBACION: 'Pendiente de aprobación', PRESENTADO: 'Presentado', EN_REVISION: 'En revisión', OBSERVADO: 'Observado', SUBSANACION: 'En subsanación', APROBADO: 'Aprobado', DENEGADO: 'Denegado', CERRADO: 'Cerrado' };
  return <span className={`municipal-status municipal-status-${value || 'none'}`}>{nombres[value] || value?.replaceAll('_', ' ') || 'Sin estado'}</span>;
}
export function Metrics({
  data
}) {
  return <><PaymentSources rows={data?.sources} /><div className="municipal-grid">{[['issued', 'Obligaciones emitidas'], ['confirmed', 'Recaudación confirmada'], ['reconciled', 'Importe conciliado'], ['pending', 'Saldo pendiente']].map(([key, label]) => <article className="municipal-card" key={key}><p>{label}</p><strong className="municipal-amount">{money(data?.[key])}</strong></article>)}</div></>;
}
function PaymentSources({rows}) {
  if(!rows?.length) return null;
  const names={SANDBOX:'Pasarelas de validación',ACADEMIC_SEED:'Historial inicial',SIMULATION:'Registro local'};
  return <details className="municipal-card">
    <summary>Origen de la recaudación y devoluciones</summary>
    <p>El periodo corresponde a la confirmación original. La recaudación suma todos los orígenes y excluye pagos devueltos.</p>
    {rows.map(r=><p key={r.source+r.status}><strong>{names[r.source] || 'Otro origen'}</strong> · {r.quantity} {r.status==='REFUNDED'?'devueltos':'confirmados'} · {money(r.amount)}</p>)}
  </details>;
}
export function Timeline({
  events = []
}) {
  return events.length ? <ol className="municipal-timeline">{events.map((event, index) => <li key={event.id || index}><Status value={event.status} /> <time>{date(event.createdAt)}</time><p>{event.comment}</p></li>)}</ol> : <p>No hay eventos registrados.</p>;
}
export function ServiceCatalog({
  services = []
}) {
  return services.length ? <div className="municipal-grid">{services.map(serviceInfo).map(service => <article className="municipal-card" key={service.id}><h2>{service.name}</h2><p>{service.description}</p><p><strong>{service.free ? 'Gratuito' : 'Costo según concepto vigente del catálogo'}</strong> · Plazo: {service.timeframe || 'Consultar'}</p><h3>Requisitos</h3><ul>{(service.requirements || []).map((item, index) => <li key={index}>{item}</li>)}</ul><p>Fundamento normativo: {legalReference(service.legalBasis)}</p></article>)}</div> : <p>No hay servicios disponibles.</p>;
}
