function TarjetaResumen({
  titulo,
  valor,
  descripcion,
  children
}) {
  return <article className="tarjeta-resumen">
    <h3>{titulo}</h3>
    <p className="resumen-valor">{valor}</p>
    <p className="resumen-descripcion">{descripcion}</p>
    {children}
  </article>;
}
export default TarjetaResumen;
