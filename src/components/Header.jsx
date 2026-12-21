import { useRef, useState } from "react";
import { Link, NavLink } from "react-router-dom";
import { modulos } from "../data/modules";
import Icon from "./Icon";
export default function Header() {
  const [abierto, setAbierto] = useState(false);
  const boton = useRef(null);
  function cerrarConTeclado(event) {
    if (event.key === "Escape" && abierto) {
      setAbierto(false);
      boton.current?.focus();
    }
  }
  return <header className="site-header" onKeyDown={cerrarConTeclado}>
    <div className="portal-strip">
      <div className="container">Información pública y servicios ciudadanos <span>Consulta pública sin registro</span></div>
    </div>
    <div className="container header-inner">
      <Link className="brand" to="/" onClick={() => setAbierto(false)} aria-label="Municipio Transparente, inicio">
        <span className="brand-symbol" aria-hidden="true">
          <i />
          <i />
          <i />
        </span>
        <span>Municipio{" "}<strong>Transparente<span aria-hidden="true" className="brand-dot">.</span></strong></span>
      </Link>
      <button className="menu-toggle button button-outline" type="button" ref={boton} aria-expanded={abierto} aria-controls="public-nav" onClick={() => setAbierto(!abierto)}>
        <Icon name={abierto ? "close" : "menu"} />
        {abierto ? "Cerrar" : "Menú"}
      </button>
      <nav id="public-nav" className={`public-nav ${abierto ? "is-open" : ""}`} aria-label="Navegación principal">
        <NavLink to="/" end onClick={() => setAbierto(false)}>Inicio</NavLink>
        {modulos.map(modulo => <NavLink key={modulo.clave} to={`/${modulo.ruta}`} onClick={() => setAbierto(false)}>{modulo.nombre}</NavLink>)}
        <NavLink className="nav-search" to="/buscar" onClick={() => setAbierto(false)}><Icon name="search" width="16" height="16" />Buscar</NavLink>
        <NavLink to="/servicios" onClick={() => setAbierto(false)}>Servicios</NavLink>
        <NavLink to="/mi-cuenta" onClick={() => setAbierto(false)}>Mi cuenta</NavLink>
        <NavLink className="admin-access" to="/admin/login" onClick={() => setAbierto(false)}><Icon name="user" width="18" height="18" />Acceso administrador</NavLink>
      </nav>
    </div>
  </header>;
}
