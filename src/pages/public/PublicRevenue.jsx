import { useMunicipalResource } from '../../services/municipal';
import { MunicipalPage, Resource, Metrics } from '../../components/MunicipalUI';
export default function PublicRevenue() {
  const resource = useMunicipalResource('/public/summary');
  return <MunicipalPage title="Ingresos agregados"><p>Consulta los importes agregados de obligaciones y pagos registrados, sin información individual de contribuyentes.</p><Resource resource={resource}><Metrics data={resource.data} /></Resource></MunicipalPage>;
}
