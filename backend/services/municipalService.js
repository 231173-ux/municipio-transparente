import { parseStatement, compareStatement, statementTotals } from './settlement.js';
import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { transaccion, leerJson } from '../database/connection.js';
import { ApiError } from '../middleware/errors.js';
import { crearCriptografia } from './receiptCrypto.js';
import * as m from './municipalMappers.js';
import { consultaMunicipal, rangoSQL, buscarSQL, paginaMunicipal, fechaPeru } from './municipalQuery.js';
import { createPublicMetrics } from './publicMetrics.js';
import { crearReportesMunicipales } from './municipalReports.js';
import { auditActions,auditResources,matchingAuditCodes } from '../../shared/auditPresentation.js';

const hash = value => createHash('sha256').update(value).digest('hex');
const conflicto = message => new ApiError(409, message);
const noExiste = () => new ApiError(404, 'Recurso no encontrado.');
const transiciones = { PRESENTADO: ['EN_REVISION'], EN_REVISION: ['OBSERVADO', 'APROBADO', 'DENEGADO'], OBSERVADO: ['SUBSANACION'], SUBSANACION: ['EN_REVISION'], APROBADO: ['CERRADO'], DENEGADO: ['CERRADO'], CERRADO: [] };

export function crearServicioMunicipal(pool, { modo = 'SIMULATION', cripto = crearCriptografia(), reloj = Date.now } = {}) {
  const ahora = () => Number(reloj());
  const fechaActual = () => fechaPeru(ahora());
  const simulacion = () => {
    if (modo !== 'SIMULATION' || process.env.NODE_ENV === 'production') throw noExiste();
  };
  const filas = async (db, sql, params = []) => (await db.execute(sql, params))[0];
  async function tx(trabajo, duplicado) {
    for (let intento = 0; ; intento++) {
      try { return await transaccion(pool, trabajo); }
      catch (error) {
        if (['ER_LOCK_DEADLOCK', 'ER_LOCK_WAIT_TIMEOUT'].includes(error.code) && intento < 2) continue;
        // Tras el rollback, una solicitud concurrente con la misma clave puede
        // haber ganado la reserva o el índice UNIQUE. Recuperar su orden segura.
        if (duplicado && (error.code === 'ER_DUP_ENTRY' || error.status === 409)) return duplicado(error);
        if (error.code === 'ER_DUP_ENTRY') {
          throw conflicto('El recurso ya existe o una obligación tiene otra orden activa.');
        }
        throw error;
      }
    }
  }
  function actorId(actor) {
    if (!actor?.id) throw new ApiError(401, 'Se requiere una sesión.');
    return m.uuid(actor.id);
  }
  async function validarActor(db, actor) {
    const id = actorId(actor);
    if (!(await filas(db, 'SELECT id FROM usuarios WHERE id = ? AND activo = TRUE', [id])).length) throw new ApiError(401, 'Sesión inválida.');
    return id;
  }
  async function auditar(db, actor, accion, recurso, id, resumen = {}, motivo = null) {
    await db.execute('INSERT INTO auditoria (id, actor_id, accion, recurso, recurso_id, resumen, motivo, request_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', [randomUUID(), actor?.id ? await validarActor(db, actor) : null, accion, recurso, id, JSON.stringify(resumen), motivo, actor?.requestId ? m.uuid(actor.requestId) : null]);
  }
  function permiso(actor, value) {
    if (!actor?.permisos?.includes(value)) throw new ApiError(403, 'No tienes permiso para esta operación.');
  }
  function vigente(row, { paraPago = true } = {}) {
    const today = fechaActual();
    if (row.estado !== 'VIGENTE' || row.ambiente !== 'SIMULATION' || (paraPago && !row.pago_en_linea) || !row.fundamento?.trim() || m.dia(row.vigente_desde) > today || (row.vigente_hasta && m.dia(row.vigente_hasta) < today)) throw conflicto('El concepto no está vigente o habilitado para simulación.');
  }
  async function bloquearObligaciones(db, ids) {
    const result = [];
    // Consultas individuales fijas: orden de bloqueo idéntico en cobros y devoluciones.
    for (const id of [...ids].sort()) {
      const [row] = await filas(db, 'SELECT * FROM obligaciones WHERE id = ? FOR UPDATE', [id]);
      if (!row) throw noExiste();
      result.push(row);
    }
    return result;
  }
  async function pagos(actor, input, admin = false) {
    const query = consultaMunicipal(input, { statuses: ['CONFIRMED','REFUNDED'] });
    if (admin) permiso(actor, 'pagos.leer');
    const range = rangoSQL(query, 'p.confirmado_en'), search = buscarSQL(query, ['p.id','o.id']);
    const clauses = [...range.clauses,...search.clauses], params = [...range.params,...search.params];
    if (!admin) { clauses.push('o.usuario_id=?', 'NOT EXISTS (SELECT 1 FROM orden_detalles d JOIN obligaciones b ON b.id=d.obligacion_id LEFT JOIN vinculos_contribuyentes v ON v.contribuyente_id=b.contribuyente_id AND v.usuario_id=o.usuario_id WHERE d.orden_id=o.id AND v.usuario_id IS NULL)'); params.push(actorId(actor)); }
    if (query.status) { clauses.push('p.estado=?'); params.push(query.status); }
    if (query.conceptId) { clauses.push('EXISTS (SELECT 1 FROM orden_detalles d JOIN obligaciones b ON b.id=d.obligacion_id WHERE d.orden_id=o.id AND b.concepto_id=?)'); params.push(query.conceptId); }
    const rows = await filas(pool, `SELECT p.*,d.creada_en AS refund_date,o.ambiente,o.metodo_pago,o.origen_pago,c.id AS constancia_id,(SELECT JSON_ARRAYAGG(JSON_OBJECT('conceptCode',d.concepto_codigo,'description',d.descripcion)) FROM orden_detalles d WHERE d.orden_id=o.id) AS partidas FROM pagos_municipales p LEFT JOIN devoluciones d ON d.pago_id=p.id JOIN ordenes_municipales o ON o.id=p.orden_id LEFT JOIN constancias c ON c.pago_id=p.id WHERE ${clauses.length ? clauses.join(' AND ') : '1=1'} ORDER BY p.confirmado_en DESC,p.id LIMIT ? OFFSET ?`, [...params,query.limit+1,query.offset]);
    return paginaMunicipal(rows.map(m.pago), query);
  }
  async function constancia(actor, id) {
    const [row] = await filas(pool, 'SELECT c.documento, o.id AS orden_id FROM constancias c JOIN pagos_municipales p ON p.id = c.pago_id JOIN ordenes_municipales o ON o.id = p.orden_id WHERE p.id = ? AND o.usuario_id = ?', [m.uuid(id), actorId(actor)]);
    if (!row) throw noExiste();
    await verificarVinculosOrden(pool, row.orden_id, actor);
    return leerJson(row.documento);
  }
  async function devolver(actor, id, body, verifyReturn) {
    permiso(actor, 'pagos.devolver'); simulacion(); m.uuid(id); m.objeto(body, ['reason']);
    const reason = m.texto(body.reason, 1000, 5);
    const lookup = `SELECT c.orden_id,c.proveedor,c.proveedor_id,c.transaccion_id,c.monto,c.moneda
      FROM checkout_municipal c JOIN pagos_municipales p ON c.orden_id=p.orden_id
      JOIN ordenes_municipales o ON o.id=c.orden_id
      WHERE p.id=? AND o.origen_pago='SANDBOX' AND c.estado='PAID' AND c.transaccion_id IS NOT NULL`;
    let evidence;
    if(verifyReturn) {
      await validarActor(pool,actor);
      [evidence]=await filas(pool,lookup,[id]);
      if(!evidence) throw noExiste();
      const verified=await verifyReturn({orderId:evidence.orden_id,provider:evidence.proveedor,
        providerId:evidence.proveedor_id,transactionId:evidence.transaccion_id,
        amount:m.dinero(evidence.monto),currency:evidence.moneda});
      if(verified!==true) throw conflicto('Falta verificar la devolución total.');
    }
    return tx(async db => {
      await validarActor(db, actor);
      // Conserva el orden orden -> pago -> obligaciones usado por el simulador.
      const [reference] = await filas(db, 'SELECT orden_id FROM pagos_municipales WHERE id = ?', [id]);
      if (!reference) throw noExiste();
      const [order] = await filas(db, 'SELECT * FROM ordenes_municipales WHERE id = ? FOR UPDATE', [reference.orden_id]);
      const [payment] = await filas(db, 'SELECT * FROM pagos_municipales WHERE id = ? FOR UPDATE', [id]);
      if (order.ambiente !== 'SIMULATION') throw conflicto('Solo se admiten devoluciones simuladas.');
      if (order.origen_pago === 'SANDBOX') {
        if(!evidence) throw conflicto('La devolución debe confirmarse en la pasarela.');
        const [current]=await filas(db,lookup+' FOR UPDATE',[id]);
        if(!current || Object.keys(evidence).some(key=>current[key]!==evidence[key]) || payment.monto!==order.total)
          throw conflicto('El pago cambió. Actualiza la consulta.');
      } else if(evidence) throw conflicto('Origen de pago diferente.');
      if (payment.estado === 'REFUNDED') {
        const [refund] = await filas(db, 'SELECT id FROM devoluciones WHERE pago_id = ?', [id]);
        if (!refund) throw conflicto('Devolución inconsistente.');
        return { id: refund.id, paymentId: id, status: 'REFUNDED', amount: m.dinero(payment.monto), environment: 'SIMULATION' };
      }
      if (payment.estado !== 'CONFIRMED' || order.estado !== 'PAID') throw conflicto('El pago no admite devolución.');
      const allocations = await filas(db, 'SELECT * FROM aplicaciones_pago WHERE pago_id = ? ORDER BY obligacion_id', [id]);
      if (!allocations.length || m.dinero(allocations.reduce((sum, row) => sum + m.dinero(row.monto), 0)) !== m.dinero(payment.monto)) throw conflicto('Aplicaciones inconsistentes.');
      const obligations = await bloquearObligaciones(db, allocations.map(row => row.obligacion_id));
      for (let i = 0; i < obligations.length; i++) {
        const row = obligations[i]; const amount = m.dinero(allocations[i].monto);
        if ((await filas(db, 'SELECT orden_id FROM reservas_obligaciones WHERE obligacion_id = ? FOR UPDATE', [row.id])).length) throw conflicto('Existe una reserva activa. Revisa la obligación antes de devolver.');
        const [applied] = await filas(db, 'SELECT COALESCE(SUM(a.monto), 0) AS monto FROM aplicaciones_pago a JOIN pagos_municipales p ON p.id = a.pago_id WHERE a.obligacion_id = ? AND p.estado = ?', [row.id, 'CONFIRMED']);
        if (m.dinero(row.saldo) + m.dinero(applied.monto) !== m.dinero(row.total) || m.dinero(row.saldo) + amount > m.dinero(row.total)) throw conflicto('El saldo no coincide con los pagos aplicados.');
        const balance = m.dinero(row.saldo) + amount;
        await db.execute('UPDATE obligaciones SET saldo = ?, estado = ? WHERE id = ?', [balance, balance === m.dinero(row.total) ? 'PENDING' : 'PARTIAL', row.id]);
      }
      const refundId = randomUUID();
      await db.execute('INSERT INTO devoluciones (id, pago_id, monto, motivo, autorizado_por) VALUES (?, ?, ?, ?, ?)', [refundId, id, payment.monto, reason, actorId(actor)]);
      await db.execute('UPDATE pagos_municipales SET estado = ?, conciliado = FALSE WHERE id = ?', ['REFUNDED', id]);
      await auditar(db, actor, 'PAYMENT_REFUNDED', 'pago', id, { verifiedBy:evidence?.proveedor, amount: m.dinero(payment.monto), environment: 'SIMULATION' }, reason);
      return { id: refundId, paymentId: id, status: 'REFUNDED', amount: m.dinero(payment.monto), environment: 'SIMULATION' };
    });
  }
  async function cotejar(actor, body) {
    permiso(actor,'pagos.conciliar');
    simulacion();
    m.objeto(body,['statement','reason','apply']);
    const entries=parseStatement(body.statement);
    const settlement=statementTotals(entries);
    const apply=body.apply===true;
    const reason=apply?m.texto(body.reason,1000,5):null;
    return tx(async db=>{
      await validarActor(db,actor);
      const payments=await filas(db,`SELECT p.id,p.estado,p.conciliado,p.monto AS pen,
        c.proveedor,c.transaccion_id,c.moneda,c.monto FROM pagos_municipales p
        JOIN checkout_municipal c ON c.orden_id=p.orden_id
        JOIN ordenes_municipales o ON o.id=p.orden_id
        WHERE o.origen_pago='SANDBOX' AND c.estado='PAID'
        AND c.transaccion_id IN (${entries.map(()=>'?').join(',')})
        ORDER BY p.id FOR UPDATE`,entries.map(e=>e.reference));
      const results=compareStatement(entries,payments);
      const total=results.reduce((sum,r)=>sum+r.pen,0);
      const matches=results.every(row=>row.result==='Coincide');
      if(!apply || !matches) {
        await auditar(db,actor,'EXTRACTO_COTEJADO','conciliacion',randomUUID(),{
          count:results.length, differences:results.filter(row=>row.result!=='Coincide').map(({line,result})=>({line,result})),
          amount:total,settlement,statementHash:hash(body.statement),
        });
      }
      if(apply && matches){
        const id=randomUUID();
        for(const row of results) await db.execute('UPDATE pagos_municipales SET conciliado=TRUE WHERE id=?',[row.paymentId]);
        await db.execute('INSERT INTO conciliaciones(id,monto,responsable_id,motivo) VALUES (?,?,?,?)',[id,total,actorId(actor),reason]);
        await auditar(db,actor,'EXTRACTO_CONCILIADO','conciliacion',id,{amount:total,count:results.length,payments:results.map(r=>r.paymentId),settlement,statementHash:hash(body.statement)},reason);
      }
      return {total,settlement,matches,applied:apply && matches,results};
    });
  }
  async function conciliar(actor, body) {
    permiso(actor, 'pagos.conciliar'); simulacion(); m.objeto(body, ['reason']); const reason = m.texto(body.reason, 1000, 5);
    return tx(async db => {
      await validarActor(db, actor);
      // Lotes acotados; no se bloquea toda la tabla de pagos.
      const payments = await filas(db, 'SELECT p.id, p.monto FROM pagos_municipales p JOIN ordenes_municipales o ON o.id = p.orden_id WHERE p.estado = ? AND p.conciliado = FALSE AND o.ambiente = ? AND o.origen_pago = ? ORDER BY p.id LIMIT 100 FOR UPDATE', ['CONFIRMED', 'SIMULATION','SIMULATION']);
      const amount = m.dinero(payments.reduce((sum, row) => sum + m.dinero(row.monto), 0));
      const id = randomUUID();
      for (const payment of payments) await db.execute('UPDATE pagos_municipales SET conciliado = TRUE WHERE id = ? AND estado = ?', [payment.id, 'CONFIRMED']);
      await db.execute('INSERT INTO conciliaciones (id, monto, responsable_id, motivo) VALUES (?, ?, ?, ?)', [id, amount, actorId(actor), reason]);
      await auditar(db, actor, 'SIMULATION_RECONCILED', 'conciliacion', id, { amount, count: payments.length, environment: 'SIMULATION' }, reason);
      return { id, amount, count: payments.length, environment: 'SIMULATION', label: 'SIMULACIÓN · SIN VALOR OFICIAL', batchLimit: 100 };
    });
  }
  const { resumen, dashboard, reporte, reporteCsv } = crearReportesMunicipales(pool);
  async function auditoria(actor, input) {
    permiso(actor, 'auditoria.leer');
    const query = consultaMunicipal(input, { fields: ['q','from','to','action'] });
    if(query.action&&!Object.hasOwn(auditActions,query.action))throw new ApiError(400,'Actividad no válida.');
    const range = rangoSQL(query,'a.creada_en',false), search = buscarSQL(query,['u.nombre','a.accion','a.recurso',"COALESCE(a.motivo,'')"]);
    const aliases=[],terms=[...search.clauses];
    for(const [column,labels]of[['a.accion',auditActions],['a.recurso',auditResources]]) {
      const codes=matchingAuditCodes(query.q,labels);
      if(codes.length){terms.push(`${column} IN (${codes.map(()=>'?').join(',')})`);aliases.push(...codes);}
    }
    const clauses=[...range.clauses,...(terms.length?[`(${terms.join(' OR ')})`]:[])];
    const params=[...range.params,...search.params,...aliases];
    if(query.action){clauses.push('a.accion=?');params.push(query.action);}
    const rows = await filas(pool, `SELECT a.*,u.nombre AS actor FROM auditoria a LEFT JOIN usuarios u ON u.id=a.actor_id WHERE ${clauses.length ? clauses.join(' AND ') : '1=1'} ORDER BY a.creada_en DESC,a.id LIMIT ? OFFSET ?`, [...params,query.limit+1,query.offset]);
    return paginaMunicipal(rows.map(row => ({ id:row.id,actor:row.actor,action:row.accion,resource:row.recurso,resourceId:row.recurso_id,summary:leerJson(row.resumen),reason:row.motivo,createdAt:m.iso(row.creada_en),requestId:row.request_id })), query);
  }
  function validarConcepto(body) {
    m.objeto(body, ['code', 'name', 'type', 'category', 'authority', 'scope', 'legalBasis', 'sourceUrl', 'validFrom', 'validUntil', 'partialAllowed', 'payOnline', 'reason']);
    const code = m.texto(body.code, 40);
    if (!/^[A-Z][A-Z0-9_-]{0,39}$/.test(code)) throw new ApiError(400, 'Código de concepto inválido.');
    if (typeof body.partialAllowed !== 'boolean' || typeof body.payOnline !== 'boolean') throw new ApiError(400, 'Se requieren valores booleanos.');
    const source = body.sourceUrl == null || body.sourceUrl === '' ? null : m.texto(body.sourceUrl, 500);
    if (source) {
      let parsed;
      try { parsed = new URL(source); } catch { throw new ApiError(400, 'URL de fuente inválida.'); }
      if (!['https:', 'http:'].includes(parsed.protocol) || parsed.username || parsed.password) throw new ApiError(400, 'URL de fuente inválida.');
    }
    const from = m.fecha(body.validFrom); const until = body.validUntil == null ? null : m.fecha(body.validUntil);
    if (until && until < from) throw new ApiError(400, 'Intervalo de vigencia inválido.');
    return { codigo: code, nombre: m.texto(body.name, 180), tipo: m.enumeracion(body.type, ['IMPUESTO', 'ARBITRIO', 'DERECHO_TUPA', 'SERVICIO', 'MULTA', 'OTRO']), categoria: m.texto(body.category, 80), autoridad: m.texto(body.authority, 180), ambito: m.enumeracion(body.scope, ['DISTRITAL', 'PROVINCIAL', 'SEGUN_NORMA']), fundamento: m.texto(body.legalBasis, 1000), fuente_url: source, vigente_desde: from, vigente_hasta: until, permite_parcial: body.partialAllowed, pago_en_linea: body.payOnline, reason: m.texto(body.reason, 1000, 5) };
  }
  async function guardarVersion(db, actor, row) {
    await db.execute('INSERT INTO versiones_concepto (id, concepto_id, version, datos, actor_id) VALUES (?, ?, ?, ?, ?)', [randomUUID(), row.id, row.version, JSON.stringify(m.concepto(row)), actorId(actor)]);
  }
  async function conceptos(actor, query) {
    permiso(actor, 'conceptos.leer');
    return (await filas(pool, 'SELECT * FROM conceptos_cobro ORDER BY codigo LIMIT ? OFFSET ?', m.paginacion(query))).map(m.concepto);
  }
  async function guardarConcepto(actor, id, body) {
    permiso(actor, 'conceptos.editar'); simulacion(); const input = validarConcepto(body);
    if (id) m.uuid(id);
    return tx(async db => {
      await validarActor(db, actor);
      let row;
      if (id) {
        const [old] = await filas(db, 'SELECT * FROM conceptos_cobro WHERE id = ? FOR UPDATE', [id]);
        if (!old) throw noExiste();
        if (old.ambiente !== 'SIMULATION') throw conflicto('Solo se editan conceptos simulados.');
        const [previous] = await filas(db, 'SELECT id FROM versiones_concepto WHERE concepto_id = ? AND version = ? LIMIT 1', [old.id, old.version]);
        if (!previous) await guardarVersion(db, actor, old);
        row = { ...old, ...input, version: old.version + 1, estado: 'BORRADOR', creado_por: actorId(actor), aprobado_por: null };
        await db.execute('UPDATE conceptos_cobro SET codigo = ?, nombre = ?, tipo = ?, categoria = ?, autoridad = ?, ambito = ?, fundamento = ?, fuente_url = ?, vigente_desde = ?, vigente_hasta = ?, permite_parcial = ?, pago_en_linea = ?, estado = ?, version = ?, creado_por = ?, aprobado_por = NULL WHERE id = ?', [row.codigo, row.nombre, row.tipo, row.categoria, row.autoridad, row.ambito, row.fundamento, row.fuente_url, row.vigente_desde, row.vigente_hasta, row.permite_parcial, row.pago_en_linea, row.estado, row.version, row.creado_por, id]);
      } else {
        row = { ...input, id: randomUUID(), version: 1, estado: 'BORRADOR', ambiente: 'SIMULATION', creado_por: actorId(actor), aprobado_por: null };
        await db.execute('INSERT INTO conceptos_cobro (id, codigo, nombre, tipo, categoria, autoridad, ambito, fundamento, fuente_url, vigente_desde, vigente_hasta, permite_parcial, pago_en_linea, estado, version, creado_por) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)', [row.id, row.codigo, row.nombre, row.tipo, row.categoria, row.autoridad, row.ambito, row.fundamento, row.fuente_url, row.vigente_desde, row.vigente_hasta, row.permite_parcial, row.pago_en_linea, row.estado, row.version, row.creado_por]);
      }
      await guardarVersion(db, actor, row);
      await auditar(db, actor, id ? 'CONCEPT_UPDATED' : 'CONCEPT_CREATED', 'concepto', row.id, { version: row.version, status: row.estado }, input.reason);
      return m.concepto(row);
    });
  }
  async function transicionarConcepto(actor, id, body, aprobar = false) {
    permiso(actor, aprobar ? 'conceptos.aprobar' : 'conceptos.editar'); simulacion(); m.uuid(id);
    m.objeto(body, aprobar ? ['reason'] : []);
    const reason = aprobar ? m.texto(body.reason, 1000, 5) : null;
    return tx(async db => {
      await validarActor(db, actor);
      const [row] = await filas(db, 'SELECT * FROM conceptos_cobro WHERE id = ? FOR UPDATE', [id]);
      if (!row) throw noExiste();
      if (row.ambiente !== 'SIMULATION' || row.estado !== (aprobar ? 'PENDIENTE_APROBACION' : 'BORRADOR')) throw conflicto('Transición de concepto inválida.');
      if (aprobar && row.creado_por === actorId(actor)) throw new ApiError(403, 'El creador no puede aprobar su propio concepto.');
      if (!row.fundamento?.trim() || (row.vigente_hasta && m.dia(row.vigente_hasta) < fechaActual())) throw conflicto('Falta fundamento o la vigencia ha terminado.');
      row.version++; row.estado = aprobar ? 'VIGENTE' : 'PENDIENTE_APROBACION'; row.aprobado_por = aprobar ? actorId(actor) : null;
      await db.execute('UPDATE conceptos_cobro SET estado = ?, aprobado_por = ?, version = ? WHERE id = ?', [row.estado, row.aprobado_por, row.version, id]);
      await guardarVersion(db, actor, row);
      await auditar(db, actor, aprobar ? 'CONCEPT_APPROVED' : 'CONCEPT_SUBMITTED', 'concepto', id, { status: row.estado, version: row.version }, reason);
      return m.concepto(row);
    });
  }
  async function importarObligaciones(actor, body) {
    permiso(actor, 'obligaciones.cargar');
    if (modo !== 'SIMULATION') throw noExiste();
    m.objeto(body, ['reason', 'rows']);
    const reason = m.texto(body.reason, 1000, 5);
    if (!Array.isArray(body.rows) || body.rows.length < 1 || body.rows.length > 100) throw new ApiError(400, 'Carga de 1 a 100 filas.');
    const rows = body.rows.map(row => {
      m.objeto(row, ['taxpayerId', 'conceptId', 'period', 'principal', 'dueDate', 'reference']);
      return { taxpayerId: m.uuid(row.taxpayerId), conceptId: m.uuid(row.conceptId), period: m.texto(row.period, 30), principal: m.entero(row.principal), dueDate: m.fecha(row.dueDate), reference: m.texto(row.reference, 80) };
    });
    if (new Set(rows.map(row => row.reference)).size !== rows.length) throw new ApiError(400, 'Referencias duplicadas.');
    return tx(async db => {
      await validarActor(db, actor);
      for (const id of [...new Set(rows.map(row => row.conceptId))].sort()) {
        const [concept] = await filas(db, 'SELECT * FROM conceptos_cobro WHERE id = ? FOR UPDATE', [id]);
        if (!concept) throw noExiste();
        vigente(concept, { paraPago: false });
      }
      const ids = [];
      for (const row of rows) {
        const [taxpayer] = await filas(db, 'SELECT ambiente FROM contribuyentes WHERE id = ?', [row.taxpayerId]);
        if (taxpayer?.ambiente !== 'SIMULATION') throw conflicto('Contribuyente inexistente o fuera de simulación.');
        const id = randomUUID(); ids.push(id);
        try {
          await db.execute('INSERT INTO obligaciones (id, contribuyente_id, concepto_id, periodo, principal, total, saldo, vencimiento, referencia) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)', [id, row.taxpayerId, row.conceptId, row.period, row.principal, row.principal, row.principal, row.dueDate, row.reference]);
        } catch(error) {
          if(error.code==='ER_DUP_ENTRY')throw conflicto(`La referencia «${row.reference}» ya está registrada. No se guardó la carga.`);
          throw error;
        }
      }
      await auditar(db, actor, 'OBLIGATIONS_IMPORTED', 'obligaciones', null, { count: ids.length, environment: 'SIMULATION' }, reason);
      return { ids, count: ids.length, environment: 'SIMULATION' };
    });
  }
  async function expirar(db, order, actor) {
    if (order.estado === 'PENDING' && Number(order.expira) <= ahora()) {
      const [external] = await filas(db, "SELECT estado FROM checkout_municipal WHERE orden_id=?",[order.id]);
      if(external && !['EXPIRED','FAILED'].includes(external.estado)) return order;

      await db.execute('UPDATE ordenes_municipales SET estado = ? WHERE id = ? AND estado = ?', ['EXPIRED', order.id, 'PENDING']);
      await db.execute('DELETE FROM reservas_obligaciones WHERE orden_id = ?', [order.id]);
      order.estado = 'EXPIRED';
      await auditar(db, actor, 'ORDER_EXPIRED', 'orden', order.id);
    }
    return order;
  }
  async function leerOrden(db, id) {
    const [order] = await filas(db, 'SELECT * FROM ordenes_municipales WHERE id = ?', [id]);
    if (!order) throw noExiste();
    const items = await filas(db, 'SELECT * FROM orden_detalles WHERE orden_id = ? ORDER BY obligacion_id', [id]);
    const [paid] = await filas(db, 'SELECT p.id,p.estado,d.creada_en AS refund_date, c.id AS constancia_id FROM pagos_municipales p LEFT JOIN devoluciones d ON d.pago_id=p.id LEFT JOIN constancias c ON c.pago_id = p.id WHERE p.orden_id = ?', [id]);
    return presentOrder(order,items,paid);
  }
  function presentOrder(order,items,paid) {
    return { id: order.id, status: order.estado, total: m.dinero(order.total), currency: order.moneda, environment: order.ambiente, paymentMethod: order.metodo_pago || 'LOCAL', paymentSource: order.origen_pago || 'SIMULATION', expiresAt: Number(order.expira), createdAt: order.creada_en, items: items.map(item => ({ obligationId: item.obligacion_id, description: item.descripcion, amount: m.dinero(item.importe), conceptCode: item.concepto_codigo })), ...(paid ? { paymentStatus: paid.estado, refundedAt: paid.refund_date ? m.iso(paid.refund_date) : null, paymentId: paid.id, receiptId: paid.constancia_id } : {}) };
  }
  async function bloquearOrden(db, id, actor, staff = false) {
    const [order] = await filas(db, 'SELECT * FROM ordenes_municipales WHERE id = ? FOR UPDATE', [m.uuid(id)]);
    if (!order || (order.usuario_id !== actorId(actor) && !(staff && actor.permisos?.includes('pagos.leer')))) throw noExiste();
    if (order.usuario_id === actorId(actor)) await verificarVinculosOrden(db, order.id, actor);
    return expirar(db, order, actor);
  }
  async function verificarVinculosOrden(db, orderId, actor) {
    const [invalid] = await filas(db, 'SELECT d.obligacion_id FROM orden_detalles d JOIN obligaciones o ON o.id = d.obligacion_id LEFT JOIN vinculos_contribuyentes v ON v.contribuyente_id = o.contribuyente_id AND v.usuario_id = ? WHERE d.orden_id = ? AND v.usuario_id IS NULL LIMIT 1', [actorId(actor), orderId]);
    if (invalid) throw noExiste();
  }
  async function catalogoServicios(query) {
    return (await filas(pool, 'SELECT * FROM tramites WHERE activo = TRUE ORDER BY codigo LIMIT ? OFFSET ?', m.paginacion(query))).map(m.servicio);
  }
  async function catalogoTarifas(query) {
    const [limit, offset] = m.paginacion(query);
    return (await filas(pool, 'SELECT * FROM conceptos_cobro WHERE estado = ? AND ambiente = ? AND TRIM(fundamento) <> ? AND vigente_desde <= ? AND (vigente_hasta IS NULL OR vigente_hasta >= ?) ORDER BY codigo LIMIT ? OFFSET ?', ['VIGENTE', 'SIMULATION', '', fechaActual(), fechaActual(), limit, offset])).map(m.concepto);
  }
  async function contribuyentes(actor, query, admin = false) {
    const page = m.paginacion(query);
    if (admin) { permiso(actor, 'obligaciones.leer'); return (await filas(pool, 'SELECT * FROM contribuyentes ORDER BY id LIMIT ? OFFSET ?', page)).map(m.contribuyente); }
    return (await filas(pool, 'SELECT c.* FROM contribuyentes c JOIN vinculos_contribuyentes v ON v.contribuyente_id = c.id WHERE v.usuario_id = ? ORDER BY c.id LIMIT ? OFFSET ?', [actorId(actor), ...page])).map(m.contribuyente);
  }
  function representarObligacion(row) {
    const item=m.obligacion(row);
    return item.balance>0 && ['PENDING','PARTIAL'].includes(item.status) && item.dueDate<fechaActual() ? {...item,status:'OVERDUE'} : item;
  }
  async function obligaciones(actor, input, admin = false) {
    const query=consultaMunicipal(input,{ statuses:['PAYABLE','PENDING','PARTIAL','PAID','OVERDUE','CANCELLED'],fields:['q','status','year','conceptId'] });
    if(admin) permiso(actor,'obligaciones.leer');
    const search=buscarSQL(query,['c.nombre','c.codigo','o.periodo',...(admin?['t.nombre','t.referencia']:[])]);
    const clauses=[...search.clauses], params=[...search.params];
    if(!admin){clauses.push('EXISTS (SELECT 1 FROM vinculos_contribuyentes v WHERE v.contribuyente_id=o.contribuyente_id AND v.usuario_id=?)');params.push(actorId(actor));}
    if(query.status==='PAYABLE')clauses.push("o.estado IN ('PENDING','PARTIAL') AND o.saldo>0");
    else if(query.status==='OVERDUE'){clauses.push("o.estado IN ('PENDING','PARTIAL') AND o.saldo>0 AND o.vencimiento<?");params.push(fechaActual());}
    else if(query.status){clauses.push('o.estado=?');params.push(query.status);if(['PENDING','PARTIAL'].includes(query.status)){clauses.push('o.vencimiento>=?');params.push(fechaActual());}}
    if(query.year){clauses.push('LEFT(o.periodo,4)=?');params.push(query.year);}
    if(query.conceptId){clauses.push('o.concepto_id=?');params.push(query.conceptId);}
    const rows=await filas(pool,`SELECT o.*,c.codigo,c.nombre,c.fundamento,c.ambiente${admin?',t.nombre AS contribuyente_nombre':''} FROM obligaciones o JOIN conceptos_cobro c ON c.id=o.concepto_id JOIN contribuyentes t ON t.id=o.contribuyente_id WHERE ${clauses.length?clauses.join(' AND '):'1=1'} ORDER BY o.vencimiento,o.id LIMIT ? OFFSET ?`,[...params,query.limit+1,query.offset]);
    return paginaMunicipal(rows.map(representarObligacion),query);
  }
  async function obtenerObligacion(actor, id) {
    const [row] = await filas(pool, 'SELECT o.*, c.codigo, c.nombre, c.fundamento, c.ambiente FROM obligaciones o JOIN conceptos_cobro c ON c.id = o.concepto_id JOIN vinculos_contribuyentes v ON v.contribuyente_id = o.contribuyente_id WHERE o.id = ? AND v.usuario_id = ?', [m.uuid(id), actorId(actor)]);
    if (!row) throw noExiste();
    return representarObligacion(row);
  }
  async function crearOrden(actor, key, body, {source='SIMULATION'}={}) {
    m.uuid(key); m.objeto(body, ['obligationIds', 'paymentChannel','paymentMethod']);
    const method=m.enumeracion(body.paymentMethod||'LOCAL',['LOCAL','STRIPE','PAYPAL']);
    if (modo !== 'SIMULATION') throw noExiste();
    if (process.env.NODE_ENV === 'production' && (process.env.MUNICIPAL_SANDBOX_PAYMENTS !== 'true' ||
      method === 'LOCAL' || source !== 'SIMULATION')) throw noExiste();
    m.enumeracion(source,['SIMULATION','ACADEMIC_SEED']);
    m.enumeracion(body.paymentChannel, ['DEMO']);
    if (!Array.isArray(body.obligationIds) || body.obligationIds.length < 1 || body.obligationIds.length > 50) throw new ApiError(400, 'Selecciona de 1 a 50 obligaciones.');
    const ids = body.obligationIds.map(m.uuid).sort();
    if (new Set(ids).size !== ids.length) throw new ApiError(400, 'Obligaciones duplicadas.');
    const fingerprint = hash(JSON.stringify({ obligationIds: ids, paymentChannel: 'DEMO', paymentMethod:method,source }));
    return tx(async db => {
      const user = await validarActor(db, actor);
      // La unicidad usuario/clave y las reservas resuelven carreras también
      // entre procesos, sin bloquear al usuario durante operaciones monetarias.
      const [existing] = await filas(db, 'SELECT * FROM ordenes_municipales WHERE usuario_id = ? AND clave_idempotencia = ? FOR UPDATE', [user, key.toLowerCase()]);
      if (existing) {
        if (existing.huella !== fingerprint) throw conflicto('La clave de idempotencia ya se usó con otro contenido.');
        await verificarVinculosOrden(db, existing.id, actor);
        await expirar(db, existing, actor);
        return leerOrden(db, existing.id);
      }
      // Libera solamente órdenes vencidas que reservan las obligaciones solicitadas.
      const reservadas = new Set();
      for (const id of ids) {
        const [reservation] = await filas(db, 'SELECT orden_id FROM reservas_obligaciones WHERE obligacion_id = ?', [id]);
        if (reservation) reservadas.add(reservation.orden_id);
      }
      for (const orderId of [...reservadas].sort()) {
        const [old] = await filas(db, 'SELECT * FROM ordenes_municipales WHERE id = ? FOR UPDATE', [orderId]);
        if (old) await expirar(db, old, actor);
      }
      const obligations = await bloquearObligaciones(db, ids);
      let taxpayer;
      const concepts = new Map();
      for (const row of obligations) {
        if (!(await filas(db, 'SELECT usuario_id FROM vinculos_contribuyentes WHERE usuario_id = ? AND contribuyente_id = ?', [user, row.contribuyente_id])).length) throw noExiste();
        if (taxpayer && taxpayer !== row.contribuyente_id) throw conflicto('La orden debe corresponder a un solo contribuyente.');
        taxpayer = row.contribuyente_id;
        if ((await filas(db, 'SELECT orden_id FROM reservas_obligaciones WHERE obligacion_id = ? FOR UPDATE', [row.id])).length) throw conflicto('Existe una orden activa para esta obligación.');
        if (!['PENDING', 'PARTIAL'].includes(row.estado) || m.dinero(row.saldo) < 1 || m.dinero(row.saldo) > m.dinero(row.total)) throw conflicto('La obligación no tiene saldo exigible.');
      }
      // Bloqueos de conceptos ordenados; las versiones anteriores nunca se modifican.
      for (const id of [...new Set(obligations.map(row => row.concepto_id))].sort()) {
        const [concept] = await filas(db, 'SELECT * FROM conceptos_cobro WHERE id = ? FOR UPDATE', [id]);
        if (!concept) throw noExiste();
        vigente(concept);
        if (method !== 'LOCAL' && !concept.pago_en_linea) throw conflicto('Este concepto no tiene habilitado el pago en línea.');
        concepts.set(id, concept);
      }
      const total = m.dinero(obligations.reduce((sum, row) => sum + m.dinero(row.saldo), 0));
      const id = randomUUID();
      await db.execute('INSERT INTO ordenes_municipales (id, usuario_id, clave_idempotencia, huella, total, expira, creada_en,metodo_pago,origen_pago) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)', [id, user, key.toLowerCase(), fingerprint, total, ahora() + 15 * 60000, new Date(ahora()).toISOString(),method,source]);
      for (const row of obligations) {
        const concept = concepts.get(row.concepto_id);
        // La historia aporta la instantánea completa, incluyendo base normativa.
        const [version] = await filas(db, 'SELECT id FROM versiones_concepto WHERE concepto_id = ? AND version = ? LIMIT 1', [concept.id, concept.version]);
        if (!version) await guardarVersion(db, actor, concept);
        await db.execute('INSERT INTO orden_detalles (orden_id, obligacion_id, descripcion, concepto_codigo, importe, version_concepto) VALUES (?, ?, ?, ?, ?, ?)', [id, row.id, `${concept.nombre} · ${row.periodo}`, concept.codigo, row.saldo, concept.version]);
        await db.execute('INSERT INTO reservas_obligaciones (obligacion_id, orden_id) VALUES (?, ?)', [row.id, id]);
      }
      await auditar(db, actor, 'ORDER_CREATED', 'orden', id, { total, environment: 'SIMULATION' });
      return leerOrden(db, id);
    }, error => tx(async db => {
      // Resuelve una colisión UNIQUE después del rollback, usando el resultado
      // ya persistido por el competidor; nunca reutiliza su contenido a ciegas.
      const [existing] = await filas(db, 'SELECT * FROM ordenes_municipales WHERE usuario_id = ? AND clave_idempotencia = ? FOR UPDATE', [actorId(actor), key.toLowerCase()]);
      if (!existing) throw error.code === 'ER_DUP_ENTRY' ? conflicto('Una obligación tiene otra orden activa.') : error;
      if (existing.huella !== fingerprint) throw conflicto('La clave de idempotencia ya se usó con otro contenido.');
      await verificarVinculosOrden(db, existing.id, actor);
      await expirar(db, existing, actor);
      return leerOrden(db, existing.id);
    }));
  }
  async function obtenerOrden(actor, id) {
    return tx(async db => { const order = await bloquearOrden(db, id, actor, true); return leerOrden(db, order.id); });
  }
  async function ordenes(actor, input, admin = false) {
    if(admin) permiso(actor,'pagos.leer');
    const query=consultaMunicipal(input,{statuses:['PENDING','PAID','FAILED','EXPIRED','CANCELLED']});
    const range=rangoSQL(query,'o.creada_en'), search=buscarSQL(query,['o.id']);
    const clauses=[...range.clauses,...search.clauses],params=[...range.params,...search.params];
    if(!admin){clauses.push('o.usuario_id=?','NOT EXISTS (SELECT 1 FROM orden_detalles d JOIN obligaciones b ON b.id=d.obligacion_id LEFT JOIN vinculos_contribuyentes v ON v.contribuyente_id=b.contribuyente_id AND v.usuario_id=o.usuario_id WHERE d.orden_id=o.id AND v.usuario_id IS NULL)');params.push(actorId(actor));}
    const unresolved="EXISTS (SELECT 1 FROM checkout_municipal ch WHERE ch.orden_id=o.id AND ch.estado NOT IN ('EXPIRED','FAILED'))";
    if(query.status){clauses.push(query.status==='PENDING'?`o.estado='PENDING' AND (o.expira>? OR ${unresolved})`:query.status==='EXPIRED'?`(o.estado='EXPIRED' OR (o.estado='PENDING' AND o.expira<=? AND NOT ${unresolved}))`:'o.estado=?');params.push(['PENDING','EXPIRED'].includes(query.status)?ahora():query.status);}
    if(query.conceptId){clauses.push('EXISTS (SELECT 1 FROM orden_detalles d JOIN obligaciones b ON b.id=d.obligacion_id WHERE d.orden_id=o.id AND b.concepto_id=?)');params.push(query.conceptId);}
    // Una lectura coherente por página. Las escrituras de vencimiento se realizan al operar.
    return transaccion(pool, async db => {
      const page = await filas(db, `SELECT o.*, ${unresolved} AS unresolved FROM ordenes_municipales o
        WHERE ${clauses.length?clauses.join(' AND '):'1=1'}
        ORDER BY o.creada_en DESC,o.id LIMIT ? OFFSET ?`, [...params,query.limit+1,query.offset]);
      const orders = page.slice(0,query.limit);
      const pagination = {limit:query.limit,offset:query.offset,hasMore:page.length>query.limit};
      if (!orders.length) return {items:[],pagination};
      const ids = orders.map(row=>row.id);
      const marks = ids.map(()=>'?').join(',');
      const lines = await filas(db,`SELECT * FROM orden_detalles WHERE orden_id IN (${marks}) ORDER BY obligacion_id`,ids);
      const paid = await filas(db,`SELECT p.orden_id,p.id,p.estado,d.creada_en AS refund_date,c.id AS constancia_id
        FROM pagos_municipales p LEFT JOIN devoluciones d ON d.pago_id=p.id
        LEFT JOIN constancias c ON c.pago_id=p.id WHERE p.orden_id IN (${marks})`,ids);
      const grouped = new Map(ids.map(id=>[id,[]]));
      for (const line of lines) grouped.get(line.orden_id).push(line);
      const payments = new Map(paid.map(p=>[p.orden_id,p]));
      const items = orders.map(order=>{
        if(order.estado==='PENDING' && !Number(order.unresolved) && Number(order.expira)<=ahora()) order.estado='EXPIRED';
        return presentOrder(order,grouped.get(order.id),payments.get(order.id));
      });
      return {items,pagination};
    }, true);
  }
  async function procesarResultado(actor, id, body, evidence=null) {
    if(!evidence)simulacion(); m.objeto(body, ['outcome']); m.enumeracion(body.outcome, ['SUCCESS', 'FAILURE']);
    const result = await tx(async db => {
      if(!evidence)await validarActor(db, actor);
      const order = evidence?(await filas(db,'SELECT * FROM ordenes_municipales WHERE id=? FOR UPDATE',[m.uuid(id)]))[0]:await bloquearOrden(db,id,actor);
      if(!order)throw noExiste();
      let checkout=null;
      if(evidence){
        [checkout]=await filas(db,'SELECT * FROM checkout_municipal WHERE orden_id=? FOR UPDATE',[order.id]);
        if(!checkout||order.origen_pago!=='SANDBOX'||checkout.proveedor!==evidence.provider||checkout.proveedor_id!==evidence.providerId||m.dinero(checkout.monto)!==evidence.amount||checkout.moneda!==evidence.currency||typeof evidence.transactionId!=='string'||!evidence.transactionId||evidence.transactionId.length>255)throw conflicto('La confirmación de la pasarela no coincide con esta orden.');
        if(checkout.transaccion_id&&checkout.transaccion_id!==evidence.transactionId)throw conflicto('Esta orden ya tiene otra referencia de transacción.');
      }else if(order.origen_pago==='SANDBOX'||(order.metodo_pago!=='LOCAL'&&order.origen_pago!=='ACADEMIC_SEED'))throw conflicto('Esta orden debe confirmarse mediante su pasarela de pago.');
      if (order.estado === 'EXPIRED') return { expired: true };
      if (order.estado === 'PAID' || (order.estado === 'FAILED' && body.outcome === 'FAILURE')) return leerOrden(db, order.id);
      if (order.estado !== 'PENDING') throw conflicto('La orden ya no admite pagos.');
      if (order.ambiente !== 'SIMULATION') throw conflicto('Ambiente inválido.');
      const items = await filas(db, 'SELECT * FROM orden_detalles WHERE orden_id = ? ORDER BY obligacion_id', [order.id]);
      if (!items.length || m.dinero(items.reduce((sum, item) => sum + m.dinero(item.importe), 0)) !== m.dinero(order.total)) throw conflicto('Total de orden inconsistente.');
      const obligations = await bloquearObligaciones(db, items.map(item => item.obligacion_id));
      for (let i = 0; i < items.length; i++) {
        const row = obligations[i]; const item = items[i];
        const [reservation] = await filas(db, 'SELECT orden_id FROM reservas_obligaciones WHERE obligacion_id = ? FOR UPDATE', [row.id]);
        if (reservation?.orden_id !== order.id || m.dinero(row.saldo) !== m.dinero(item.importe) || !['PENDING', 'PARTIAL'].includes(row.estado)) throw conflicto('Reserva o saldo inconsistente.');
        if (!evidence && !(await filas(db, 'SELECT usuario_id FROM vinculos_contribuyentes WHERE usuario_id = ? AND contribuyente_id = ?', [actorId(actor), row.contribuyente_id])).length) throw noExiste();
        const [applied] = await filas(db, 'SELECT COALESCE(SUM(a.monto), 0) AS monto FROM aplicaciones_pago a JOIN pagos_municipales p ON p.id = a.pago_id WHERE a.obligacion_id = ? AND p.estado = ?', [row.id, 'CONFIRMED']);
        if (m.dinero(row.saldo) + m.dinero(applied.monto) !== m.dinero(row.total)) throw conflicto('El saldo no coincide con los pagos aplicados.');
      }
      if(!evidence)for (const conceptId of [...new Set(obligations.map(row => row.concepto_id))].sort()) {
        const [concept] = await filas(db, 'SELECT * FROM conceptos_cobro WHERE id = ? FOR UPDATE', [conceptId]);
        if (!concept) throw noExiste();
        vigente(concept);
      }
      const attempt = randomUUID();
      await db.execute('INSERT INTO intentos_municipales (id, orden_id, resultado, referencia) VALUES (?, ?, ?, ?)', [attempt, order.id, body.outcome, evidence?`${evidence.provider}:${evidence.transactionId}`:`SIMULATION:${order.id}`]);
      if (body.outcome === 'FAILURE') {
        await db.execute('UPDATE ordenes_municipales SET estado = ? WHERE id = ?', ['FAILED', order.id]);
        await db.execute('DELETE FROM reservas_obligaciones WHERE orden_id = ?', [order.id]);
        await auditar(db, actor, 'PAYMENT_FAILED', 'orden', order.id, { environment: 'SIMULATION' });
        return leerOrden(db, order.id);
      }
      const paymentId = randomUUID(); const receiptId = randomUUID(); const confirmedAt = new Date(ahora()).toISOString();
      await db.execute('INSERT INTO pagos_municipales (id, orden_id, intento_id, monto, confirmado_en) VALUES (?, ?, ?, ?, ?)', [paymentId, order.id, attempt, order.total, confirmedAt]);
      for (const item of items) {
        await db.execute('INSERT INTO aplicaciones_pago (pago_id, obligacion_id, monto) VALUES (?, ?, ?)', [paymentId, item.obligacion_id, item.importe]);
        await db.execute('UPDATE obligaciones SET saldo = ?, estado = ? WHERE id = ?', [0, 'PAID', item.obligacion_id]);
      }
      const receiptItems = [];
      for (let i = 0; i < items.length; i++) {
        const item = items[i];
        const [version] = await filas(db, 'SELECT datos FROM versiones_concepto WHERE concepto_id = ? AND version = ? ORDER BY creada_en, id LIMIT 1', [obligations[i].concepto_id, item.version_concepto]);
        if (!version) throw conflicto('Falta la versión histórica del concepto.');
        const concept = leerJson(version.datos);
        receiptItems.push({ obligationId: item.obligacion_id, description: item.descripcion, conceptCode: item.concepto_codigo, conceptVersion: item.version_concepto, legalBasis: concept.legalBasis, sourceUrl: concept.sourceUrl, amount: m.dinero(item.importe) });
      }
      const snapshot = { label: 'SIMULACIÓN, SIN VALOR OFICIAL', environment: 'SIMULATION', id: receiptId, paymentId, orderId: order.id, amount: m.dinero(order.total), currency: 'PEN', confirmedAt, items: receiptItems, paymentMethod:order.metodo_pago||'LOCAL',paymentSource:order.origen_pago||'SIMULATION',...(evidence?{gateway:{provider:evidence.provider,transactionId:evidence.transactionId,amount:evidence.amount,currency:evidence.currency,exchangeRate:checkout.cambio_numerador?String(Number(checkout.cambio_numerador)/Number(checkout.cambio_denominador)):null}}:{}) };
      await db.execute('INSERT INTO constancias (id, pago_id, verificacion, documento) VALUES (?, ?, ?, ?)', [receiptId, paymentId, randomUUID(), JSON.stringify(cripto.firmar(snapshot))]);
      await db.execute('UPDATE ordenes_municipales SET estado = ? WHERE id = ?', ['PAID', order.id]);
      await db.execute('DELETE FROM reservas_obligaciones WHERE orden_id = ?', [order.id]);
      if(evidence)await db.execute("UPDATE checkout_municipal SET estado='PAID',transaccion_id=?,operacion=NULL,lease_token=NULL,lease_hasta=0 WHERE orden_id=?",[evidence.transactionId,order.id]);
      await auditar(db, evidence?{requestId:evidence.requestId}:actor, 'PAYMENT_CONFIRMED', 'pago', paymentId, { amount: m.dinero(order.total), environment: 'SIMULATION',method:order.metodo_pago,source:order.origen_pago });
      return leerOrden(db, order.id);
    });
    if (result.expired) throw conflicto('La orden ha expirado. Genera una nueva orden.');
    return result;
  }
  const simular=(actor,id,body)=>procesarResultado(actor,id,body);
  const confirmarPasarela=(id,evidence)=>procesarResultado(null,id,{outcome:'SUCCESS'},evidence);
  async function leerExpediente(db, id, publico = false) {
    const [row] = await filas(db, 'SELECT e.id, e.numero, e.tramite_id, e.asunto, e.detalle, e.estado, e.creado_en, t.nombre AS tramite_nombre FROM expedientes e JOIN tramites t ON t.id = e.tramite_id WHERE e.id = ?', [id]);
    if (!row) throw noExiste();
    const events = (await filas(db, 'SELECT estado, comentario, creado_en FROM eventos_expediente WHERE expediente_id = ? ORDER BY creado_en, id LIMIT 500', [id])).map(event => ({ status: event.estado, ...(publico ? {} : { comment: event.comentario }), createdAt: m.iso(event.creado_en) }));
    // El token anónimo solo permite conocer el avance, nunca contenido/contacto.
    if (publico) return { id: row.id, number: row.numero, status: row.estado, events };
    return { id: row.id, number: row.numero, procedureId: row.tramite_id, procedureName: row.tramite_nombre, subject: row.asunto, detail: row.detalle, status: row.estado, createdAt: m.iso(row.creado_en), events };
  }
  async function evento(db, actor, id, status, comment) {
    await db.execute('INSERT INTO eventos_expediente (id, expediente_id, actor_id, estado, comentario) VALUES (?, ?, ?, ?, ?)', [randomUUID(), id, actor ? actorId(actor) : null, status, comment]);
  }
  async function crearExpediente(actor, body, publico = false) {
    m.objeto(body, publico ? ['subject', 'detail', 'contact'] : ['procedureId', 'subject', 'detail']);
    const subject = m.texto(body.subject, 180); const detail = m.texto(body.detail, 10000);
    const contact = publico && body.contact !== undefined ? m.texto(body.contact, 500) : null;
    const procedureId = publico ? null : m.uuid(body.procedureId);
    const token = publico ? randomBytes(32).toString('hex') : null;
    return tx(async db => {
      if (!publico) await validarActor(db, actor);
      // Código reservado del catálogo, nunca un ID de procedimiento arbitrario.
      const [procedure] = publico ? await filas(db, 'SELECT * FROM tramites WHERE codigo = ? AND activo = TRUE AND gratuito = TRUE', ['ACCESO_INFORMACION']) : await filas(db, 'SELECT * FROM tramites WHERE id = ? AND activo = TRUE', [procedureId]);
      if (!procedure) throw noExiste();
      const id = randomUUID(); const number = `SIM-${id}`;
      await db.execute('INSERT INTO expedientes (id, numero, tramite_id, usuario_id, asunto, detalle, contacto_cifrado, seguimiento_hash) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', [id, number, procedure.id, publico ? null : actorId(actor), subject, detail, contact ? JSON.stringify(cripto.cifrar({ contact })) : null, token ? hash(token) : null]);
      await evento(db, publico ? null : actor, id, 'PRESENTADO', 'Solicitud presentada.');
      await auditar(db, actor, 'CASE_CREATED', 'expediente', id, { status: 'PRESENTADO', anonymous: publico });
      if (publico) return { id, number, trackingToken: token, status: 'PRESENTADO' };
      return leerExpediente(db, id);
    });
  }
  async function seguirSolicitud(id, body) {
    m.uuid(id); m.objeto(body, ['trackingToken']);
    if (typeof body.trackingToken !== 'string' || !/^[a-f0-9]{64}$/.test(body.trackingToken)) throw noExiste();
    const [row] = await filas(pool, 'SELECT seguimiento_hash FROM expedientes WHERE id = ? AND usuario_id IS NULL', [id]);
    const expected = row?.seguimiento_hash || '0'.repeat(64);
    if (!timingSafeEqual(Buffer.from(hash(body.trackingToken), 'hex'), Buffer.from(expected, 'hex')) || !row?.seguimiento_hash) throw noExiste();
    return leerExpediente(pool, id, true);
  }
  async function expedientes(actor,input,admin=false){
    if(admin) permiso(actor,'tramites.gestionar');
    const query=consultaMunicipal(input,{statuses:Object.keys(transiciones),fields:['q','status','from','to']});
    const range=rangoSQL(query,'e.creado_en',false),search=buscarSQL(query,['e.numero','e.asunto','t.nombre']);
    const clauses=[...range.clauses,...search.clauses],params=[...range.params,...search.params];
    if(!admin){clauses.push('e.usuario_id=?');params.push(actorId(actor));}
    if(query.status){clauses.push('e.estado=?');params.push(query.status);}
    const rows=await filas(pool,`SELECT e.id FROM expedientes e JOIN tramites t ON t.id=e.tramite_id WHERE ${clauses.length?clauses.join(' AND '):'1=1'} ORDER BY e.creado_en DESC,e.id LIMIT ? OFFSET ?`,[...params,query.limit+1,query.offset]);
    const result=[];for(const row of rows.slice(0,query.limit)) result.push(await leerExpediente(pool,row.id));
    return {items:result,pagination:{limit:query.limit,offset:query.offset,hasMore:rows.length>query.limit}};
  }
  async function obtenerExpediente(actor, id) {
    if (!(await filas(pool, 'SELECT id FROM expedientes WHERE id = ? AND usuario_id = ?', [m.uuid(id), actorId(actor)])).length) throw noExiste();
    return leerExpediente(pool, id);
  }
  async function cambiarEstadoExpediente(actor, id, body, admin = false) {
    m.uuid(id); m.objeto(body, admin ? ['status', 'comment'] : ['comment']);
    if (admin) permiso(actor, 'tramites.gestionar');
    const status = admin ? m.enumeracion(body.status, Object.keys(transiciones)) : 'SUBSANACION';
    const comment = m.texto(body.comment, 1500);
    return tx(async db => {
      await validarActor(db, actor);
      const [row] = await filas(db, 'SELECT id, usuario_id, estado FROM expedientes WHERE id = ? FOR UPDATE', [id]);
      if (!row || (!admin && row.usuario_id !== actorId(actor))) throw noExiste();
      if (!transiciones[row.estado]?.includes(status) || (!admin && row.estado !== 'OBSERVADO')) throw conflicto('Transición de expediente inválida.');
      const [count] = await filas(db, 'SELECT COUNT(*) AS total FROM eventos_expediente WHERE expediente_id = ?', [id]);
      if (Number(count.total) >= 500) throw conflicto('Se alcanzó el límite de eventos del expediente.');
      await db.execute('UPDATE expedientes SET estado = ? WHERE id = ?', [status, id]);
      await evento(db, actor, id, status, comment);
      await auditar(db, actor, 'CASE_STATUS_CHANGED', 'expediente', id, { from: row.estado, to: status });
      return leerExpediente(db, id);
    });
  }
  return {
    metrics: createPublicMetrics(pool),
    catalogoServicios, catalogoTarifas,
    perfil: actor => ({ id: actorId(actor), username: actor.usuario, roles: actor.roles || [] }),
    contribuyentes, obligaciones, obtenerObligacion,
    crearOrden, obtenerOrden, ordenes, simular, confirmarPasarela, pagos, constancia, devolver, conciliar, cotejar,
    resumen, dashboard, reporte, reporteCsv, auditoria,
    conceptos, guardarConcepto, transicionarConcepto, importarObligaciones,
    crearExpediente, seguirSolicitud, expedientes, obtenerExpediente, cambiarEstadoExpediente,
  };
}
