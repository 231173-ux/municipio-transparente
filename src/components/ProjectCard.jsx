import { Link, useLocation } from "react-router-dom";
import Icon from "./Icon";
import BarraProgreso from "./BarraProgreso";
import StatusBadge from "./StatusBadge";
import { moneda } from "../utils/formatters";
const images = import.meta.glob('../assets/projects/*-[0-9]*.webp', { eager: true, import: 'default' });

export function ProjectArt({ tipo = 'building', detail = false }) {
  const category = ['building', 'road', 'water', 'park'].includes(tipo) ? tipo : 'building';
  const source = width => images['../assets/projects/' + category + '-' + width + '.webp'];
  // Ilustración de categoría, sin valor documental ni información adicional.
  return <div className="project-art" aria-hidden="true">
    <img className="project-art-image" src={source(640)} alt="" width="1200" height="675"
      srcSet={[640, 768, 1200].map(width => source(width) + ' ' + width + 'w').join(', ')}
      sizes={detail ? '(max-width: 1020px) 95vw, 580px' : 'auto, (max-width: 520px) calc(100vw - 40px), (max-width: 1160px) calc(50vw - 40px), 384px'}
      loading={detail ? 'eager' : 'lazy'} decoding="async" />
    <span className="art-label">Imagen referencial</span>
  </div>;
}
export default function ProjectCard({
  obra,
  headingLevel = 3
}) {
  const {search} = useLocation();
  const Heading = `h${headingLevel}`;
  return <article className="project-card">
    <Link state={{filters:search}} to={`/obras/${obra.id}`} className="project-art-link" tabIndex={-1} aria-hidden="true">
      <ProjectArt tipo={obra.visual} />
    </Link>
    <div className="project-body">
      <div className="card-meta">
        <span>{obra.categoria}</span>
        <StatusBadge estado={obra.estado} />
      </div>
      <Heading className="project-title">
        <Link state={{filters:search}} to={`/obras/${obra.id}`}>{obra.nombre}</Link>
      </Heading>
      <p className="location">
        <Icon name="pin" width="16" height="16" />
        {obra.ubicacion}
      </p>
      <p className="project-budget">Inversión <strong>{moneda(obra.presupuesto)}</strong></p>
      <div className="progress-label">
        <span>Avance físico</span>
        <strong>{obra.avance}%</strong>
      </div>
      <BarraProgreso valor={obra.avance} etiqueta={`Avance de ${obra.nombre}`} />
      <Link state={{filters:search}} className="text-link card-link" to={`/obras/${obra.id}`}>Conocer el proyecto <Icon name="arrow" width="18" height="18" /></Link>
    </div>
  </article>;
}
