import { lazy, Suspense } from 'react';
import PageMetadata from './components/PageMetadata';
import { Route, Routes, Navigate } from "react-router-dom";
import PortalProvider from "./context/PortalProvider";
import PublicLayout from "./layouts/PublicLayout";
import Dashboard from "./pages/public/Dashboard";
import { modulos } from "./data/modules";
import BackendStatus from './components/BackendStatus';

const AdminLayout = lazy(() => import('./layouts/AdminLayout'));
import ModulePage from './pages/public/ModulePage';
const DetailPage = lazy(() => import('./pages/public/DetailPage'));
const SearchPage = lazy(() => import('./pages/public/SearchPage'));
const PaginaProvisional = lazy(() => import('./pages/public/PaginaProvisional'));
const Login = lazy(() => import('./pages/admin/Login'));
const AdminHome = lazy(() => import('./pages/admin/AdminHome'));
const AdminModule = lazy(() => import('./pages/admin/AdminModule'));
const CitizenLayout = lazy(() => import('./layouts/CitizenLayout'));
const CitizenPortal = lazy(() => import('./pages/citizen/CitizenPortal'));
const CitizenLogin = lazy(() => import('./pages/citizen/CitizenLogin'));
const MunicipalAdmin = lazy(() => import('./pages/admin/MunicipalAdmin'));
import MunicipalServices from './pages/public/MunicipalServices';
const PublicRevenue = lazy(() => import('./pages/public/PublicRevenue'));
const AccountProfile = lazy(() => import('./pages/citizen/AccountProfile'));
const AdminAccounts = lazy(() => import('./pages/admin/AdminAccounts'));

export default function App() {
  return <PortalProvider>
    <BackendStatus />
    <PageMetadata />
    <Suspense fallback={<p className="container connection-state" role="status">Cargando página…</p>}>
    <Routes>
      <Route element={<PublicLayout />}>
        <Route index element={<Dashboard />} />
        {modulos.map(modulo => <Route key={modulo.clave} path={modulo.ruta}>
          <Route index element={<ModulePage key={modulo.clave} modulo={modulo} />} />
          <Route path=":id" element={<DetailPage modulo={modulo} />} />
        </Route>)}
        <Route path="buscar" element={<SearchPage />} />
        <Route path="admin/login" element={<Login />} />
        <Route path="login" element={<CitizenLogin />} />
        <Route path="servicios" element={<MunicipalServices />} />
        <Route path="acceso-informacion" element={<MunicipalServices information />} />
        <Route path="transparencia" element={<Dashboard />} />
        <Route path="transparencia/ingresos" element={<PublicRevenue />} />
        <Route path="transparencia/contratos" element={<Navigate to="/contrataciones" replace />} />
        {modulos.map(modulo => <Route key={`transparencia-${modulo.clave}`} path={`transparencia/${modulo.ruta}`}>
          <Route index element={<ModulePage key={modulo.clave} modulo={modulo} />} />
          <Route path=":id" element={<DetailPage modulo={modulo} />} />
        </Route>)}
        <Route path="*" element={<PaginaProvisional titulo="Página no encontrada" descripcion="La dirección no existe. Vuelve al inicio para continuar explorando la información publicada." />} />
      </Route>
      <Route path="admin" element={<AdminLayout />}>
        <Route index element={<AdminHome />} />
        <Route path="pagos" element={<Navigate to="/admin/transacciones" replace />} />
        <Route path="cuentas" element={<AdminAccounts />} />
        <Route path="perfil" element={<AccountProfile />} />
        {['conceptos','obligaciones','transacciones','reportes','auditoria','tramites'].map(section => <Route key={section} path={section} element={<MunicipalAdmin section={section} />} />)}
        {modulos.map(modulo => <Route key={modulo.clave} path={modulo.ruta} element={<AdminModule key={modulo.clave} modulo={modulo} />} />)}
      </Route>
      <Route path="mi-cuenta" element={<CitizenLayout />}>
        <Route index element={<CitizenPortal />} />
        <Route path="perfil" element={<AccountProfile />} />
        {['obligaciones','pagos','tramites'].map(section => <Route key={section} path={section} element={<CitizenPortal section={section} />} />)}
        <Route path="pagos/:id" element={<CitizenPortal section="pagos" />} />
      </Route>
    </Routes>
    </Suspense>
  </PortalProvider>;
}
