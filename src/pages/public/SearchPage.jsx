import { Link, useSearchParams } from "react-router-dom";
import { usePortal } from "../../context/PortalContext";
import { modulos } from "../../data/modules";
import { coincideBusqueda, tituloRegistro } from "../../utils/formatters";
import EncabezadoPagina from "../../components/EncabezadoPagina";
import EmptyState from "../../components/EmptyState";
import { findServices } from "../../data/citizenServices";
import Icon from "../../components/Icon";
export default function SearchPage() {
  const {
    datos
  } = usePortal();
  const [params, setParams] = useSearchParams();
  const consulta = params.get("q") || "";
  const moduloElegido = modulos.some(modulo => modulo.clave === params.get("modulo")) ? params.get("modulo") : "";
  const hayFiltros = Boolean(consulta || moduloElegido);
  const nombreModulo = modulos.find(modulo => modulo.clave === moduloElegido)?.nombre;
  function limpiarFiltros() {
    setParams({}, { replace: true });
  }
  function actualizar(clave, valor) {
    const siguientes = new URLSearchParams(params);
    if (valor) siguientes.set(clave, valor);else siguientes.delete(clave);
    setParams(siguientes, {
      replace: true
    });
  }
  const servicios = moduloElegido ? [] : findServices(consulta);
  const intent = /^(presupuesto|obras|documentos|contrataciones)\b/i.exec(consulta.trim())?.[1]?.toLowerCase();
  const target = moduloElegido || modulos.find(item=>item.ruta===intent)?.clave;
  const resultados = modulos.filter(modulo => !target || modulo.clave === target).flatMap(modulo => datos[modulo.clave].filter(item => item.publicado && coincideBusqueda(item, consulta, modulo.nombre)).map(item => ({
    item,
    modulo
  })));
  return <div className="container internal-page search-page">
    <nav className="breadcrumbs" aria-label="Ruta de navegación">
      <Link to="/">Inicio</Link><span aria-hidden="true">/</span><span aria-current="page">Buscar información</span>
    </nav>
    <EncabezadoPagina titulo="Encuentra información" descripcion="Encuentra servicios ciudadanos y registros publicados. Elige un módulo para limitar la búsqueda a sus publicaciones." />
    <form className="search-filters global-filters" role="search" aria-label="Buscar información publicada" onSubmit={event => event.preventDefault()}>
      <div className="filter-query">
        <label htmlFor="global-search">Palabra clave</label>
        <input type="search" id="global-search" value={consulta} onChange={event => actualizar("q", event.target.value)} placeholder="Por ejemplo: predial, agua, informe…" maxLength={160} aria-describedby="search-help" />
      </div>
      <div>
        <label htmlFor="global-module">Módulo</label>
        <select id="global-module" value={moduloElegido} onChange={event => actualizar("modulo", event.target.value)}>
          <option value="">Todos los módulos</option>
          {modulos.map(modulo => <option key={modulo.clave} value={modulo.clave}>{modulo.nombre}</option>)}
        </select>
      </div>
      <button type="button" className="button button-outline" disabled={!hayFiltros} onClick={limpiarFiltros}>Limpiar filtros</button>
      <p id="search-help" className="search-help"><Icon name="search" width="16" height="16" />Los resultados se actualizan al escribir o elegir un módulo.</p>
    </form>
    <div className="search-summary" data-results={resultados.length + servicios.length}>
      <p className="search-context">{consulta.trim() ? <>Resultados para <strong>«{consulta.trim()}»</strong></> : nombreModulo ? <>Información de <strong>{nombreModulo}</strong></> : "Información disponible"}</p>
      <p className="result-count" role="status">{servicios.length > 0 && (servicios.length === 1 ? "1 servicio · " : servicios.length + " servicios · ")}{resultados.length} {resultados.length === 1 ? "registro publicado" : "registros publicados"}{consulta.trim() && nombreModulo ? ` · ${nombreModulo}` : ""}</p>
    </div>
    {servicios.length > 0 && <nav className="search-results service-matches" aria-label="Servicios relacionados">
      {servicios.map(item => <Link className="search-result" key={item.to} to={item.to}>
        <span className="quick-icon tone-mint"><Icon name={item.icon} /></span>
        <div><p>Servicio ciudadano</p><h2>{item.title}</h2><span>{item.detail}</span></div>
        <Icon name="arrow" />
      </Link>)}
    </nav>}
    {!resultados.length && !servicios.length ? <EmptyState onReset={limpiarFiltros} /> : <div className="search-results">{resultados.map(({
        item,
        modulo
      }) => <Link className="search-result" key={`${modulo.clave}-${item.id}`} to={`/${modulo.ruta}/${item.id}`}>
        <span className={`quick-icon tone-${modulo.color}`}>
          <Icon name={modulo.icono} />
        </span>
        <div>
          <p>{modulo.nombre} · {item.anio}</p>
          <h2>{tituloRegistro(item)}</h2>
          <span>{item.descripcion}</span>
        </div>
        <Icon name="arrow" />
      </Link>)}</div>}
  </div>;
}
