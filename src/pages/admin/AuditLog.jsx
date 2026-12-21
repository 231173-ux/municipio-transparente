import { auditActions,auditLabel,presentAudit } from '../../../shared/auditPresentation.js';
import { useMunicipalList } from '../../services/municipal';
import { Resource } from '../../components/MunicipalUI';
import { ListFilters,ListPagination } from '../../components/ListControls';

function AuditDate({value}) {
  const date=new Date(value);
  if(!value||Number.isNaN(date.getTime()))return <span>Fecha no disponible</span>;
  return <time dateTime={date.toISOString()} className="audit-date"><strong>{date.toLocaleDateString('es-PE',{timeZone:'America/Lima',day:'2-digit',month:'short',year:'numeric'})}</strong><span>{date.toLocaleTimeString('es-PE',{timeZone:'America/Lima',hour:'2-digit',minute:'2-digit',second:'2-digit'})}</span></time>;
}
function AuditEntry({item}) {
  const view=presentAudit(item);
  const actor=typeof item.actor==='object'?item.actor?.usuario||item.actor?.username:item.actor;
  return <tr>
    <td><AuditDate value={item.createdAt} /></td>
    <td><span className="audit-actor">{actor||(item.summary?.anonymous?'Solicitud pública':'Sistema')}</span></td>
    <td><strong className="audit-action">{view.action}</strong><span className="audit-resource">{view.resource}</span><span className={`audit-result audit-result-${view.tone}`}>{view.result}</span></td>
    <td><div className="audit-description">{view.details.map((text,index)=><p key={index}>{text}</p>)}</div>
      {item.reason&&<p className="audit-reason"><strong>Motivo:</strong> {item.reason}</p>}
      <details className="audit-details"><summary>Ver identificadores</summary><dl>
        <dt>Actividad</dt><dd>{auditActions[item.action]||auditLabel(item.action)}</dd>
        <dt>Registro</dt><dd>{item.resourceId||'Operación general'}</dd>
        <dt>Operación</dt><dd>{item.id}</dd>
        {item.requestId&&<><dt>Seguimiento</dt><dd>{item.requestId}</dd></>}
      </dl></details>
    </td>
  </tr>;
}
export default function AuditLog() {
  const resource=useMunicipalList('/admin/audit-logs');
  return <>
    <p className="municipal-intro">Consulta quién realizó cada actividad, cuándo ocurrió y qué cambios quedaron registrados.</p>
    <ListFilters list={resource} dates searchPlaceholder="Usuario, actividad o módulo" extraFilters={[{name:'action',label:'Actividad',empty:'Todas las actividades',options:Object.entries(auditActions).map(([value,label])=>({value,label}))}]} />
    <Resource resource={resource}>{resource.data?.length?<div className="municipal-table audit-table" tabIndex={0} role="region" aria-label="Bitácora de operaciones">
      <table><caption>Historial de actividades <span>Fechas en hora de Perú</span></caption><colgroup><col className="audit-col-date"/><col className="audit-col-user"/><col className="audit-col-action"/><col className="audit-col-detail"/></colgroup>
        <thead><tr><th scope="col">Fecha y hora</th><th scope="col">Usuario</th><th scope="col">Actividad</th><th scope="col">Detalle</th></tr></thead>
        <tbody>{resource.data.map(item=><AuditEntry key={item.id} item={item}/>)}</tbody>
      </table>
    </div>:<div className="municipal-empty"><h2>No se encontraron actividades</h2><p>Prueba con otro usuario, actividad o intervalo de fechas.</p></div>}</Resource>
    <ListPagination list={resource}/>
  </>;
}
