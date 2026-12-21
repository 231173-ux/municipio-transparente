// Genera el contrato de los endpoints implementados, sin credenciales ni datos de BD.
import { mkdir, writeFile } from 'node:fs/promises';
import { events, sections } from '../shared/publicMetrics.js';
import { permisosPorRol } from '../shared/permissions.js';
const string = { type: 'string' }, uuid = { type: 'string', format: 'uuid' };
const object = { type: 'object', additionalProperties: true };
const ref = name => ({ $ref: `#/components/schemas/${name}` });
const fields = (properties, required = Object.keys(properties)) => ({ type: 'object', additionalProperties: false, properties, required });
const list = schema => ({ type: 'array', items: schema });
const envelope = schema => ({ type: 'object', properties: { data: schema }, required: ['data'] });
const paths = {};
const prefix = '/api/v1';
const page = ['limit', 'offset'].map(name => ({ name, in: 'query', required: false, schema: { type: 'integer', minimum: name === 'limit' ? 1 : 0, ...(name === 'limit' ? { maximum: 100, default: 50 } : { maximum: 1000000, default: 0 }) } }));
function operation(method, path, summary, { body, schema = object, public: isPublic = false, permission, paginated = false, status = '200', raw = false, description } = {}) {
  const parameters = [...path.matchAll(/\{(\w+)\}/g)].map(([, name]) => ({ name, in: 'path', required: true, schema: name === 'module' ? { type: 'string', enum: ['presupuestos', 'obras', 'contrataciones', 'documentos'] } : uuid }));
  if (paginated) parameters.push(...page);
  const entry = {
    summary, ...(description ? { description } : {}),
    tags: [path.includes('/public/') ? 'Público' : path.includes('/auth/') ? 'Autenticación' : path.includes('/admin/') ? 'Administración' : 'Ciudadano'],
    security: isPublic ? [] : [{ session: [] }],
    ...(permission ? { 'x-permission': permission } : {}),
    ...(parameters.length ? { parameters } : {}),
    ...(body ? { requestBody: { required: true, content: { 'application/json': { schema: body } } } } : {}),
    responses: {
      [status]: { description: status === '204' ? 'Operación sin contenido' : 'Operación correcta', ...(status === '204' ? {} : { content: { 'application/json': { schema: raw ? schema : envelope(schema) } } }) },
      ...Object.fromEntries(['400', '401', '403', '404', '409', '415', '429', '500'].map(code => [code, { description: ({ 400: 'Validación', 401: 'Sesión requerida', 403: 'Permiso insuficiente', 404: 'No encontrado o fuera de la titularidad', 409: 'Conflicto de estado/idempotencia', 415: 'Content-Type incorrecto', 429: 'Límite de solicitudes', 500: 'Error interno sin secretos' })[code], content: { 'application/json': { schema: ref('Error') } } }]))
    }
  };
  (paths[path] ||= {})[method] = entry;
  return entry;
}
const op = (method, path, summary, options) => operation(method, `${prefix}${path}`, summary, options);
const reason = fields({ reason: { type: 'string', minLength: 5, maxLength: 1000 } });
op('post', '/auth/register', 'Registro académico de ciudadano', { public: true, status: '201', body: fields({ usuario: { type: 'string', pattern: '^[a-zA-Z0-9_.-]{3,60}$' }, clave: { type: 'string', minLength: 8, maxLength: 128, writeOnly: true } }), description: 'Solo si ALLOW_REGISTRATION=true y NODE_ENV no es production. No permite roles elegidos por el cliente.' });
op('post', '/auth/login', 'Iniciar sesión con contraseña', { public: true, body: fields({ usuario: string, clave: { ...string, maxLength: 128, writeOnly: true }, otp: {...string,pattern:'^[0-9]{6}$',writeOnly:true}, portal: {enum:['ciudadano','administracion']} },['usuario','clave']), schema: ref('Session'), description:'portal impide intercambiar roles entre espacios; un rechazo conserva la sesión previa.' });
op('post', '/auth/logout', 'Cerrar sesión', { body: fields({}), status: '204' });
op('get', '/auth/me', 'Consultar sesión actual', { public: true, schema: { anyOf: [ref('Session'), { type: 'null' }] } });
for (const resource of ['budgets', 'works', 'procurements', 'documents']) {
  const entry = op('get', `/public/${resource}`, 'Listar información publicada gratuita', { public: true, schema: list(object) });
  entry.parameters = [
    ...['q', 'year', 'status', 'category'].map(name => ({ name, in: 'query', schema: string })),
    ...['page', 'limit'].map(name => ({ name, in: 'query', schema: { type: 'integer', minimum: 1, ...(name === 'limit' ? { maximum: 100, default: 20 } : { default: 1 }) } }))
  ];
  entry.description = 'Incluye pagination {page, limit, total}. Los estados/categorías usan los valores españoles del módulo actual. No admite nombres de filtros futuros.';
  op('get', `/public/${resource}/{id}`, 'Detalle publicado', { public: true });
  // Los registros existentes también pueden tener IDs numéricos de la versión anterior.
  paths[`${prefix}/public/${resource}/{id}`].get.parameters[0].schema = string;
}
const download = op('get', '/public/documents/{id}/download', 'Descargar documento público gratis', { public: true });
download.parameters[0].schema = string;
download.responses['200'] = { description: 'Archivo, con Content-Disposition attachment', content: { 'application/octet-stream': { schema: { type: 'string', format: 'binary' } } } };
op('get', '/public/service-catalog', 'Catálogo de trámites académicos', { public: true, paginated: true, schema: list(object) });
op('get', '/public/fee-catalog', 'Conceptos académicos vigentes, sin importes oficiales', { public: true, paginated: true, schema: list(object) });
op('post', '/public/metrics', 'Contabilizar una acción pública autorizada', {
  public: true, status: '204', body: fields({
    section: { enum: Object.keys(sections) }, event: { enum: Object.keys(events) }, consent: { const: true },
  }),
});
op('get', '/admin/reports/usage', 'Acciones por sección pública', {
  permission: 'reportes.leer', schema: list(fields({ section: string, event: string, total: { type: 'integer' } })),
}).parameters = ['from','to'].map(name => ({ name, in: 'query', schema: { type: 'string', format: 'date' } }));
op('get', '/public/summary', 'Indicadores agregados sin datos personales', { public: true, schema: ref('Summary') });
op('post', '/public/information-requests', 'Solicitar información sin cuenta ni pago', { public: true, status: '201', body: fields({ subject: { ...string, maxLength: 180 }, detail: { ...string, maxLength: 10000 }, contact: { ...string, maxLength: 500 } }, ['subject', 'detail']), description: 'Respuesta con id, number y trackingToken secreto de un solo acceso. No se envían correos.' });
op('post', '/public/information-requests/{id}/track', 'Consultar estado mediante token secreto', { public: true, body: fields({ trackingToken: { ...string, pattern: '^[a-f0-9]{64}$', writeOnly: true } }), description: 'Devuelve estado y fechas, sin contenido ni contacto.' });
op('get', '/me/profile', 'Perfil básico de la cuenta autenticada');
for (const [path, summary, schema] of [
  ['taxpayers', 'Contribuyentes vinculados mediante verificación', object],
  ['obligations', 'Obligaciones de titularidad verificada', ref('Obligation')],
  ['payment-orders', 'Órdenes propias', ref('Order')],
  ['payments', 'Pagos propios', object],
  ['cases', 'Expedientes propios', object]
]) op('get', `/me/${path}`, summary, { paginated: true, schema: list(schema) });
op('get', '/me/obligations/{id}', 'Detalle de obligación propia', { schema: ref('Obligation') });
const create = op('post', '/payment-orders', 'Generar orden con importes calculados por servidor', { status: '201', schema: ref('Order'), body: fields({ obligationIds: { type: 'array', minItems: 1, maxItems: 50, uniqueItems: true, items: uuid }, paymentChannel: { type: 'string', const: 'DEMO' }, paymentMethod:{enum:['STRIPE','PAYPAL']} },['obligationIds','paymentChannel','paymentMethod']), description: 'Solo ciudadanos. Una orden corresponde a un contribuyente y puede incluir conceptos vigentes con pago en línea habilitado. Misma clave UUID en reintentos; otro contenido produce 409. Total, moneda y origen no se admiten del cliente. Se exige una pasarela habilitada.' });
create.parameters = [{ name: 'Idempotency-Key', in: 'header', required: true, schema: uuid }];
op('get', '/payment-orders/{id}', 'Detalle de orden propia o consultable por pagos.leer', { schema: ref('Order') });
op('get', '/payment-orders/{id}/status', 'Consultar estado persistido de una orden', { schema: ref('Order') });
op('get','/payment-options','Métodos sandbox disponibles y conversión fija',{public:true,description:'No expone claves. Stripe: PEN. PayPal: USD, conversión académica PAYPAL_PEN_PER_USD=3.80, no cotización de mercado.'});
op('get','/payment-orders/{id}/checkout','Cotización o sesión de pasarela propia',{schema:{anyOf:[object,{type:'null'}]},description:'Solo ciudadano titular. null para LOCAL/historial inicial. Incluye provider, amount (centavos), currency, exchangeRate, status y URL de checkout.'});
for(const [action,summary]of[['start','Crear o recuperar checkout sandbox'],['verify','Verificar estado con el proveedor'],['capture','Capturar PayPal aprobado y verificar el resultado']])op('post',`/payment-orders/{id}/${action}`,summary,{body:fields({}),description:'Solo ciudadano titular; JSON vacío. Importe/tasa se fijan en MySQL. HTTP externo fuera de transacciones, lease e idempotencia persistente. Un timeout conserva la reserva; retornar con resultado=exito no acredita el pago por sí mismo. Respuesta data {order,checkout}. Las llamadas repetidas no duplican el abono.'});
const stripeWebhook=op('post','/integrations/payments/stripe/webhook','Evento Stripe firmado sobre bytes originales',{public:true,raw:true,body:object,description:'Stripe test exclusivamente. Firma verificada antes de procesar; el servidor recupera la sesión, valida importe/moneda/referencias y confirma en transacción. Sin credenciales del navegador. Reintentos no duplican aplicaciones ni constancia.'});
stripeWebhook.parameters=[{name:'stripe-signature',in:'header',required:true,schema:string}];
op('get', '/me/payments/{id}/receipt', 'Descargar constancia académica firmada', { raw: true, description: 'JSON firmado directamente, sin envoltorio data. Incluye payload string, SHA-256, firma RSA-PSS y clave pública. Requiere titularidad; lleva el aviso SIMULACIÓN, SIN VALOR OFICIAL.' });
op('get', '/me/cases/{id}', 'Detalle y eventos de expediente propio');
op('post', '/me/cases', 'Presentar expediente gratuito', { status: '201', body: fields({ procedureId: uuid, subject: { ...string, maxLength: 180 }, detail: { ...string, maxLength: 10000 } }) });
op('post', '/me/cases/{id}/subsanar', 'Responder observaciones de un expediente propio', { body: fields({ comment: { ...string, minLength: 1, maxLength: 1500 } }) });
const conceptFields = { code: { ...string, pattern: '^[A-Z][A-Z0-9_-]{0,39}$' }, name: { ...string, maxLength: 180 }, type: { ...string, enum: ['IMPUESTO', 'ARBITRIO', 'DERECHO_TUPA', 'SERVICIO', 'MULTA', 'OTRO'] }, category: { ...string, maxLength: 80 }, authority: { ...string, maxLength: 180 }, scope: { ...string, enum: ['DISTRITAL', 'PROVINCIAL', 'SEGUN_NORMA'] }, legalBasis: { ...string, maxLength: 1000 }, sourceUrl: { type: ['string', 'null'], format: 'uri' }, validFrom: { ...string, format: 'date' }, validUntil: { type: ['string', 'null'], format: 'date' }, partialAllowed: { type: 'boolean' }, payOnline: { type: 'boolean' }, reason: reason.properties.reason };
const conceptBody = fields(conceptFields, Object.keys(conceptFields).filter(k => !['sourceUrl', 'validUntil'].includes(k)));
op('get', '/admin/dashboard', 'Resumen financiero y distribución de estados', { permission: 'reportes.leer', schema: object });
for (const [path, permission] of [['taxpayers', 'obligaciones.leer'], ['concepts', 'conceptos.leer'], ['obligations', 'obligaciones.leer'], ['payments', 'pagos.leer'], ['transactions', 'pagos.leer'], ['cases', 'tramites.gestionar'], ['audit-logs', 'auditoria.leer']]) op('get', `/admin/${path}`, `Listar ${path}`, { permission, paginated: true, schema: list(object) });
op('post', '/admin/concepts', 'Crear concepto académico en borrador', { status: '201', permission: 'conceptos.editar', body: conceptBody });
op('patch', '/admin/concepts/{id}', 'Crear nueva versión de concepto y devolver a borrador', { permission: 'conceptos.editar', body: conceptBody });
op('post', '/admin/concepts/{id}/submit', 'Enviar concepto a aprobación', { permission: 'conceptos.editar', body: fields({}) });
op('post', '/admin/concepts/{id}/approve', 'Aprobar concepto creado por otra cuenta', { permission: 'conceptos.aprobar', body: reason });
op('post', '/admin/obligations/import', 'Importar obligaciones ficticias precalculadas atómicamente', { permission: 'obligaciones.cargar', status: '201', body: fields({ reason: reason.properties.reason, rows: { type: 'array', minItems: 1, maxItems: 100, items: fields({ taxpayerId: uuid, conceptId: uuid, period: { ...string, maxLength: 30 }, principal: { type: 'integer', minimum: 1, maximum: 1000000000, description: 'Céntimos de PEN' }, dueDate: { ...string, format: 'date' }, reference: { ...string, maxLength: 80 } }) } }) });
op('post','/admin/payments/{id}/verify-refund','Registrar una devolución total ya realizada y verificada en la pasarela',{permission:'pagos.devolver',body:reason});
op('post', '/admin/payments/{id}/refund', 'Devolver una vez sin borrar el pago', { permission: 'pagos.devolver', body: reason });
op('post', '/admin/reconciliations/run', 'Conciliación SIMULADA de hasta 100 pagos', { permission: 'pagos.conciliar', body: reason, description: 'No compara con un banco. Se bloquea en producción.' });
op('patch', '/admin/cases/{id}/status', 'Transición trazable de expediente', { permission: 'tramites.gestionar', body: fields({ status: { ...string, enum: ['EN_REVISION', 'OBSERVADO', 'APROBADO', 'DENEGADO', 'CERRADO'] }, comment: { ...string, maxLength: 1500 } }) });
op('get', '/admin/reports/revenue', 'Reporte de recaudación agregada por concepto', { permission: 'reportes.leer', description: 'Filtros from/to inclusivos por día de Perú y conceptId. Saldos actuales del conjunto de obligaciones emitidas en el intervalo; pagos filtrados por fecha de confirmación. El campo funnel usa la fecha de creación de la orden en línea y excluye el historial inicial.' });
const csv = op('get', '/admin/reports/revenue.csv', 'Descargar reporte CSV académico', { permission: 'reportes.leer' });
csv.responses['200'] = { description: 'CSV UTF-8 con BOM e importes en céntimos de PEN', content: { 'text/csv': { schema: string } } };

