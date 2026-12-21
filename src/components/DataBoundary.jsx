import { modulos } from "../data/modules";
import { usePortal } from "../context/PortalContext";

export default function DataBoundary({ children, embedded = false }) {
  const { cargando, errorCarga, faltantes, reintentar, reintentando } = usePortal();
  if (cargando) return <section className="container connection-state" role="status" aria-live="polite" aria-busy="true">
    <p className="eyebrow">MUNICIPIO TRANSPARENTE</p>
    <p className="connection-title">Cargando información…</p>
    <p>Estamos consultando los registros del portal.</p>
  </section>;
  const Heading = embedded ? "h2" : "h1";
  if (errorCarga) return <section className="container connection-state">
    <Heading>{errorCarga.startsWith('Backend desactivado.') ? 'Backend desactivado' : 'No pudimos cargar la información'}</Heading>
    <p role="alert">{errorCarga}</p>
    <button className="button button-primary" onClick={reintentar}>Reintentar</button>
  </section>;
  if (faltantes.length) return <>
    <div className="container partial-alert" role="status">
      No se pudo consultar {modulos.filter(m=>faltantes.includes(m.clave)).map(m=>m.nombre).join(', ')}. Los resultados son parciales.
      <button className="button button-outline" disabled={reintentando} onClick={reintentar}>{reintentando ? "Consultando…" : "Reintentar consulta"}</button>
    </div>
    {children}
  </>;
  return children;
}
