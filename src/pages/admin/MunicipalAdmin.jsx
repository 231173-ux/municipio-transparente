import { paymentMethods } from '../../../shared/municipalPayments';
import { legalReference } from '../../utils/catalog';
import UsageReport from '../../components/UsageReport';
import StatementReview from '../../components/StatementReview';
import PaymentFunnel from '../../components/PaymentFunnel';
import AuditLog from './AuditLog';
import ObligationRegistration from '../../components/ObligationRegistration';
import CaseAttachments from '../../components/CaseAttachments';
import { ListFilters, ListPagination } from '../../components/ListControls';
import { useState } from 'react';
import { usePortal } from '../../context/PortalContext';
import { municipalRequest, municipalUrl, useMunicipalResource, useMunicipalList, money, date } from '../../services/municipal';
import { MunicipalPage, Resource, Feedback, Metrics, Status, Timeline } from '../../components/MunicipalUI';
const permissions = {
  resumen: 'reportes.leer',
  conceptos: 'conceptos.leer',
  obligaciones: 'obligaciones.leer',
  transacciones: 'pagos.leer',
  reportes: 'reportes.leer',
  auditoria: 'auditoria.leer',
  tramites: 'tramites.gestionar'
};
const titles = {
  resumen: 'Resumen financiero',
  conceptos: 'Conceptos de cobro',
  obligaciones: 'Obligaciones municipales',
  transacciones: 'Transacciones y conciliación',
  reportes: 'Reportes de recaudación',
  auditoria: 'Auditoría de operaciones',
  tramites: 'Gestión de expedientes'
};
export default function MunicipalAdmin({
  section = 'resumen'
}) {
  const {
    sesion
  } = usePortal();
  const allowed = permission => sesion?.permisos?.includes(permission);
  return <MunicipalPage title={titles[section] || 'Administración municipal'}>{!allowed(permissions[section]) ? <p role="alert">No tienes permiso para consultar esta sección.</p> : <AdminSection key={section} section={section} allowed={allowed} actorId={sesion?.id} />}</MunicipalPage>;
}
function AdminSection({
  section,
  allowed,
  actorId
}) {
  if (section === 'conceptos') return <Concepts allowed={allowed} actorId={actorId} />;
  if (section === 'obligaciones') return <Obligations allowed={allowed} />;
  if (section === 'transacciones') return <Transactions allowed={allowed} />;
  if (section === 'auditoria') return <AuditLog />;
  if (section === 'tramites') return <Cases />;
  return <Reports detailed={section === 'reportes'} />;
}
function useMutation(resource) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  async function run(path, body, method = 'POST') {
    if (busy) return false;
    setBusy(true);
    setError('');
    setMessage('');
    try {
      await municipalRequest(path, {
        method,
        body
      });
      resource.refresh();
      setMessage('Operación registrada correctamente.');
      return true;
    } catch (problem) {
      setError(resource.handleError(problem));
      return false;
    } finally {
      setBusy(false);
    }
  }
  return {
    busy,
    run,
    feedback: <Feedback error={error} message={message} busy={busy} />
  };
}
function Reports({ detailed }) {
  const [filters, setFilters] = useState({});
  const [draft, setDraft] = useState({});
  const params = new URLSearchParams(filters);
  const endpoint = detailed ? '/admin/reports/revenue' : '/admin/dashboard';
  const resource = useMunicipalResource(endpoint + '?' + params);
  const report = resource.data;
  function update(event) {
    setDraft({ ...draft, [event.target.name]: event.target.value });
  }
  function apply(event) {
    event.preventDefault();
    setFilters(Object.fromEntries(Object.entries(draft).filter(([, value]) => value)));
    resource.refresh();
  }
  function clear() {
    setDraft({});
    setFilters({});
    resource.refresh();
  }
  return <>
    <form className="municipal-filters" aria-label="Periodo del reporte" onSubmit={apply}>
      <label>Desde<input type="date" name="from" max={draft.to || undefined} value={draft.from || ''} onChange={update} /></label>
      <label>Hasta<input type="date" name="to" min={draft.from || undefined} value={draft.to || ''} onChange={update} /></label>
      <label>Concepto
        <select name="conceptId" value={draft.conceptId || ''} onChange={update} disabled={resource.loading}>
          <option value="">Todos los conceptos</option>
          {report?.availableConcepts?.map(item => <option key={item.id} value={item.id}>{item.code} · {item.name}</option>)}
        </select>
      </label>
      <button className="button button-primary" disabled={resource.loading}>Consultar reporte</button>
      <button type="button" className="button button-outline" onClick={clear}>Limpiar filtros</button>
    </form>
    <p className="content-note">El periodo se calcula en hora de Perú. El saldo pendiente corresponde a las obligaciones emitidas en ese intervalo.</p>
    <Resource resource={resource}>
      <Metrics data={report} />
      <p>La recaudación se calcula por fecha de confirmación del pago. El registro de una orden por sí solo no genera ingresos.</p>
      {detailed ? <>
        <PaymentFunnel data={report?.funnel} />
        <a className="button button-outline" href={municipalUrl('/admin/reports/revenue.csv?' + params)} download>Descargar reporte CSV</a>
        <Table caption="Recaudación por concepto" headers={['Código', 'Concepto', 'Confirmado', 'Pendiente']}
          rows={(report?.perConcept || []).map(row => ({
            id: row.code, cells: [row.code, row.name, money(row.confirmed), money(row.pending)],
          }))} />
        <UsageReport filters={filters} />
      </> : <>
        <Table caption="Órdenes por estado" headers={['Estado', 'Cantidad']}
          rows={(report?.ordersByStatus || []).map(row => ({ id: row.status, cells: [<Status value={row.status} />, row.count] }))} />
        <Table caption="Trámites por estado" headers={['Estado', 'Cantidad']}
          rows={(report?.caseCounts || []).map(row => ({ id: row.status, cells: [<Status value={row.status} />, row.count] }))} />
      </>}
    </Resource>
  </>;
}
function Table({
  caption,
  headers,
  rows
}) {
  return rows.length ? <div className="municipal-table" tabIndex={0} role="region" aria-label={caption}><table><caption>{caption}</caption><thead><tr>{headers.map(header => <th key={header} scope="col">{header}</th>)}</tr></thead><tbody>{rows.map(row => <tr key={row.id}>{row.cells.map((cell, index) => <td key={index}>{cell}</td>)}</tr>)}</tbody></table></div> : <p className="municipal-empty">No hay registros: {caption.toLowerCase()}.</p>;
}
const emptyConcept = {
  code: '',
  name: '',
  type: 'IMPUESTO',
  category: '',
  authority: '',
  scope: 'SEGUN_NORMA',
  legalBasis: '',
  sourceUrl: '',
  validFrom: '',
  validUntil: '',
  partialAllowed: false,
  payOnline: true
};
function Concepts({
  allowed,
  actorId
}) {
  const resource = useMunicipalResource('/admin/concepts');
  const mutation = useMutation(resource);
  const [editing, setEditing] = useState(null);
  const [formVersion, setFormVersion] = useState(0);
  const [reason, setReason] = useState('');
  return <><p>Un usuario crea y envía el borrador; otro usuario lo aprueba. La aprobación verifica la vigencia y la separación de responsabilidades.</p>{mutation.feedback}<Resource resource={resource}><Table caption="Catálogo administrativo" headers={['Código / nombre', 'Tipo / ámbito', 'Norma / vigencia', 'Estado', 'Acciones']} rows={(resource.data || []).map(item => ({
        id: item.id,
        cells: [<>{item.code}<br />{item.name}</>, <>{item.type}<br />{item.scope}</>, <>{legalReference(item.legalBasis)}<br />{date(item.validFrom)} — {date(item.validUntil)}</>, <Status value={item.status} />, <div className="municipal-actions">{allowed('conceptos.editar') && <button disabled={mutation.busy} className="button button-outline" onClick={() => {
            setEditing(item);
            setFormVersion(value => value + 1);
          }}>Editar</button>}{allowed('conceptos.editar') && item.status === 'BORRADOR' && <button disabled={mutation.busy} className="button button-outline" onClick={() => mutation.run(`/admin/concepts/${encodeURIComponent(item.id)}/submit`, {})}>Enviar a aprobación</button>}{allowed('conceptos.aprobar') && item.status === 'PENDIENTE_APROBACION' && (String(item.createdBy) === String(actorId) ? <p>Debe aprobar otro usuario.</p> : <button disabled={mutation.busy || !reason.trim()} className="button button-primary" onClick={() => mutation.run(`/admin/concepts/${encodeURIComponent(item.id)}/approve`, {
            reason: reason.trim()
          })}>Aprobar concepto</button>)}</div>]
      }))} /></Resource>{allowed('conceptos.aprobar') && <label>Justificación para aprobar (obligatoria)<input value={reason} onChange={event => setReason(event.target.value)} maxLength={1000} disabled={mutation.busy} /></label>}{allowed('conceptos.editar') && <form className="municipal-form" key={formVersion} onSubmit={async event => {
      event.preventDefault();
      const values = Object.fromEntries(new FormData(event.currentTarget));
      const body = {
        ...values,
        partialAllowed: false,
        payOnline: values.payOnline === 'on',
        validUntil: values.validUntil || null
      };
      if (await mutation.run(`/admin/concepts${editing ? `/${encodeURIComponent(editing.id)}` : ''}`, body, editing ? 'PATCH' : 'POST')) {
        setEditing(null);
        setFormVersion(value => value + 1);
      }
    }}><h2>{editing ? 'Editar concepto' : 'Crear borrador'}</h2><fieldset disabled={mutation.busy}><legend>Datos del concepto · pago completo</legend>{[['code', 'Código'], ['name', 'Nombre'], ['category', 'Categoría'], ['authority', 'Autoridad competente'], ['legalBasis', 'Fundamento normativo']].map(([name, label]) => <label key={name}>{label}<input name={name} defaultValue={(editing || emptyConcept)[name]} required maxLength={({ code: 40, name: 180, category: 80, authority: 180, legalBasis: 1000 })[name]} /></label>)}<label>Tipo<select name="type" defaultValue={(editing || emptyConcept).type}>{['IMPUESTO', 'ARBITRIO', 'DERECHO_TUPA', 'SERVICIO', 'MULTA', 'OTRO'].map(value => <option key={value}>{value}</option>)}</select></label><label>Ámbito<select name="scope" defaultValue={(editing || emptyConcept).scope}>{['SEGUN_NORMA', 'DISTRITAL', 'PROVINCIAL'].map(value => <option key={value}>{value}</option>)}</select></label><label>URL de fuente (opcional)<input name="sourceUrl" type="url" defaultValue={editing?.sourceUrl || ''} maxLength={500} /></label><label>Vigente desde<input type="date" name="validFrom" required defaultValue={editing?.validFrom?.slice(0, 10) || ''} /></label><label>Vigente hasta (opcional)<input type="date" name="validUntil" defaultValue={editing?.validUntil?.slice(0, 10) || ''} /></label><label className="municipal-check"><input name="payOnline" type="checkbox" defaultChecked={(editing || emptyConcept).payOnline} />Pago en línea habilitado</label><label>Motivo del cambio<textarea name="reason" required minLength={5} maxLength={1000} /></label><div className="municipal-actions"><button className="button button-primary">Guardar borrador</button>{editing && <button type="button" className="button button-outline" onClick={() => {
            setEditing(null);
            setFormVersion(value => value + 1);
          }}>Cancelar edición</button>}</div></fieldset></form>}</>;
}
function Obligations({
  allowed
}) {
  const resource = useMunicipalList('/admin/obligations');
  return <><ListFilters list={resource} statuses={['PENDING','OVERDUE','PARTIAL','PAID','CANCELLED']} year /><Resource resource={resource}><Table caption="Obligaciones registradas" headers={['Contribuyente', 'Concepto / periodo', 'Total / saldo', 'Vencimiento', 'Estado / norma']} rows={(resource.data || []).map(item => ({
        id: item.id,
        cells: [item.taxpayerName, <>{item.conceptName}<br />{item.period}</>, <>{money(item.total)}<br />Saldo: {money(item.balance)}</>, date(item.dueDate), <><Status value={item.status} /><p>{legalReference(item.legalBasis)}</p></>]
      }))} /></Resource><ListPagination list={resource} />{allowed('obligaciones.cargar') && <ObligationRegistration resource={resource} />}</>;
}
function Transactions({
  allowed
}) {
  const orders = useMunicipalList('/admin/transactions');
  const payments = useMunicipalList('/admin/payments');
  const mutation = useMutation(payments);
  return <>{mutation.feedback}<h2>Órdenes</h2><ListFilters list={orders} statuses={['PENDING','PAID','FAILED','EXPIRED','CANCELLED']} dates /><Resource resource={orders}><Table caption="Órdenes y estados" headers={['Orden', 'Importe', 'Estado', 'Creación']} rows={(orders.data || []).map(item => ({
        id: item.id,
        cells: [item.id, money(item.total), <><Status value={item.paymentStatus==='REFUNDED'?'REFUNDED':item.status} />{item.status==='PENDING' && <p>Vencimiento {date(item.expiresAt)} · Tesorería · Revisión automática cada 10 min. Verifica en la pasarela antes de liberar saldos.</p>}</>, date(item.createdAt)]
      }))} /></Resource><ListPagination list={orders} /><h2>Pagos</h2><ListFilters list={payments} statuses={['CONFIRMED','REFUNDED']} dates /><Resource resource={payments}><Table caption="Pagos registrados" headers={['Pago / método', 'Importe', 'Estado', 'Conciliación', 'Acciones']} rows={(payments.data || []).map(item => ({
        id: item.id,
        cells: [<>{item.id}<br />{paymentMethods[item.paymentMethod] || paymentMethods.LOCAL}{item.paymentSource === 'ACADEMIC_SEED' && <small> · Historial inicial</small>}</>, money(item.amount), <Status value={item.status} />, item.reconciled ? 'Conciliado' : 'Pendiente', allowed('pagos.devolver') && item.status === 'CONFIRMED' ? <form className="municipal-form" onSubmit={async event => {
          event.preventDefault();
          const values = Object.fromEntries(new FormData(event.currentTarget));
          if (await mutation.run(`/admin/payments/${encodeURIComponent(item.id)}/${item.paymentSource === 'SANDBOX' ? 'verify-refund' : 'refund'}`, {
            reason: values.reason.trim()
          })) {orders.refresh();payments.refresh();}
        }}>{item.paymentSource === 'SANDBOX' && <p>Verifica una devolución total ya realizada en la pasarela. Esta consulta no envía dinero.</p>}<label>Motivo de devolución<input name="reason" required minLength={5} maxLength={1000} disabled={mutation.busy} /></label><label className="municipal-check"><input type="checkbox" required disabled={mutation.busy} />Confirmo la devolución y restitución de los saldos correspondientes</label><button disabled={mutation.busy} className="button button-danger">{item.paymentSource === 'SANDBOX' ? 'Verificar y registrar devolución' : 'Confirmar devolución'}</button></form> : 'Sin acciones disponibles']
      }))} /></Resource><ListPagination list={payments} />{allowed('pagos.conciliar') && <StatementReview payments={payments} />}</>;
}
const transitions = {
  PRESENTADO: ['EN_REVISION'],
  EN_REVISION: ['OBSERVADO', 'APROBADO', 'DENEGADO'],
  OBSERVADO: [],
  SUBSANACION: ['EN_REVISION'],
  APROBADO: ['CERRADO'],
  DENEGADO: ['CERRADO'],
  CERRADO: []
};
function Cases() {
  const resource = useMunicipalList('/admin/cases');
  const mutation = useMutation(resource);
  return <>{mutation.feedback}<ListFilters list={resource} statuses={['PRESENTADO','EN_REVISION','OBSERVADO','SUBSANACION','APROBADO','DENEGADO','CERRADO']} dates /><p>Cada cambio conserva su responsable, fecha y comentario. La subsanación de observaciones corresponde al propietario.</p><Resource resource={resource}>{resource.data?.length ? resource.data.map(item => <article className="municipal-card" key={item.id}><h2>{item.number} · {item.procedureName}</h2><Status value={item.status} /><p>{item.subject}</p><p>{item.detail}</p><Timeline events={item.events} /><CaseAttachments caseId={item.id} admin />{!!transitions[item.status]?.length && <form className="municipal-form" onSubmit={event => {
          event.preventDefault();
          const values = Object.fromEntries(new FormData(event.currentTarget));
          mutation.run(`/admin/cases/${encodeURIComponent(item.id)}/status`, {
            status: values.status,
            comment: values.comment.trim()
          }, 'PATCH');
        }}><fieldset disabled={mutation.busy}><legend>Cambiar estado con trazabilidad</legend><label>Nuevo estado<select name="status" required>{transitions[item.status].map(status => <option key={status}>{status}</option>)}</select></label><label>Comentario<textarea name="comment" required minLength={3} maxLength={5000} /></label><button className="button button-primary">Registrar cambio</button></fieldset></form>}</article>) : <p>No hay expedientes registrados.</p>}</Resource><ListPagination list={resource} /></>;
}
