import { Link, useLocation, useParams } from "react-router-dom";
import { usePortal } from "../../context/PortalContext";
import { calcularEjecucion, fechaCorta, moneda, porcentaje, tituloRegistro } from "../../utils/formatters";
import useObjectUrl from "../../hooks/useObjectUrl";
import EncabezadoPagina from "../../components/EncabezadoPagina";
import EmptyState from "../../components/EmptyState";
import StatusBadge from "../../components/StatusBadge";
import BarraProgreso from "../../components/BarraProgreso";
import { ProjectArt } from "../../components/ProjectCard";
import FilePreview from "../../components/FilePreview";
import Icon from "../../components/Icon";
import { urlDescarga } from "../../services/api";
export default function DetailPage({
  modulo
}) {
  const {
    id
  } = useParams();
  const {
    datos
  } = usePortal();
  const {state} = useLocation();
  const back = '/' + modulo.ruta + (state?.filters?.startsWith('?') ? state.filters : '');
  const item = datos[modulo.clave].find(registro => String(registro.id) === id && registro.publicado);
  const temporal = useObjectUrl(item?.archivo);
  const url = item?.archivo ? temporal : item?.archivoUrl;
  if (!item) return <div className="container internal-page">
    <EncabezadoPagina titulo="Información no disponible" descripcion="El registro no existe o no está publicado." />
    <EmptyState titulo="No se puede consultar este registro" descripcion="Consulta los registros disponibles en el listado público." />
    <Link className="button button-primary" to={`/${modulo.ruta}`}>Volver a {modulo.nombre}</Link>
  </div>;
  return <div className="container internal-page">
    <Link className="back-link" to={back} state={{restoreId:id}}>← Volver a {modulo.nombre}</Link>
    <EncabezadoPagina titulo={tituloRegistro(item)} descripcion={item.descripcion} />
    <div className="detail-layout">
      <section className="detail-panel">
        <StatusBadge estado={item.estado || "Publicado"} />
        <dl className="detail-facts">
          <div>
            <dt>Año</dt>
            <dd>{item.anio}</dd>
          </div>
          <div>
            <dt>Categoría</dt>
            <dd>{item.categoria}</dd>
          </div>
          {item.ubicacion && <div>
            <dt>Ubicación</dt>
            <dd>{item.ubicacion}</dd>
          </div>}
          {item.proveedor && <div>
            <dt>Proveedor</dt>
            <dd>{item.proveedor}</dd>
          </div>}
          {item.codigo && <div>
            <dt>Código del proceso</dt>
            <dd>{item.codigo}</dd>
          </div>}
          {item.fecha && <div>
            <dt>Fecha de publicación</dt>
            <dd>{fechaCorta(item.fecha)}</dd>
          </div>}
          {item.formato && <div>
            <dt>Formato</dt>
            <dd>{item.formato}</dd>
          </div>}
          {modulo.clave === "obras" && <div>
            <dt>Presupuesto de la obra</dt>
            <dd>{moneda(item.presupuesto)}</dd>
          </div>}
          {modulo.clave === "contrataciones" && <div>
            <dt>Monto del proceso</dt>
            <dd>{moneda(item.monto)}</dd>
          </div>}
          {modulo.clave === "presupuestos" && <>
            <div>
              <dt>Presupuesto asignado</dt>
              <dd>{moneda(item.asignado)}</dd>
            </div>
            <div>
              <dt>Presupuesto ejecutado</dt>
              <dd>{moneda(item.ejecutado)}</dd>
            </div>
          </>}
        </dl>
        {modulo.clave === "obras" && <>
          <div className="progress-label">
            <h2>Avance físico</h2>
            <strong>{item.avance}%</strong>
          </div>
          <BarraProgreso valor={item.avance} etiqueta="Avance físico de la obra" />
        </>}
        {modulo.clave === "presupuestos" && <>
          <div className="progress-label">
            <h2>Ejecución presupuestal</h2>
            <strong>{porcentaje(calcularEjecucion(item.asignado, item.ejecutado))}%</strong>
          </div>
          <BarraProgreso valor={calcularEjecucion(item.asignado, item.ejecutado)} etiqueta="Ejecución presupuestal" />
        </>}
        {modulo.clave === "documentos" && url && <a className="button button-primary" href={urlDescarga(url)} download={item.archivoNombre}><Icon name="download" />Descargar archivo</a>}
        <p className="content-note">Consulta los registros relacionados desde el listado del módulo.</p>
      </section>
      <section className="detail-visual" aria-label="Información complementaria">{modulo.clave === "obras" ? <ProjectArt tipo={item.visual} detail /> : modulo.clave === "documentos" ? <FilePreview formato={item.formato} url={url} titulo={item.titulo} /> : <div className="detail-explainer">
          <Icon name={modulo.icono} width="56" height="56" />
          <h2>Información abierta, contexto claro.</h2>
          <p>{modulo.clave === "presupuestos" ? "El porcentaje de ejecución compara el monto ejecutado con el presupuesto asignado a esta categoría." : "Cada proceso muestra su monto, etapa y proveedor para facilitar el seguimiento de las contrataciones."}</p>
        </div>}</section>
    </div>
  </div>;
}
