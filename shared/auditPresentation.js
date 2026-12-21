import { accountRoleLabels } from './accounts.js';

export const auditActions = {
  SESION_INICIADA: 'Inicio de sesión', SESION_REVOCADA: 'Revocación de sesión',
  EXTRACTO_COTEJADO: 'Revisión del extracto', EXTRACTO_CONCILIADO: 'Conciliación de extracto',
  CODIGO_REVOCADO: 'Revocación de código personal',
  ACCESO_EMITIDO: 'Emisión de código de acceso', ACCESO_RESTABLECIDO: 'Activación de credenciales',
  CUENTA_CREADA: 'Creación de cuenta', CUENTA_ACTUALIZADA: 'Actualización de cuenta',
  PERFIL_ACTUALIZADO: 'Actualización de perfil', CLAVE_CAMBIADA: 'Cambio de contraseña', CLAVE_RECHAZADA: 'Cambio de contraseña rechazado',
  VINCULO_VERIFICADO: 'Verificación de titularidad', VINCULO_REVOCADO: 'Revocación de titularidad',
  CONCEPT_CREATED: 'Creación de concepto', CONCEPT_UPDATED: 'Actualización de concepto', CONCEPT_SUBMITTED: 'Concepto enviado a aprobación', CONCEPT_APPROVED: 'Aprobación de concepto',
  OBLIGATIONS_IMPORTED: 'Registro de obligaciones', ORDER_CREATED: 'Generación de orden', ORDER_EXPIRED: 'Vencimiento de orden',
  PAYMENT_CONFIRMED: 'Confirmación de pago', PAYMENT_FAILED: 'Pago rechazado', PAYMENT_REFUNDED: 'Devolución de pago', SIMULATION_RECONCILED: 'Conciliación de operaciones',
  CASE_CREATED: 'Presentación de solicitud', CASE_STATUS_CHANGED: 'Cambio de estado de expediente',
  ATTACHMENT_UPLOADED: 'Carga de adjunto', ATTACHMENT_DOWNLOADED: 'Descarga de adjunto',
  PUBLICACION_CREADA: 'Creación de borrador', PUBLICACION_EDITADA: 'Edición de publicación', PUBLICACION_ENVIADA: 'Publicación enviada a revisión',
  PUBLICACION_APROBADA: 'Aprobación de publicación', PUBLICACION_RETIRADA: 'Retiro de publicación', PUBLICACION_ARCHIVADA: 'Archivo de publicación',
};
export const auditResources = { usuarios: 'Cuentas y accesos', concepto: 'Conceptos de cobro', obligaciones: 'Obligaciones', orden: 'Órdenes de pago', pago: 'Pagos', conciliacion: 'Conciliación', expediente: 'Trámites', expediente_archivo: 'Adjuntos', presupuestos: 'Presupuesto', obras: 'Obras y proyectos', contrataciones: 'Contrataciones', documentos: 'Documentos' };
const states = { PRESENTADO:'Presentado', EN_REVISION:'En revisión', OBSERVADO:'Observado', SUBSANACION:'En subsanación', APROBADO:'Aprobado', DENEGADO:'Denegado', CERRADO:'Cerrado', BORRADOR:'Borrador', PUBLICADO:'Publicado', ARCHIVADO:'Archivado', PENDIENTE_APROBACION:'Pendiente de aprobación', VIGENTE:'Vigente' };
const fields = { displayName:'nombre mostrado', email:'correo electrónico', phone:'teléfono' };
const normalize = text => String(text || '').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
export const auditLabel = value => String(value || 'Sin especificar').replaceAll('_',' ').toLocaleLowerCase('es-PE').replace(/^./u,letter=>letter.toLocaleUpperCase('es-PE'));
export function matchingAuditCodes(query, labels=auditActions) {
  const search=normalize(query).trim();
  return search ? Object.keys(labels).filter(code=>normalize(labels[code]).includes(search)) : [];
}
const roles = values => (values || []).map(value=>accountRoleLabels[value] || auditLabel(value)).join(', ');
const amount = value => Number.isSafeInteger(value) ? new Intl.NumberFormat('es-PE',{style:'currency',currency:'PEN'}).format(value/100) : null;
const state = value => states[value] || auditLabel(value);

