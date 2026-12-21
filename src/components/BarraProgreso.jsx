function BarraProgreso({ valor, etiqueta }) {
  return <progress className="barra-progreso" max="100" value={valor} aria-label={etiqueta}>{valor}%</progress>;
}

export default BarraProgreso;
