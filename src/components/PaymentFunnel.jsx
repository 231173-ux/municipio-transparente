import { paymentMethods } from '../../shared/municipalPayments';
import BarraProgreso from './BarraProgreso';

const formatRate = value => value == null ? 'Sin datos' : value.toLocaleString('es-PE', { maximumFractionDigits: 2 }) + ' %';

export default function PaymentFunnel({ data }) {
  if (!data) return null;
  const stages = [
    ['Órdenes creadas', data.orders, 100, 'Inicio del pago en línea'],
    ['Sesiones de pago', data.sessions, data.startRate, 'de las órdenes creadas'],
    ['Pagos confirmados', data.confirmed, data.approvalRate, 'de las sesiones de pago'],
  ];
  return <section className="municipal-card payment-funnel" aria-labelledby="funnel-title">
    <header>
      <div><h2 id="funnel-title">Seguimiento del pago en línea</h2>
        <p>Órdenes creadas en el periodo seleccionado. Se excluyen el historial inicial y los registros locales.</p>
      </div>
      {data.orders > 0 && <div className="funnel-rate"><strong>{formatRate(data.completionRate)}</strong>Finalización</div>}
    </header>
    {data.orders === 0 ? <p className="municipal-empty">No hay órdenes en línea con estos filtros.</p> : <>
      <ol>{stages.map(([label, count, rate, detail], index) => <li key={label}>
        <div><strong>{label}</strong><b>{count}</b></div>
        <BarraProgreso valor={count / data.orders * 100} etiqueta={label + ' sobre el total de órdenes'} />
        <small>{index === 0 ? detail : rate == null ? 'Sin sesiones' : formatRate(rate) + ' ' + detail}</small>
      </li>)}</ol>
      <div className="municipal-table" tabIndex={0} role="region" aria-label="Comparación por medio de pago">
        <table><caption>Resultados por pasarela</caption>
          <thead><tr>{['Pasarela', 'Órdenes', 'Sesiones', 'Confirmadas', 'Pendientes', 'Cerradas sin pago', 'Finalización'].map(name => <th scope="col" key={name}>{name}</th>)}</tr></thead>
          <tbody>{data.byProvider.map(row => <tr key={row.provider}>
            <th scope="row">{paymentMethods[row.provider]}</th>
            <td>{row.orders}</td><td>{row.sessions}</td><td>{row.confirmed}</td><td>{row.pending}</td><td>{row.closed}</td>
            <td><strong>{formatRate(row.completionRate)}</strong></td>
          </tr>)}</tbody>
        </table>
      </div>
      <p>La finalización compara pagos confirmados con órdenes creadas. Una orden pendiente aún puede completarse. Cada orden cuenta una sola vez, incluso si incluye varios conceptos.</p>
    </>}
  </section>;
}
