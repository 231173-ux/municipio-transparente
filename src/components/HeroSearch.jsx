import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { citizenServices } from "../data/citizenServices";
import Icon from "./Icon";
export default function HeroSearch() {
  const [consulta, setConsulta] = useState("");
  const navigate = useNavigate();
  return <section className="hero">
    <div className="hero-lines" aria-hidden="true" />
    <div className="container hero-content">
      <div className="hero-main">
        <p className="eyebrow">PORTAL DE TRANSPARENCIA</p>
        <h1>Tu municipio<br />con las <span>cuentas claras.</span></h1>
        <p className="hero-description">Consulta cómo se utiliza el presupuesto, sigue las obras y descarga documentos públicos sin registrarte.</p>
        <form className="hero-search" role="search" onSubmit={event => {
          event.preventDefault();
          const termino = consulta.trim();
          navigate(termino ? `/buscar?q=${encodeURIComponent(termino)}` : "/buscar");
        }}>
          <label className="solo-lectores" htmlFor="hero-query">Buscar en el portal</label>
          <Icon name="search" />
          <input id="hero-query" type="search" value={consulta} onChange={event => setConsulta(event.target.value)} placeholder="Buscar obras, tributos o documentos" maxLength={160} />
          <button type="submit">Buscar <Icon name="arrow" width="19" height="19" /></button>
        </form>
        <div className="search-suggestions">
          <span>Explora:</span>
          <Link to="/presupuesto">Presupuesto</Link>
          <Link to="/obras">Avance de obras</Link>
          <Link to="/documentos">Informes publicados</Link>
        </div>
      </div>
      <nav className="hero-services" aria-label="Servicios ciudadanos">
        <h2>Servicios ciudadanos</h2>
        {citizenServices.map(item => <Link key={item.to} to={item.to}>
          <Icon name={item.icon} />
          <span><strong>{item.title}</strong><small>{item.detail}</small></span>
          <Icon name="arrow" width="18" height="18" />
        </Link>)}
        <Link className="services-more" to="/servicios">Ver requisitos y servicios <Icon name="arrow" width="16" height="16" /></Link>
      </nav>
    </div>
  </section>;
}
