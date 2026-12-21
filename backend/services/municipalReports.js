import { ApiError } from '../middleware/errors.js';
import { consultaMunicipal, rangoSQL } from './municipalQuery.js';
import { readPaymentFunnel } from './paymentFunnel.js';
import { dinero, csv } from './municipalMappers.js';

export function crearReportesMunicipales(pool) {
  const parse = query => consultaMunicipal(query, { fields: ['from', 'to', 'conceptId'], paging: false });
  const authorized = actor => { if (!actor?.permisos?.includes('reportes.leer')) throw new ApiError(403, 'No tienes permiso para consultar reportes.'); };
  async function snapshot(work) {
    const db = await pool.getConnection();
    try {
      await db.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ');
      await db.beginTransaction();
      const result = await work(db); await db.commit(); return result;
    } catch (error) { await db.rollback(); throw error; }
    finally { db.release(); }
  }
  async function amounts(db, query) {
    const issuedRange = rangoSQL(query, 'o.creada_en', false);
    const paidRange = rangoSQL(query, 'p.confirmado_en');
    const concept = query.conceptId ? ' AND c.id = ?' : '';
    const conceptParams = query.conceptId ? [query.conceptId] : [];
    const [concepts] = await db.execute("SELECT id,codigo,nombre FROM conceptos_cobro WHERE ambiente='SIMULATION' ORDER BY codigo");
    const [debts] = await db.execute(`SELECT o.concepto_id, SUM(o.total) AS issued, SUM(o.saldo) AS pending FROM obligaciones o JOIN conceptos_cobro c ON c.id=o.concepto_id WHERE c.ambiente='SIMULATION' AND o.estado<>'CANCELLED'${concept}${issuedRange.clauses.map(s => ` AND ${s}`).join('')} GROUP BY o.concepto_id`, [...conceptParams, ...issuedRange.params]);
    const [payments] = await db.execute(`SELECT o.concepto_id, SUM(a.monto) AS confirmed, SUM(CASE WHEN p.conciliado THEN a.monto ELSE 0 END) AS reconciled FROM aplicaciones_pago a JOIN pagos_municipales p ON p.id=a.pago_id JOIN obligaciones o ON o.id=a.obligacion_id JOIN conceptos_cobro c ON c.id=o.concepto_id WHERE p.estado='CONFIRMED' AND c.ambiente='SIMULATION'${concept}${paidRange.clauses.map(s => ` AND ${s}`).join('')} GROUP BY o.concepto_id`, [...conceptParams, ...paidRange.params]);
    const debtMap = new Map(debts.map(d => [d.concepto_id, d])), paymentMap = new Map(payments.map(p => [p.concepto_id, p]));
    const perConcept = concepts.filter(c => !query.conceptId || query.conceptId===c.id).map(c => ({ code: c.codigo, name: c.nombre, issued: dinero(debtMap.get(c.id)?.issued || 0), pending: dinero(debtMap.get(c.id)?.pending || 0), confirmed: dinero(paymentMap.get(c.id)?.confirmed || 0), reconciled: dinero(paymentMap.get(c.id)?.reconciled || 0) }));
    const metrics = Object.fromEntries(['issued', 'confirmed', 'reconciled', 'pending'].map(key => [key, dinero(perConcept.reduce((sum, c) => sum + c[key], 0))]));
    const [origins] = await db.execute(`SELECT ord.origen_pago AS source,p.estado AS status,
      COUNT(DISTINCT p.id) AS quantity,SUM(a.monto) AS amount
      FROM aplicaciones_pago a JOIN pagos_municipales p ON p.id=a.pago_id
      JOIN ordenes_municipales ord ON ord.id=p.orden_id
      JOIN obligaciones o ON o.id=a.obligacion_id JOIN conceptos_cobro c ON c.id=o.concepto_id
      WHERE c.ambiente='SIMULATION'${concept}${paidRange.clauses.map(s=>' AND '+s).join('')}
      GROUP BY ord.origen_pago,p.estado ORDER BY ord.origen_pago,p.estado`, [...conceptParams,...paidRange.params]);
    const sources=origins.map(row=>({...row,quantity:Number(row.quantity),amount:dinero(row.amount)}));
    return { ...metrics, sources, environment: 'SIMULATION', perConcept, availableConcepts: concepts.map(c=>({id:c.id,code:c.codigo,name:c.nombre})) };
  }
  async function distribution(db, query) {
    const range = rangoSQL(query, 'o.creada_en');
    const concept = query.conceptId ? ' AND EXISTS (SELECT 1 FROM orden_detalles d JOIN obligaciones b ON b.id=d.obligacion_id WHERE d.orden_id=o.id AND b.concepto_id=?)' : '';
    const filter = concept + range.clauses.map(clause => ' AND ' + clause).join('');
    const params = [...(query.conceptId ? [query.conceptId] : []), ...range.params];
    const funnel = await readPaymentFunnel(db, filter, params);
    const [orders] = await db.execute(`SELECT o.estado AS status,COUNT(*) AS count FROM ordenes_municipales o WHERE o.ambiente='SIMULATION'${filter} GROUP BY o.estado ORDER BY o.estado`, params);
    const caseRange = rangoSQL(query, 'creado_en', false);
    const [cases] = await db.execute(`SELECT estado AS status,COUNT(*) AS count FROM expedientes WHERE 1=1${caseRange.clauses.map(s => ` AND ${s}`).join('')} GROUP BY estado ORDER BY estado`, caseRange.params);
    return { funnel, ordersByStatus: orders.map(r => ({ ...r, count: Number(r.count) })), caseCounts: cases.map(r => ({ ...r, count: Number(r.count) })) };
  }
  async function reporte(actor, input = {}) {
    authorized(actor); const query = parse(input);
    return snapshot(async db => ({ ...await amounts(db, query), ...await distribution(db, query), filters: query, timezone: 'America/Lima', generatedAt: new Date().toISOString(), pendingBasis: 'Saldo actual de obligaciones emitidas en el periodo seleccionado' }));
  }
  return {
    async resumen(input = {}) {
      const query = parse(input);
      const result = await snapshot(db => amounts(db, query));
      return Object.fromEntries(['issued', 'confirmed', 'reconciled', 'pending', 'sources', 'environment'].map(k => [k, result[k]]));
    },
    dashboard: reporte,
    reporte,
    async reporteCsv(actor, query) {
      const report = await reporte(actor, query);
      return csv([['Municipio Transparente · Informe sin valor oficial', 'PEN', 'Importes en céntimos'], ['Desde', report.filters.from || 'Inicio', 'Hasta', report.filters.to || 'Actualidad', 'America/Lima'], ['Base de saldo pendiente', report.pendingBasis], ['Emitido', 'Confirmado', 'Conciliado', 'Pendiente'], [report.issued, report.confirmed, report.reconciled, report.pending], ['Código', 'Concepto', 'Emitido', 'Confirmado', 'Conciliado', 'Pendiente'], ...report.perConcept.map(c => [c.code, c.name, c.issued, c.confirmed, c.reconciled, c.pending]),
        ['Pagos por fecha de confirmación original','Estado actual','Cantidad','Importe en céntimos'],
        ...report.sources.map(row=>[row.source,row.status,row.quantity,row.amount]),
        ['Pagos en línea por fecha de creación de orden', 'Sin historial inicial ni registros locales'],
        ['Pasarela', 'Órdenes', 'Sesiones de pago', 'Confirmadas', 'Pendientes', 'Cerradas sin pago', 'Finalización (%)'],
        ...[...report.funnel.byProvider, report.funnel].map(row => [row.provider || 'Total', row.orders, row.sessions, row.confirmed, row.pending, row.closed, row.completionRate ?? 'Sin datos']),
      ]);
    }
  };
}
