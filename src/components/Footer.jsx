import { Link } from "react-router-dom";
import PublicMetrics from "./PublicMetrics";
import { modulos } from "../data/modules";
export default function Footer() {
  return <footer className="site-footer">
    <div className="container footer-top">
      <div>
        <p className="footer-brand">Municipio Transparente<span>.</span></p>
        <p>Presupuesto, obras y servicios para la ciudadanía.</p>
      </div>
      <nav aria-label="Navegación del pie de página">{modulos.map(modulo => <Link key={modulo.clave} to={`/${modulo.ruta}`}>{modulo.nombre}</Link>)}<Link to="/transparencia/ingresos">Ingresos agregados</Link><Link to="/acceso-informacion">Solicitar información</Link><Link to="/servicios">Servicios y requisitos</Link></nav>
    </div>
    <div className="container footer-bottom">
      <PublicMetrics />
      <span>Portal independiente · Información referencial sin validez oficial.</span>
    </div>
  </footer>;
}
