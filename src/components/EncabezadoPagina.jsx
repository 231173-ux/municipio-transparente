function EncabezadoPagina({ titulo, descripcion, children, area = "Consulta ciudadana" }) {
  return (
    <header className="encabezado-pagina">
      <div>
        <p className="etiqueta-publica">{area}</p>
        <h1>{titulo}</h1>
        <p className="descripcion-pagina">{descripcion}</p>
      </div>
      {children}
    </header>
  );
}

export default EncabezadoPagina;
