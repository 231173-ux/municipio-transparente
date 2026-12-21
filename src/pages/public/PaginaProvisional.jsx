import { Link } from "react-router-dom";
import EncabezadoPagina from "../../components/EncabezadoPagina";
export default function PaginaProvisional({
  titulo,
  descripcion
}) {
  return <div className="container internal-page">
    <EncabezadoPagina titulo={titulo} descripcion={descripcion} />
    <Link className="button button-primary" to="/">Volver al inicio →</Link>
  </div>;
}
