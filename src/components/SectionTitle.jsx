import { Link } from "react-router-dom";
export default function SectionTitle({
  titulo,
  descripcion,
  to,
  enlace,
  children
}) {
  return <div className="section-heading">
    <div>
      <h2>{titulo}</h2>
      {descripcion && <p>{descripcion}</p>}
    </div>
    {to && <Link className="text-link" to={to}>
      {enlace}
      <span aria-hidden="true">↗</span>
    </Link>}
    {children}
  </div>;
}
