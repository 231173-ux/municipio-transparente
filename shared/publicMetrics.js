import { portalRoute } from './portalPages.js';

export const sections = {
  '/': 'Inicio', '/buscar': 'Buscador', '/presupuesto': 'Presupuesto', '/obras': 'Obras',
  '/contrataciones': 'Contrataciones', '/documentos': 'Documentos', '/servicios': 'Servicios',
  '/transparencia/ingresos': 'Ingresos', '/acceso-informacion': 'Acceso a la información',
};

export const events = {
  page_view: 'Vistas', search: 'Búsquedas completadas', search_empty: 'Sin resultados', service_open: 'Accesos a servicios',
  file_download: 'Clics de descarga',
};

export function metricSection(pathname) {
  const { key, path } = portalRoute(pathname);
  const section = key ? '/' + path.split('/')[1] : path;
  return Object.hasOwn(sections, section) ? section : null;
}
