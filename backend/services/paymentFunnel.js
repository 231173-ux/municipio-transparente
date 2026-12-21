// Las tres tablas tienen como máximo una fila por orden. No se unen las líneas
// de deuda ni los intentos de pago para evitar duplicar cestas o reintentos.
const fields = ['orders', 'sessions', 'confirmed', 'pending', 'closed'];

function stageRates(counts) {
  const rate = (value, total) => total ? Math.round(10000 * value / total) / 100 : null;
  return {
    ...counts,
    startRate: rate(counts.sessions, counts.orders),
    approvalRate: rate(counts.confirmed, counts.sessions),
    completionRate: rate(counts.confirmed, counts.orders),
  };
}

export function paymentFunnel(rows) {
  const byProvider = rows.map(row => ({
    provider: row.provider,
    ...stageRates(Object.fromEntries(fields.map(field => [field, Number(row[field])]))),
  }));
  const totals = Object.fromEntries(fields.map(field => [field, byProvider.reduce((n, row) => n + row[field], 0)]));
  return { ...stageRates(totals), byProvider };
}

export async function readPaymentFunnel(db, filter, params) {
  const [rows] = await db.execute(`SELECT o.metodo_pago AS provider, COUNT(*) AS orders,
    COUNT(c.proveedor_id) AS sessions,
    COUNT(CASE WHEN p.estado='CONFIRMED' AND c.proveedor_id IS NOT NULL THEN 1 END) AS confirmed,
    COUNT(CASE WHEN o.estado='PENDING' THEN 1 END) AS pending,
    COUNT(CASE WHEN o.estado IN ('FAILED','EXPIRED','CANCELLED') THEN 1 END) AS closed
    FROM ordenes_municipales o
    LEFT JOIN checkout_municipal c ON c.orden_id=o.id AND c.proveedor=o.metodo_pago
    LEFT JOIN pagos_municipales p ON p.orden_id=o.id
    WHERE o.ambiente='SIMULATION' AND o.origen_pago <> 'ACADEMIC_SEED'
      AND o.metodo_pago IN ('STRIPE','PAYPAL') ${filter}
    GROUP BY o.metodo_pago ORDER BY o.metodo_pago`, params);
  return paymentFunnel(rows);
}
