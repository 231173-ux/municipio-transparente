import { useId } from 'react';
const labels = { PAYABLE:'Por pagar', PENDING:'Pendiente', PARTIAL:'Pago parcial', PAID:'Pagada', OVERDUE:'Vencida', CANCELLED:'Anulada', CONFIRMED:'Confirmado', REFUNDED:'Devuelto', FAILED:'Rechazada', EXPIRED:'Expirada', PRESENTADO:'Presentado', EN_REVISION:'En revisión', OBSERVADO:'Observado', SUBSANACION:'En subsanación', APROBADO:'Aprobado', DENEGADO:'Denegado', CERRADO:'Cerrado' };
export function ListFilters({ list, statuses=[], year=false, dates=false, searchPlaceholder, extraFilters=[] }) {
  const id=useId();
  const placeholder=searchPlaceholder || (list.path?.includes('cases')?'Número de expediente o asunto':list.path?.includes('payments')||list.path?.includes('transactions')||list.path?.includes('payment-orders')?'Número de orden o pago':'Concepto, periodo o referencia');
  return <form className="municipal-filters" key={JSON.stringify(list.filters)} aria-label={list.path?.includes('payment-orders')?'Filtrar órdenes':list.path?.includes('payments')?'Filtrar pagos':'Filtros de consulta'} onSubmit={event=>{event.preventDefault();list.apply(Object.fromEntries(new FormData(event.currentTarget)));}}>
    <div className="filter-field filter-search"><label htmlFor={`${id}-q`}>Buscar</label><input id={`${id}-q`} type="search" name="q" maxLength={100} defaultValue={list.filters.q||''} placeholder={placeholder} /></div>
    {extraFilters.map(field=><div className="filter-field" key={field.name}><label htmlFor={`${id}-${field.name}`}>{field.label}</label><select id={`${id}-${field.name}`} name={field.name} defaultValue={list.filters[field.name]||''}><option value="">{field.empty||'Todas las opciones'}</option>{field.options.map(option=><option key={option.value} value={option.value}>{option.label}</option>)}</select></div>)}
    {!!statuses.length&&<div className="filter-field"><label htmlFor={`${id}-status`}>Estado</label><select id={`${id}-status`} name="status" defaultValue={list.filters.status||''}><option value="">Todos los estados</option>{statuses.map(value=><option key={value} value={value}>{labels[value]||value}</option>)}</select></div>}
    {year&&<div className="filter-field"><label htmlFor={`${id}-year`}>Año</label><input id={`${id}-year`} name="year" type="number" min={1900} max={2100} defaultValue={list.filters.year||''} placeholder="Todos" /></div>}
    {dates&&[['from','Desde'],['to','Hasta']].map(([name,label])=><div className="filter-field" key={name}><label htmlFor={`${id}-${name}`}>{label}</label><input id={`${id}-${name}`} type="date" name={name} defaultValue={list.filters[name]||''} /></div>)}
    <div className="filter-actions"><button className="button button-primary" disabled={list.loading}>Aplicar filtros</button><button type="button" className="button button-outline" onClick={list.clear}>Limpiar filtros</button></div>
  </form>;
}
export function ListPagination({ list }) {
  if(list.error)return null;
  const count=list.data?.length||0;
  if(!list.loading && list.offset===0 && !list.pagination?.hasMore)return null;
  return <nav className="municipal-pagination" aria-label="Paginación de resultados"><span aria-live="polite">{list.loading?'Consultando…':count?`Registros ${list.offset+1}–${list.offset+count}`:'Sin resultados'}</span><button className="button button-outline" disabled={list.loading||list.offset===0} onClick={list.previous}>Anterior</button><button className="button button-outline" disabled={list.loading||!list.pagination?.hasMore} onClick={list.next}>Siguiente</button></nav>;
}
