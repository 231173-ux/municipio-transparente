import { ApiError } from '../middleware/errors.js';
import { leerJson } from '../database/connection.js';

export const uuid = value => {
  if (typeof value !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)) throw new ApiError(400, 'Identificador UUID inválido.');
  return value.toLowerCase();
};
export function objeto(value, allowed) {
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).some(key => !allowed.includes(key))) throw new ApiError(400, 'Campos no permitidos.');
  return value;
}
export function texto(value, max, min = 1) {
  if (typeof value !== 'string' || value.trim().length < min || value.length > max || /[<>]/.test(value) || [...value].some(char => char.charCodeAt(0) < 32 && !['\t', '\n', '\r'].includes(char))) throw new ApiError(400, 'Texto inválido o fuera del límite permitido.');
  return value.trim();
}
export function enumeracion(value, options) {
  if (!options.includes(value)) throw new ApiError(400, 'Valor no permitido.');
  return value;
}
export function entero(value, min = 1, max = 1000000000) {
  if (!Number.isSafeInteger(value) || value < min || value > max) throw new ApiError(400, 'Entero fuera del límite permitido.');
  return value;
}
export function fecha(value) {
  if (typeof value !== 'string' || !/^[1-9]\d{3}-\d{2}-\d{2}$/.test(value) || !Number.isFinite(Date.parse(value)) || new Date(value).toISOString().slice(0, 10) !== value) throw new ApiError(400, 'Fecha inválida.');
  return value;
}
export function paginacion(query = {}) {
  objeto(query, ['limit', 'offset']);
  const parse = (value, fallback, max) => value === undefined ? fallback : typeof value === 'string' && /^\d{1,7}$/.test(value) ? entero(Number(value), 0, max) : entero(value, 0, max);
  return [entero(parse(query.limit, 50, 100), 1, 100), parse(query.offset, 0, 1000000)];
}
export const dia = value => value instanceof Date ? value.toISOString().slice(0, 10) : String(value).slice(0, 10);
export const iso = value => value instanceof Date ? value.toISOString() : value;
export function dinero(value) {
  const number = Number(value);
  if (!Number.isSafeInteger(number) || number < 0) throw new ApiError(409, 'Importe inconsistente.');
  return number;
}
export const contribuyente = row => ({ id: row.id, name: row.nombre, reference: row.referencia });
export const concepto = row => ({ id: row.id, code: row.codigo, name: row.nombre, type: row.tipo, category: row.categoria, authority: row.autoridad, scope: row.ambito, legalBasis: row.fundamento, sourceUrl: row.fuente_url, validFrom: dia(row.vigente_desde), validUntil: row.vigente_hasta ? dia(row.vigente_hasta) : null, status: row.estado, partialAllowed: Boolean(row.permite_parcial), payOnline: Boolean(row.pago_en_linea), version: row.version, createdBy: row.creado_por, approvedBy: row.aprobado_por, environment: row.ambiente });
export const obligacion = row => ({ id: row.id, taxpayerId: row.contribuyente_id, conceptId: row.concepto_id, conceptCode: row.codigo, conceptName: row.nombre, period: row.periodo, principal: dinero(row.principal), charges: dinero(row.recargos), discounts: dinero(row.descuentos), total: dinero(row.total), balance: dinero(row.saldo), dueDate: dia(row.vencimiento), status: row.estado, legalBasis: row.fundamento, environment: row.ambiente, ...(row.contribuyente_nombre ? { taxpayerName: row.contribuyente_nombre } : {}) });
export const servicio = row => ({ id: row.id, code: row.codigo, name: row.nombre, description: row.descripcion, requirements: leerJson(row.requisitos), timeframe: row.plazo, free: Boolean(row.gratuito), legalBasis: row.fundamento });
export const pago = row => ({ id: row.id, orderId: row.orden_id, amount: dinero(row.monto), currency: row.moneda, status: row.estado, refundedAt: row.refund_date ? iso(row.refund_date) : null, confirmedAt: iso(row.confirmado_en), reconciled: Boolean(row.conciliado), receiptId: row.constancia_id, environment: row.ambiente,paymentMethod:row.metodo_pago||'LOCAL',paymentSource:row.origen_pago||'SIMULATION',items:row.partidas?leerJson(row.partidas):[] });
export function csv(rows) {
  return '\uFEFF' + rows.map(row => row.map(value => {
    let cell = String(value ?? '');
    if (/^[\s]*[=+@-]/.test(cell) || /^[\t\r\n]/.test(cell)) cell = "'" + cell;
    return '"' + cell.replaceAll('"', '""') + '"';
  }).join(',')).join('\r\n');
}
