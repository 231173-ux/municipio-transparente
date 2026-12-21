
import { Link, useLocation, useSearchParams } from "react-router-dom";
import { usePortal } from "../../context/PortalContext";
import { coincideBusqueda, moneda, porcentaje, calcularEjecucion } from "../../utils/formatters";
import EncabezadoPagina from "../../components/EncabezadoPagina";
import SearchFilters from "../../components/SearchFilters";
import EmptyState from "../../components/EmptyState";
import ProjectCard from "../../components/ProjectCard";
import DocumentCard from "../../components/DocumentCard";
import StatusBadge from "../../components/StatusBadge";
import BarraProgreso from "../../components/BarraProgreso";
export default function ModulePage({
  modulo
}) {
  const {
    datos
  } = usePortal();
  const {search} = useLocation();
  const [params, setParams] = useSearchParams();
  const consulta = params.get('q') || '';
  const anio = params.get('anio') || '';
  const categoria = params.get('categoria') || '';
  function update(key,value) {
    const next = new URLSearchParams(params);
    if (value) next.set(key,value); else next.delete(key);
    setParams(next,{replace:true});
  }
  const publicados = datos[modulo.clave].filter(item => item.publicado);
  const campoFiltro = ["obras", "contrataciones"].includes(modulo.clave) ? "estado" : "categoria";
  const anios = [...new Set(publicados.map(item => item.anio))].sort((a, b) => b - a);
  const categorias = [...new Set(publicados.map(item => item[campoFiltro]))].sort();
  const resultados = publicados.filter(item => coincideBusqueda(item, consulta) && (!anio || item.anio === Number(anio)) && (!categoria || item[campoFiltro] === categoria));
  const reset = () => setParams({}, {replace:true});
  const asignado = resultados.reduce((total, item) => total + (item.asignado || 0), 0);
  const ejecutado = resultados.reduce((total, item) => total + (item.ejecutado || 0), 0);
  return <div className="container internal-page">
    <Link className="back-link" to="/">← Inicio</Link>
    <EncabezadoPagina titulo={modulo.nombre} descripcion={modulo.detalle} />
    <SearchFilters consulta={consulta} onConsulta={v=>update('q',v)} anio={anio} onAnio={v=>update('anio',v)} anios={anios} categoria={categoria} onCategoria={v=>update('categoria',v)} categorias={categorias} etiquetaCategoria={campoFiltro === "estado" ? "Estado" : "Categoría"} onReset={reset} />
    <p className="result-count" role="status">{resultados.length} {resultados.length === 1 ? "registro publicado" : "registros publicados"}</p>
    {!resultados.length ? <EmptyState onReset={reset} /> : <>
      {modulo.clave === "presupuestos" && <>
        <div className="budget-summary">
          <div>
            <span>Asignado en los resultados</span>
            <strong>{moneda(asignado)}</strong>
          </div>
          <div>
            <span>Total ejecutado</span>
            <strong>{moneda(ejecutado)}</strong>
          </div>
          <div>
            <span>Ejecución</span>
            <strong>{porcentaje(calcularEjecucion(asignado, ejecutado))}%</strong>
          </div>
        </div>
        <p className="table-hint">En pantallas pequeñas, desliza la tabla para consultar todas las columnas →</p>
        <div className="table-scroll" role="region" aria-label="Presupuestos publicados" tabIndex={0}>
          <table>
            <caption className="solo-lectores">Presupuesto por categoría y año</caption>
            <thead>
              <tr>
                <th scope="col">Categoría</th>
                <th scope="col">Año</th>
                <th scope="col">Asignado</th>
                <th scope="col">Ejecutado</th>
                <th scope="col">Ejecución</th>
                <th scope="col">Consulta</th>
              </tr>
            </thead>
            <tbody>{resultados.map(item => <tr key={item.id}>
                <th scope="row">{item.categoria}</th>
                <td>{item.anio}</td>
                <td>{moneda(item.asignado)}</td>
                <td>{moneda(item.ejecutado)}</td>
                <td>
                  <div className="table-progress">
                    <span>{porcentaje(calcularEjecucion(item.asignado, item.ejecutado))}%</span>
                    <BarraProgreso valor={calcularEjecucion(item.asignado, item.ejecutado)} etiqueta={`Ejecución ${item.categoria}`} />
                  </div>
                </td>
                <td>
                  <Link state={{filters:search}} className="text-link" to={`/presupuesto/${item.id}`} aria-label={`Ver detalle de ${item.categoria}, ${item.anio}`}>Ver detalle →</Link>
                </td>
              </tr>)}</tbody>
          </table>
        </div>
      </>}
      {modulo.clave === "obras" && <div className="cards-grid">{resultados.map(obra => <ProjectCard key={obra.id} obra={obra} headingLevel={2} />)}</div>}
      {modulo.clave === "documentos" && <div className="cards-grid">{[...resultados].sort((a, b) => b.fecha.localeCompare(a.fecha)).map(documento => <DocumentCard key={documento.id} documento={documento} headingLevel={2} />)}</div>}
      {modulo.clave === "contrataciones" && <div className="cards-grid">{resultados.map(item => <article className="contract-card" key={item.id}>
          <div className="card-meta">
            <span>{item.codigo}</span>
            <StatusBadge estado={item.estado} />
          </div>
          <h2>
            <Link state={{filters:search}} to={`/contrataciones/${item.id}`}>{item.nombre}</Link>
          </h2>
          <p>{item.categoria} · {item.anio}</p>
          <dl>
            <div>
              <dt>Monto del proceso</dt>
              <dd>{moneda(item.monto)}</dd>
            </div>
            <div>
              <dt>Proveedor</dt>
              <dd>{item.proveedor}</dd>
            </div>
          </dl>
          <Link state={{filters:search}} className="text-link" to={`/contrataciones/${item.id}`}>Consultar proceso →</Link>
        </article>)}</div>}
    </>}
  </div>;
}