export function presentAudit(item) {
  const info=item.summary && typeof item.summary==='object' ? item.summary : {};
  const details=[];
  const put=value=>{if(value)details.push(value);};
  switch(item.action) {
    case 'SESION_INICIADA': put('Acceso autorizado con credenciales verificadas.'); break;
    case 'SESION_REVOCADA': put('Se cerró una sesión de la cuenta.'); break;
    case 'CUENTA_CREADA': put(`Cuenta registrada${info.roles||info.rol?` con el perfil ${roles(info.roles || [info.rol])}`:''}.`); break;
    case 'CUENTA_ACTUALIZADA':
      if(info.before?.roles&&info.after?.roles&&roles(info.before.roles)!==roles(info.after.roles))put(`Roles: ${roles(info.before.roles)} → ${roles(info.after.roles)}.`);
      if(typeof info.after?.active==='boolean')put(`Cuenta ${info.after.active?'activa':'inhabilitada'}.`);
      break;
    case 'PERFIL_ACTUALIZADO': put(`Datos actualizados: ${(info.fields||[]).map(value=>fields[value]||auditLabel(value)).join(', ') || 'perfil de la cuenta'}.`); break;
    case 'CODIGO_REVOCADO': put('El código de acceso se anuló antes del vencimiento.'); break;
    case 'ACCESO_EMITIDO': put('Identidad verificada presencialmente. Código de un solo uso emitido.'); break;
    case 'ACCESO_RESTABLECIDO': put('Contraseña registrada y sesiones anteriores cerradas.'); break;
    case 'CLAVE_CAMBIADA': put('Contraseña actualizada y sesiones anteriores cerradas.'); break;
    case 'CLAVE_RECHAZADA': put('La contraseña actual no coincidió; no se realizó el cambio.'); break;
    case 'VINCULO_VERIFICADO': put('Se habilitó la consulta de obligaciones mediante titularidad verificada.'); break;
    case 'VINCULO_REVOCADO': put('Se retiró la autorización de consulta del contribuyente.'); break;
    case 'OBLIGATIONS_IMPORTED': put(`${info.count || 0} ${info.count===1?'obligación registrada':'obligaciones registradas'}.`); break;
    case 'ORDER_CREATED': put(amount(info.total)?`Orden generada por ${amount(info.total)}.`:'Orden de pago generada.'); break;
    case 'ORDER_EXPIRED': put('La orden venció y se liberaron las obligaciones reservadas.'); break;
    case 'PAYMENT_CONFIRMED': put(amount(info.amount)?`Pago registrado por ${amount(info.amount)}.`:'Pago registrado.'); break;
    case 'PAYMENT_FAILED': put('La operación fue rechazada; los saldos no fueron abonados.'); break;
    case 'PAYMENT_REFUNDED': put(amount(info.amount)?`Devolución registrada por ${amount(info.amount)}.`:'Devolución registrada.'); break;
    case 'EXTRACTO_COTEJADO': put((info.count || 0)+' operaciones revisadas. Diferencias: '+(info.differences?.length || 0)+'.'); break;
    case 'EXTRACTO_CONCILIADO':
    case 'SIMULATION_RECONCILED': put(`${info.count || 0} operaciones conciliadas${amount(info.amount)?` por ${amount(info.amount)}`:''}.`); break;
    case 'CASE_CREATED': put(info.anonymous?'Solicitud pública recibida sin cuenta.':'Solicitud presentada por el titular.'); break;
    case 'CASE_STATUS_CHANGED': put(`${state(info.from)} → ${state(info.to)}.`); break;
    case 'ATTACHMENT_UPLOADED': case 'ATTACHMENT_DOWNLOADED': put(info.name?`Archivo: ${info.name}.`:'Documento del expediente.'); break;
    default:
      if(info.status||info.estado)put(`Estado: ${state(info.status||info.estado)}.`);
      if(info.version)put(`Versión ${info.version}.`);
  }
  const rejected=['CLAVE_RECHAZADA','PAYMENT_FAILED'].includes(item.action)||['FAILED','INVALID_CURRENT_PASSWORD'].includes(info.result);
  return { action:auditActions[item.action]||auditLabel(item.action), resource:auditResources[item.resource]||auditLabel(item.resource), result:rejected?'No completado':'Registrado', tone:rejected?'warning':'success', details:details.length?details:['La actividad quedó registrada en la bitácora.'] };
}
