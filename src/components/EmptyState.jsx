import Icon from "./Icon";
export default function EmptyState({
  titulo = "No encontramos resultados",
  descripcion = "Prueba con otra palabra o cambia los filtros de búsqueda.",
  onReset
}) {
  return <div className="empty-state">
    <Icon name="search" width="36" height="36" />
    <h2>{titulo}</h2>
    <p>{descripcion}</p>
    {onReset && <button className="button button-outline" onClick={onReset}>Limpiar filtros</button>}
  </div>;
}
