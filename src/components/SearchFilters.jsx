export default function SearchFilters({
  consulta,
  onConsulta,
  anio,
  onAnio,
  anios,
  categoria,
  onCategoria,
  categorias,
  onReset,
  etiquetaCategoria = "Categoría"
}) {
  return <div className="search-filters">
    <div className="filter-query">
      <label htmlFor="list-query">Buscar información</label>
      <input id="list-query" type="search" placeholder="Escribe una palabra clave…" value={consulta} onChange={event => onConsulta(event.target.value)} />
    </div>
    <div>
      <label htmlFor="list-year">Año</label>
      <select id="list-year" value={anio} onChange={event => onAnio(event.target.value)}>
        <option value="">Todos los años</option>
        {anios.map(item => <option key={item} value={item}>{item}</option>)}
      </select>
    </div>
    <div>
      <label htmlFor="list-category">{etiquetaCategoria}</label>
      <select id="list-category" value={categoria} onChange={event => onCategoria(event.target.value)}>
        <option value="">Todas las opciones</option>
        {categorias.map(item => <option key={item} value={item}>{item}</option>)}
      </select>
    </div>
    <button className="button button-outline" onClick={onReset}>Limpiar filtros</button>
  </div>;
}
