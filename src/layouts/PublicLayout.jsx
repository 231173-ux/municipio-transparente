import { Outlet, useLocation } from "react-router-dom";
import { useEffect, useRef } from "react";
import { portalRoute, usesPublicationData } from "../../shared/portalPages";
import Header from "../components/Header";
import Footer from "../components/Footer";
import DataBoundary from "../components/DataBoundary";
export default function PublicLayout() {
  const {
    pathname, state
  } = useLocation();
  const waitForData = usesPublicationData(pathname) && portalRoute(pathname).path !== "/";
  const anterior = useRef(pathname);
  useEffect(() => {
    if (anterior.current !== pathname || state?.restoreId) {
      const match = [...document.querySelectorAll('main a:not([tabindex="-1"])')].find(link=>
        state?.restoreId && link.pathname===pathname+'/'+state.restoreId);
      if(match) {
        match.focus();
        match.scrollIntoView({block:'center'});
        return;
      }
      window.scrollTo(0, 0);
      document.getElementById("contenido-principal")?.focus({
        preventScroll: true
      });
      anterior.current = pathname;
    }
  }, [pathname, state]);
  return <div className="public-shell">
    <a className="saltar-contenido" href="#contenido-principal">Saltar al contenido</a>
    <Header key={pathname} />
    <main id="contenido-principal" tabIndex={-1}>
      {waitForData ? <DataBoundary><Outlet /></DataBoundary> : <Outlet />}
    </main>
    <Footer />
  </div>;
}
