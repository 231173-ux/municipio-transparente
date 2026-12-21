import { events, sections } from '../../shared/publicMetrics';
import { useMunicipalResource } from '../services/municipal';
import { Resource } from './MunicipalUI';

export default function UsageReport({ filters }) {
  const params = new URLSearchParams(filters);
  params.delete('conceptId');
  const resource = useMunicipalResource('/admin/reports/usage?' + params);
  const rows = new Map();
  for (const { section, event, total } of resource.data || []) {
    if (!rows.has(section)) rows.set(section, {});
    rows.get(section)[event] = total;
  }
  return <section className="municipal-card">
    <h2>Uso del portal público</h2>
    <p className="form-help">Eventos autorizados por los visitantes durante el periodo elegido. Se cuentan acciones, no personas. El filtro de concepto solo se aplica a los pagos.</p>
    <Resource resource={resource}>
      {rows.size ? <div className="municipal-table" tabIndex={0} role="region" aria-label="Actividad por sección">
        <table><caption>Acciones por sección de origen</caption>
          <thead><tr><th scope="col">Sección</th>{Object.values(events).map(name => <th key={name} scope="col">{name}</th>)}</tr></thead>
          <tbody>{[...rows].sort((a, b) => (b[1].page_view || 0) - (a[1].page_view || 0)).map(([section, values]) =>
            <tr key={section}><th scope="row">{sections[section]}</th>
              {Object.keys(events).map(event => <td key={event}>{values[event] || 0}</td>)}
            </tr>)}</tbody>
        </table>
      </div> : <p className="municipal-empty">Todavía no hay actividad registrada en este periodo.</p>}
    </Resource>
  </section>;
}
