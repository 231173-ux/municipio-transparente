import WorkspaceSidebar from '../components/WorkspaceSidebar';
import { NavLink, Navigate, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useState } from 'react';
import { usePortal } from '../context/PortalContext';
import Icon from '../components/Icon';
import { esCuentaCiudadana,nombreCiudadano } from '../../shared/citizens';
export default function CitizenLayout() {
  const { sesion, verificandoSesion, cerrarSesion } = usePortal();
  const [error, setError] = useState('');
  const [saliendo, setSaliendo] = useState(false);
  const { pathname, search } = useLocation();
  const result = new URLSearchParams(search).get('resultado');
  const destination = pathname + (['exito','cancelado'].includes(result) ? '?resultado='+result : '');
  const navigate = useNavigate();
  if (verificandoSesion) return <main className="container connection-state" role="status">Verificando sesión…</main>;
  if (!esCuentaCiudadana(sesion)) return <Navigate to="/login" state={{ destination }} replace />;
  return <div className="admin-shell citizen-shell">
    <a className="saltar-contenido" href="#citizen-content">Saltar al contenido</a>
    <WorkspaceSidebar title="Mi cuenta">
      <NavLink className="admin-brand" aria-label="Municipio Transparente, inicio" to="/">Municipio<br /><strong>Transparente.</strong></NavLink>
      <span className="admin-label">MI CUENTA</span>
      <nav aria-label="Cuenta ciudadana">
        <NavLink to="/mi-cuenta" end><Icon name="chart" />Resumen</NavLink>
        <NavLink to="/mi-cuenta/obligaciones"><Icon name="budget" />Mis obligaciones</NavLink>
        <NavLink to="/mi-cuenta/pagos"><Icon name="document" />Mis pagos</NavLink>
        <NavLink to="/mi-cuenta/tramites"><Icon name="document" />Mis trámites</NavLink>
        <NavLink to="/mi-cuenta/perfil"><Icon name="user" />Mi perfil y seguridad</NavLink>
      </nav>
      <div className="admin-sidebar-bottom"><NavLink to="/">← Portal público</NavLink>
        <button className="button" disabled={saliendo} onClick={async () => {
          setSaliendo(true); setError('');
          try { await cerrarSesion(); navigate('/login', { replace: true }); }
          catch (problema) { setError(problema.message); } finally { setSaliendo(false); }
        }}>{saliendo ? 'Cerrando…' : 'Cerrar sesión'}</button>
        {error && <p role="alert" className="error-message">{error}</p>}
      </div>
    </WorkspaceSidebar>
    <div className="admin-workspace"><header className="admin-topbar"><strong>Espacio ciudadano</strong><span>{nombreCiudadano(sesion)}</span></header>
      <main id="citizen-content" tabIndex={-1}><Outlet /></main>
    </div>
  </div>;
}
