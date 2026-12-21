import { events, sections } from '../../shared/publicMetrics.js';
import { ApiError } from '../middleware/errors.js';
import { objeto, enumeracion } from './municipalMappers.js';
import { consultaMunicipal, fechaPeru } from './municipalQuery.js';

export function createPublicMetrics(pool) {
  return {
    async count(input) {
      objeto(input, ['event', 'section', 'consent']);
      if (input.consent !== true) throw new ApiError(400, 'Falta autorización para las estadísticas.');
      const event = enumeracion(input.event, Object.keys(events));
      const section = enumeracion(input.section, Object.keys(sections));
      await pool.execute(
        'INSERT INTO metricas_publicas (dia, seccion, evento, cantidad) VALUES (?, ?, ?, 1) ON DUPLICATE KEY UPDATE cantidad=cantidad+1',
        [fechaPeru(), section, event]);
    },
    async report(actor, input) {
      if (!actor?.permisos?.includes('reportes.leer')) throw new ApiError(403, 'Sin permiso para consultar reportes.');
      const { from, to } = consultaMunicipal(input, { fields: ['from', 'to'], paging: false });
      const [rows] = await pool.execute(
        'SELECT seccion AS section, evento AS event, SUM(cantidad) AS total FROM metricas_publicas WHERE dia BETWEEN ? AND ? GROUP BY seccion, evento',
        [from || '1000-01-01', to || '9999-12-31']);
      return rows.map(row => ({ ...row, total: Number(row.total) }));
    },
  };
}