// Se conserva la API editorial anterior para no romper los cuatro módulos existentes.
for (const [method, suffix, summary, permission, body] of [
  ['get', '', 'Listar publicaciones administrativas', 'transparencia.leer'],
  ['post', '', 'Crear borrador del módulo', 'transparencia.editar', object],
  ['put', '/{id}', 'Guardar nueva versión en borrador', 'transparencia.editar', object],
  ['delete', '/{id}', 'Archivar publicación conservando historial', 'transparencia.editar'],
  ['post', '/{id}/revision', 'Enviar borrador a revisión', 'transparencia.editar', fields({})],
  ['patch', '/{id}/publicacion', 'Publicar revisión por otra cuenta o retirar publicación', 'transparencia.publicar', fields({ publicado: { type: 'boolean' } })]
]) {
  const entry = operation(method, `/api/admin/{module}${suffix}`, summary, { permission, body, ...(method === 'delete' ? { status: '204' } : method === 'post' && !suffix ? { status: '201' } : {}) });
  for (const p of entry.parameters) if (p.name === 'id') p.schema = string;
}
// Colecciones compatibles con el cliente de transparencia.
operation('get','/api/{module}','Colección pública completa de registros publicados',{public:true,schema:list(object)});
op('post','/access/activate','Elegir contraseña con un código de un solo uso',{
  public:true,body:fields({code:{...string,pattern:'^[0-9a-f]{48}$',writeOnly:true},newPassword:{...string,minLength:12,maxLength:128,writeOnly:true}}),
});
op('post','/admin/accounts/{id}/recovery','Emitir un código tras verificar al titular',{
  permission:'cuentas.gestionar',body:fields({verified:{const:true},channel:{const:'IN_PERSON'},reason:{...string,pattern:'^[A-Za-z][A-Za-z0-9_-]{4,59}$'}}),
});
op('post','/admin/accounts/{id}/recovery/revoke','Revocar código vigente antes de su uso',{
  permission:'cuentas.gestionar',body:fields({reason:{...string,minLength:5,maxLength:500}}),
});
op('post','/admin/reconciliations/statement','Comparar extracto y aplicar solo lotes sin diferencias',{
  permission:'pagos.conciliar',body:fields({statement:{...string,maxLength:32000},apply:{type:'boolean'},reason:{...string,minLength:5,maxLength:1000}},['statement']),
  schema:fields({applied:{type:'boolean'},matches:{type:'boolean'},total:{type:'integer'},settlement:list(object),results:list(object)}),
});
op('post','/integrations/payments/paypal/webhook','Avisos de PayPal verificados por el proveedor',{public:true,body:object});
// Identidad, titularidad y adjuntos privados.
const roleCodes={type:'array',minItems:1,uniqueItems:true,items:{type:'string',enum:Object.keys(permisosPorRol)}};
const accountReason={type:'string',minLength:3,maxLength:1000};
op('get','/me/profile','Perfil privado con contactos cifrados');
op('patch','/me/profile','Actualizar nombre y contactos propios',{body:fields({displayName:{...string,maxLength:120},email:{...string,maxLength:254},phone:{...string,maxLength:30}},[]),description:'Al menos un campo. Los contactos se cifran con AES-GCM y no se incluyen en auditoría.'});
op('post','/me/security/password','Cambiar contraseña verificando la actual',{body:fields({currentPassword:{...string,writeOnly:true,maxLength:128},newPassword:{...string,writeOnly:true,minLength:12,maxLength:128}}),description:'Nueva contraseña con mayúscula, minúscula, número y símbolo; revoca todas las sesiones. Cinco fallos de contraseña actual activan espera de 15 minutos.'});
op('get','/me/security/sessions','Sesiones propias con identificadores opacos',{schema:list(object)});
const revoke=op('post','/me/security/sessions/{id}/revoke','Revocar una sesión propia',{body:fields({})});
revoke.parameters[0].schema={type:'string',pattern:'^[a-f0-9]{64}$'};
op('get','/admin/accounts','Buscar cuentas sin contraseñas ni tokens',{permission:'cuentas.gestionar',paginated:true,schema:list(object)}).parameters.push({name:'q',in:'query',schema:{...string,maxLength:60}});
op('post','/admin/accounts','Crear cuenta con roles autorizados',{permission:'cuentas.gestionar',status:'201',body:fields({username:{...string,pattern:'^[a-zA-Z0-9_.-]{3,60}$'},password:{...string,minLength:12,maxLength:128,writeOnly:true},roles:roleCodes,reason:accountReason},['username','roles','reason'])});
op('patch','/admin/accounts/{id}','Cambiar roles/estado y revocar sesiones',{permission:'cuentas.gestionar',body:fields({roles:roleCodes,active:{type:'boolean'},reason:accountReason},['reason']),description:'Requiere roles o active. Impide auto-inhabilitación, cambiar roles propios y retirar el último administrador activo; no elimina cuentas.'});
op('get','/admin/roles','Roles asignables',{permission:'cuentas.gestionar',schema:list(object)});
op('get','/admin/account-taxpayers','Referencias autorizadas para verificar titularidad',{permission:'cuentas.gestionar',paginated:true,schema:list(object)});
op('get','/admin/accounts/{id}/taxpayer-links','Vínculos vigentes y verificador',{permission:'cuentas.gestionar',schema:list(object)});
op('post','/admin/accounts/{id}/taxpayer-links','Registrar vínculo verificado por personal autorizado',{permission:'cuentas.gestionar',status:'201',body:fields({taxpayerId:uuid,reason:accountReason})});
op('post','/admin/accounts/{id}/taxpayer-links/{taxpayerId}/revoke','Revocar vínculo conservando auditoría',{permission:'cuentas.gestionar',body:fields({reason:accountReason})});
for(const scope of ['me','admin']){
  const permission=scope==='admin'?'tramites.gestionar':undefined;
  op('get',`/${scope}/cases/{id}/attachments`,'Listar adjuntos privados',{permission,schema:list(object)});
  const attachment=op('get',`/${scope}/cases/{id}/attachments/{fileId}/download`,'Descargar adjunto con autorización e integridad verificadas',{permission});
  attachment.responses['200']={description:'Binario privado con Content-Disposition attachment; no expone ruta física',content:{'application/octet-stream':{schema:{type:'string',format:'binary'}}}};
}
op('post','/me/cases/{id}/attachments','Adjuntar documento a expediente propio',{status:'201',body:fields({name:{...string,maxLength:180},mime:{type:'string',enum:['application/pdf','image/png','image/jpeg']},content:{type:'string',contentEncoding:'base64',maxLength:6990508}}),description:'5 MiB por archivo y 10 adjuntos por expediente. Valida extensión, MIME y estructura. Solo PRESENTADO/OBSERVADO/SUBSANACION. No cambia el estado del expediente.'});
for(const endpoint of ['/public/summary','/admin/dashboard','/admin/reports/revenue','/admin/reports/revenue.csv']){
  paths[`${prefix}${endpoint}`].get.parameters=['from','to','conceptId'].map(name=>({name,in:'query',schema:name==='conceptId'?uuid:{type:'string',format:'date'}}));
}
for(const scope of ['me','admin'])for(const endpoint of ['obligations','payments',scope==='me'?'payment-orders':'transactions','cases',...(scope==='admin'?['audit-logs']:[])]){
  const entry=paths[`${prefix}/${scope}/${endpoint}`]?.get;if(!entry)continue;
  const filters=endpoint==='obligations'?['q','status','year','conceptId']:endpoint==='cases'?['q','status','from','to']:endpoint==='audit-logs'?['q','from','to','action']:['q','status','from','to','conceptId'];
  entry.parameters.push(...filters.map(name=>({name,in:'query',schema:name==='conceptId'?uuid: name==='status'&&endpoint==='obligations'?{enum:['PAYABLE','PENDING','PARTIAL','OVERDUE','PAID','CANCELLED']}:['from','to'].includes(name)?{type:'string',format:'date'}:string})));
  entry.description='Respuesta data array y pagination {limit,offset,hasMore}; filtros validados en servidor. Mantiene autorización y titularidad. Vencimiento calculado por día de Perú.'+(endpoint==='obligations'?' PAYABLE incluye pendientes, vencidas y parciales con saldo; excluye pagadas/anuladas.':'');
}
const doc = {
  openapi: '3.1.0',
  info: { title: 'Municipio Transparente — MVP académico', version: '1.2.0', description: 'Transparencia gratuita y obligaciones ficticias. Stripe test y PayPal sandbox con conversión fija, sin cobros reales. Describe únicamente rutas implementadas. Los estados e importes son del servidor.' },
  servers: [{ url: 'http://127.0.0.1:3001', description: 'Desarrollo local' }], paths,
  components: {
    securitySchemes: { session: { type: 'apiKey', in: 'cookie', name: 'municipio_sesion', description: 'Token opaco HttpOnly; obtener mediante login. El servidor conserva únicamente su hash.' } },
    schemas: {
      Error: { type: 'object', properties: { error: fields({ mensaje: string, message: string, code: string, requestId: uuid }, ['mensaje']) }, required: ['error'] },
      Session: fields({ id: uuid, usuario: string, expira: { type: 'integer', description: 'Epoch en milisegundos' }, roles: list(string), permisos: list(string) }),
      Summary: fields({ sources: list(fields({source:string,status:string,quantity:{type:'integer'},amount:{type:'integer'}})), issued: { type: 'integer', minimum: 0 }, confirmed: { type: 'integer', minimum: 0 }, reconciled: { type: 'integer', minimum: 0 }, pending: { type: 'integer', minimum: 0 }, environment: { const: 'SIMULATION' } }),
      Order: { type: 'object', properties: { id: uuid, status: { enum: ['PENDING', 'PAID', 'FAILED', 'EXPIRED', 'CANCELLED'] }, total: { type: 'integer', minimum: 1, description: 'Céntimos de PEN' }, currency: { const: 'PEN' }, environment: { const: 'SIMULATION' }, paymentMethod:{enum:['LOCAL','STRIPE','PAYPAL']},paymentSource:{enum:['SIMULATION','ACADEMIC_SEED','SANDBOX']}, expiresAt: { type: 'integer' }, createdAt: { ...string, format: 'date-time' }, items: list(object), paymentStatus:string, refundedAt:{type:["string","null"],format:"date-time"}, paymentId: uuid, receiptId: uuid }, required: ['id', 'status', 'total', 'currency', 'environment', 'items'] },
      Obligation: { type: 'object', properties: { id: uuid, taxpayerId: uuid, conceptId: uuid, conceptCode: string, conceptName: string, period: string, principal: { type: 'integer' }, charges: { type: 'integer' }, discounts: { type: 'integer' }, total: { type: 'integer' }, balance: { type: 'integer' }, status: string, dueDate: { ...string, format: 'date' }, legalBasis: string, environment: { const: 'SIMULATION' } } }
    }
  }
};
await mkdir('docs', { recursive: true });
const result=JSON.stringify(doc, null, 2) + '\n';
if (process.argv.includes('--check')) {
  const {readFile}=await import('node:fs/promises');
  if (result !== (await readFile('docs/openapi.json','utf8')).replaceAll('\r\n','\n')) throw Error('Actualiza el contrato ejecutando node tools/export-openapi.mjs.');
} else await writeFile('docs/openapi.json', result);
console.log(`OpenAPI generado: ${Object.keys(paths).length} rutas documentadas.`);
