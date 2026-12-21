export default function FilePreview({
  formato,
  url,
  titulo
}) {
  if (!url) return <p className="notice">Preparando el archivo local…</p>;
  if (["PNG", "JPG", "JPEG"].includes(formato)) return <img className="file-preview-image" src={url} alt={`Vista previa: ${titulo}`} />;
  if (formato === "PDF") return <>
    <p className="muted">Si tu navegador no muestra el PDF, utiliza el enlace de descarga.</p>
    <iframe className="pdf-preview" src={url} title={`Vista previa de ${titulo}`} />
  </>;
  return <div className="notice">Los archivos Word y Excel se descargan para abrirlos en una aplicación compatible. No tienen vista previa nativa en este portal.</div>;
}
