import { useState } from "react";
import { Link } from "react-router-dom";
import { usePortal } from "../../context/PortalContext";
import { modulos } from "../../data/modules";
import { calcularEjecucion, moneda, porcentaje } from "../../utils/formatters";
import DataBoundary from "../../components/DataBoundary";
import HeroSearch from "../../components/HeroSearch";
import Icon from "../../components/Icon";
import SectionTitle from "../../components/SectionTitle";
import TarjetaResumen from "../../components/TarjetaResumen";
import BarraProgreso from "../../components/BarraProgreso";
import ProjectCard from "../../components/ProjectCard";
import DocumentCard from "../../components/DocumentCard";
import EmptyState from "../../components/EmptyState";
import "../../styles/Dashboard.css";
export default function Dashboard() {
  return <>
    <HeroSearch />
    <section className="container quick-section" aria-label="Accesos rápidos">
      {modulos.map((modulo, indice) => <Link className={`quick-card tone-${modulo.color}`} to={`/${modulo.ruta}`} key={modulo.clave}>
        <span className="quick-top">
          <span className="quick-icon">
            <Icon name={modulo.icono} />
          </span>
          <span className="quick-number">0{indice + 1}</span>
        </span>
        <h2>{modulo.nombre}</h2>
        <p>{modulo.descripcion}</p>
        <span className="quick-bottom">Explorar <Icon name="arrow" width="18" height="18" /></span>
      </Link>)}
    </section>
    <DataBoundary embedded><PublishedSummary /></DataBoundary>
  </>;
}

function PublishedSummary() {
  const {
    datos, faltantes
  } = usePortal();
  const anios = [...new Set(Object.values(datos).flat().filter(item => item.publicado).map(item => item.anio))].sort((a, b) => b - a);
  const [seleccion, setSeleccion] = useState("");
  const anio = anios.includes(Number(seleccion)) ? Number(seleccion) : anios[0] ?? "";
  const delPeriodo = clave => datos[clave].filter(item => item.publicado && item.anio === anio);
  const presupuestos = delPeriodo("presupuestos");
  const obras = delPeriodo("obras");
  const documentos = delPeriodo("documentos");
  const asignado = presupuestos.reduce((total, item) => total + item.asignado, 0);
  const ejecutado = presupuestos.reduce((total, item) => total + item.ejecutado, 0);
  const ejecucion = calcularEjecucion(asignado, ejecutado);
  return <>
    <section className="section-space stats-section">
      <div className="container">
        <SectionTitle titulo="La transparencia, en cifras" descripcion="Una mirada a los recursos y la información publicada.">
          <div className="period-select">
            <label htmlFor="dashboard-year">Año de consulta</label>
            <select id="dashboard-year" value={anio} onChange={event => setSeleccion(event.target.value)} disabled={!anios.length}>{anios.length ? anios.map(item => <option key={item}>{item}</option>) : <option value="">Sin datos</option>}</select>
          </div>
        </SectionTitle>
        <div className="stats-grid" aria-live="polite">
          {faltantes.includes("presupuestos") ? <TarjetaResumen titulo="Presupuesto asignado" valor="—" descripcion="Consulta temporalmente no disponible" /> : <TarjetaResumen titulo="Presupuesto asignado" valor={moneda(asignado)} descripcion={`Recursos publicados · ${anio || "Sin periodo"}`} />}
          {faltantes.includes("presupuestos") ? <TarjetaResumen titulo="Presupuesto ejecutado" valor="—" descripcion="Consulta temporalmente no disponible" /> : <TarjetaResumen titulo="Presupuesto ejecutado" valor={`${porcentaje(ejecucion)}%`} descripcion={`${moneda(ejecutado)} ejecutados`}>
            <BarraProgreso valor={ejecucion} etiqueta="Ejecución presupuestal total" />
          </TarjetaResumen>}
          {faltantes.includes("obras") ? <TarjetaResumen titulo="Obras activas" valor="—" descripcion="Consulta temporalmente no disponible" /> : <TarjetaResumen titulo="Obras activas" valor={obras.filter(item => item.estado === "En ejecución").length} descripcion={`${obras.length} proyectos publicados`} />}
          {faltantes.includes("contrataciones") ? <TarjetaResumen titulo="Contrataciones" valor="—" descripcion="Consulta temporalmente no disponible" /> : <TarjetaResumen titulo="Contrataciones" valor={delPeriodo("contrataciones").length} descripcion="Procesos publicados" />}
          {faltantes.includes("documentos") ? <TarjetaResumen titulo="Documentos" valor="—" descripcion="Consulta temporalmente no disponible" /> : <TarjetaResumen titulo="Documentos" valor={documentos.length} descripcion="Archivos disponibles" />}
        </div>
        {!faltantes.includes("presupuestos") && <details className="budget-breakdown">
          <summary>Explorar ejecución por categoría <span aria-hidden="true">+</span></summary>
          <div className="budget-bars">
            {presupuestos.map(item => <div key={item.id}>
              <div className="progress-label">
                <span>{item.categoria}</span>
                <strong>{porcentaje(calcularEjecucion(item.asignado, item.ejecutado))}%</strong>
              </div>
              <BarraProgreso valor={calcularEjecucion(item.asignado, item.ejecutado)} etiqueta={`Ejecución de ${item.categoria}`} />
              <p>{moneda(item.ejecutado)} de {moneda(item.asignado)}</p>
            </div>)}
            {!presupuestos.length && <p>No hay presupuesto publicado en este periodo.</p>}
          </div>
        </details>}
      </div>
    </section>
    <section className="section-space">
      <div className="container">
        <SectionTitle titulo="Obras que puedes seguir" descripcion={`Conoce el avance de los proyectos publicados en ${anio || "el periodo"}.`} to="/obras" enlace="Ver todas las obras" />
        <div className="cards-grid">{obras.slice(0, 3).map(obra => <ProjectCard key={obra.id} obra={obra} />)}</div>
        {!faltantes.includes("obras") && !obras.length && <EmptyState titulo="Sin obras publicadas" descripcion="Selecciona otro año para consultar los proyectos disponibles." />}
      </div>
    </section>
    <section className="section-space surface-soft">
      <div className="container">
        <SectionTitle titulo="Información a tu alcance" descripcion="Los documentos más recientes del año seleccionado." to="/documentos" enlace="Ver todos los documentos" />
        <div className="cards-grid">{[...documentos].sort((a, b) => b.fecha.localeCompare(a.fecha)).slice(0, 3).map(documento => <DocumentCard key={documento.id} documento={documento} />)}</div>
        {!faltantes.includes("documentos") && !documentos.length && <EmptyState titulo="Sin documentos publicados" descripcion="Selecciona otro año para consultar los archivos disponibles." />}
      </div>
    </section>
    <section className="container info-section">
      <div className="info-symbol" aria-hidden="true">
        <Icon name="eye" width="66" height="66" />
      </div>
      <div>
        <p className="eyebrow">CONOCER TAMBIÉN ES PARTICIPAR</p>
        <h2>La información pública,<br />más cerca de ti.</h2>
        <p>Explora presupuestos, proyectos, contrataciones y documentos sin registrarte. Una forma sencilla de comprender cómo se utilizan los recursos.</p>
        <span className="content-note">Consulta la información por año, categoría y estado de publicación.</span>
      </div>
      <Link className="button button-primary" to="/buscar">Explorar información <Icon name="arrow" /></Link>
    </section>
  </>;
}
