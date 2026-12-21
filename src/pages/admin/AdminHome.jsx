import { usePortal } from '../../context/PortalContext';
import AdminDashboard from './AdminDashboard';
import MunicipalAdmin from './MunicipalAdmin';
export default function AdminHome() {
  const { sesion } = usePortal();
  if (sesion?.permisos?.includes('reportes.leer')) return <MunicipalAdmin section="resumen" />;
  if (sesion?.permisos?.includes('tramites.gestionar')) return <MunicipalAdmin section="tramites" />;
  return <AdminDashboard />;
}
