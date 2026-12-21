import { Link, useLocation } from "react-router-dom";
import Icon from "./Icon";
import useObjectUrl from "../hooks/useObjectUrl";
import { fechaCorta } from "../utils/formatters";
import { urlDescarga } from "../services/api";
export default function DocumentCard({
  documento,
  headingLevel = 3
}) {
  const {search} = useLocation();
  const Heading = `h${headingLevel}`;
  const temporal = useObjectUrl(documento.archivo);
  const url = documento.archivo ? temporal : documento.archivoUrl;
  return <article className="document-card">
    <div className="document-top">
      <span className={`file-icon file-${documento.formato.toLowerCase()}`}>
        <Icon name="file" />
        <b>{documento.formato}</b>
      </span>
      <span className="document-category">{documento.categoria}</span>
    </div>
    <Heading className="document-title">
      <Link state={{filters:search}} to={`/documentos/${documento.id}`}>{documento.titulo}</Link>
    </Heading>
    <p><time dateTime={documento.fecha}>{fechaCorta(documento.fecha)}</time> · Publicado</p>
    <div className="document-actions">
      <Link state={{filters:search}} to={`/documentos/${documento.id}`}><Icon name="eye" width="18" height="18" />Ver documento</Link>
      {url && <a href={urlDescarga(url)} download={documento.archivoNombre} aria-label={`Descargar ${documento.titulo}`}><Icon name="download" width="18" height="18" />Descargar</a>}
    </div>
  </article>;
}
