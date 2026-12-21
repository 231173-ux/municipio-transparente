import { ApiError } from '../middleware/errors.js';
import { objeto, paginacion, fecha, uuid, texto } from './municipalMappers.js';

export function fechaPeru(epoch=Date.now()) {
  const parts=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:'America/Lima',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date(epoch)).map(part=>[part.type,part.value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
}

export function consultaMunicipal(query = {}, { statuses = [], fields = ['q', 'status', 'from', 'to', 'conceptId'], paging = true } = {}) {
  objeto(query, [...fields, ...(paging ? ['limit', 'offset'] : [])]);
  const result = {};
  for (const key of fields) {
    const value = query[key];
    if (value === undefined || value === '') continue;
    if (typeof value !== 'string') throw new ApiError(400, 'Filtro no válido.');
    if (key === 'status') {
      if (!statuses.includes(value)) throw new ApiError(400, 'Estado de filtro no permitido.');
      result.status = value;
    } else if (key === 'from' || key === 'to') result[key] = fecha(value);
    else if (key === 'conceptId') result[key] = uuid(value);
    else if (key === 'year') {
      if (!/^\d{4}$/.test(value) || Number(value) < 1900 || Number(value) > 2100) throw new ApiError(400, 'Año no válido.');
      result.year = value;
    } else result[key] = texto(value, 100);
  }
  if (result.from && result.to && result.to < result.from) throw new ApiError(400, 'La fecha final debe ser igual o posterior a la inicial.');
  if (paging) [result.limit, result.offset] = paginacion(Object.fromEntries(['limit', 'offset'].filter(k => query[k] !== undefined).map(k => [k, query[k]])));
  return result;
}

// Los usuarios eligen días de Perú; las fechas se almacenan en UTC.
export function rangoSQL(query, column, iso = true) {
  const clauses = [], params = [];
  for (const [key, operator] of [['from', '>='], ['to', '<']]) if (query[key]) {
    const date = new Date(`${query[key]}T00:00:00-05:00`);
    if (key === 'to') date.setUTCDate(date.getUTCDate() + 1);
    const value = date.toISOString();
    clauses.push(`${column} ${operator} ?`);
    params.push(iso ? value : value.slice(0, 19).replace('T', ' '));
  }
  return { clauses, params };
}

export function buscarSQL(query, columns) {
  return query.q ? { clauses: [`(${columns.map(column => `LOCATE(LOWER(?), LOWER(${column})) > 0`).join(' OR ')})`], params: columns.map(() => query.q) } : { clauses: [], params: [] };
}

export function paginaMunicipal(rows, query) {
  return { items: rows.slice(0, query.limit), pagination: { limit: query.limit, offset: query.offset, hasMore: rows.length > query.limit } };
}
