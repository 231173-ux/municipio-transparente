export default function StatusBadge({
  estado
}) {
  const tono = ["Publicado", "Finalizada", "Adjudicada"].includes(estado) ? "success" : ["En ejecución", "En convocatoria"].includes(estado) ? "info" : "neutral";
  return <span className={`status-badge ${tono}`}>
    <span aria-hidden="true" />
    {estado}
  </span>;
}
