import { NavLink } from "react-router-dom";
import "../styles/Sidebar.css";

function Sidebar() {
  const opciones = [
    { ruta: "/", nombre: "Inicio" },
    { ruta: "/presupuesto", nombre: "Presupuesto" },
    { ruta: "/obras", nombre: "Obras y proyectos" },
    { ruta: "/contrataciones", nombre: "Contrataciones" },
    { ruta: "/documentos", nombre: "Documentos" },
  ];

  return (
    <aside className="sidebar">
      <div className="sidebar-marca">
        <span className="marca-simbolo" aria-hidden="true">M</span>

        <div>
          <p className="marca-nombre">MUNI</p>
          <p>Transparencia municipal</p>
        </div>
      </div>

      <p className="sidebar-seccion">CONSULTA CIUDADANA</p>

      <nav className="sidebar-menu" aria-label="Navegación principal">
        {opciones.map((opcion) => (
          <NavLink
            key={opcion.ruta}
            to={opcion.ruta}
            end={opcion.ruta === "/"}
            className={({ isActive }) =>
              isActive ? "menu-enlace activo" : "menu-enlace"
            }
          >
            {opcion.nombre}
          </NavLink>
        ))}
      </nav>

      <div className="sidebar-inferior">
        <p>Información pública al alcance de todos.</p>

        <NavLink
          to="/admin/login"
          className={({ isActive }) =>
            isActive ? "acceso-admin activo" : "acceso-admin"
          }
        >
          Acceso administrador
        </NavLink>
      </div>
    </aside>
  );
}

export default Sidebar;
