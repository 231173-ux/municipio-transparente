import WorkspaceSidebar from '../components/WorkspaceSidebar';
import { Navigate, NavLink, Outlet, useNavigate } from "react-router-dom";
import { usePortal } from "../context/PortalContext";
import { modulos } from "../data/modules";
import Icon from "../components/Icon";
import DataBoundary from "../components/DataBoundary";
import { useState } from "react";
import { esPersonal, puede } from '../utils/access';
export default function AdminLayout() {
  const {
    sesion,
    verificandoSesion,
    cerrarSesion
  } = usePortal();
  const navigate = useNavigate();
  const [cerrando, setCerrando] = useState(false);
  const [errorSalida, setErrorSalida] = useState("");
  if (verificandoSesion) return <main className="container connection-state" role="status">Verificando sesión…</main>;
  if (!sesion) return <Navigate to="/admin/login" replace />;
  if (!esPersonal(sesion)) return <Navigate to="/mi-cuenta" replace />;
  return <div className="admin-shell">
    <a className="saltar-contenido" href="#admin-content">Saltar al contenido</a>
    <WorkspaceSidebar title="Administración">
      <NavLink to="/" className="admin-brand" aria-label="Municipio Transparente, inicio">Municipio<br /><strong>Transparente.</strong></NavLink>
      <span className="admin-label">ADMINISTRACIÓN</span>
      <nav aria-label="Administración">
        <NavLink to="/admin" end><Icon name="chart" />Resumen</NavLink>
        {puede(sesion,'cuentas.gestionar')&&<NavLink to="/admin/cuentas"><Icon name="user" />Cuentas y accesos</NavLink>}
        <NavLink to="/admin/perfil"><Icon name="user" />Mi perfil y seguridad</NavLink>
        {[["conceptos","Conceptos de cobro","conceptos.leer"],["obligaciones","Obligaciones","obligaciones.leer"],["transacciones","Transacciones","pagos.leer"],["tramites","Trámites","tramites.gestionar"],["reportes","Reportes","reportes.leer"],["auditoria","Auditoría","auditoria.leer"]].filter(([, , permiso]) => puede(sesion, permiso)).map(([ruta, nombre]) => <NavLink key={ruta} to={`/admin/${ruta}`}><Icon name="file" />{nombre}</NavLink>)}
        {puede(sesion, 'transparencia.leer') && modulos.map(modulo => <NavLink key={modulo.clave} to={`/admin/${modulo.ruta}`}>
          <Icon name={modulo.icono} />
          {modulo.nombre}
        </NavLink>)}
      </nav>
      <div className="admin-sidebar-bottom">
        <NavLink to="/">← Ver portal público</NavLink>
        <button className="button" disabled={cerrando} onClick={async () => {
          setCerrando(true);
          setErrorSalida("");
          try {
            await cerrarSesion();
            navigate("/admin/login", { replace: true });
          } catch (error) {
            setErrorSalida(error.message);
          } finally {
            setCerrando(false);
          }
        }}>{cerrando ? "Cerrando…" : "Cerrar sesión"}</button>
        {errorSalida && <p className="error-message" role="alert">{errorSalida}</p>}
      </div>
    </WorkspaceSidebar>
    <div className="admin-workspace">
      <header className="admin-topbar">
        <strong>Espacio de gestión</strong>
        <span>{sesion.usuario} · Administración</span></header>
      <main id="admin-content" tabIndex={-1}>
        <p className="notice">Administra información, revisiones y movimientos según los permisos de tu cuenta.</p>
        <DataBoundary><Outlet /></DataBoundary>
      </main>
    </div>
  </div>;
}
