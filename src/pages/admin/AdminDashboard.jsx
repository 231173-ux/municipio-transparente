import { Link } from "react-router-dom";
import { usePortal } from "../../context/PortalContext";
import { modulos } from "../../data/modules";
import EncabezadoPagina from "../../components/EncabezadoPagina";
import Icon from "../../components/Icon";
export default function AdminDashboard() {
  const {
    datos
  } = usePortal();
  return <>
    <EncabezadoPagina area="Administración" titulo="Panel de administración" descripcion="Organiza los registros, revisa borradores y decide qué información se publica." />
    <div className="admin-module-grid">{modulos.map(modulo => {
        const publicados = datos[modulo.clave].filter(item => item.publicado).length;
        return <article className="admin-module-card" key={modulo.clave}>
        <span className={`quick-icon tone-${modulo.color}`}>
          <Icon name={modulo.icono} />
        </span>
        <h2>{modulo.nombre}</h2>
        <strong className="admin-count">{datos[modulo.clave].length}</strong>
        <p>{publicados} publicados · {datos[modulo.clave].length - publicados} borradores</p>
        <Link className="text-link" to={`/admin/${modulo.ruta}`}>Gestionar registros →</Link>
      </article>;
      })}</div>
    <div className="admin-guidance">
      <h2>De borrador a información pública</h2>
      <ol>
        <li>Registra la información como borrador.</li>
        <li>Revisa los montos, los detalles y los archivos.</li>
        <li>Publica el registro para mostrarlo en el portal ciudadano.</li>
      </ol>
      <p>Puedes editar una publicación o retirarla para continuar revisándola como borrador.</p>
    </div>
  </>;
}
