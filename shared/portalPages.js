export const portalName = 'Municipio Transparente';

export const publicPages = {
  '/': ['Información pública y servicios municipales', 'Consulta el presupuesto, las obras, los contratos y la recaudación municipal. Descarga documentos, solicita información y accede a tus trámites y pagos.'],
  '/presupuesto': ['Presupuesto y ejecución del gasto', 'Compara los montos asignados y ejecutados por categoría y año. Consulta cuánto se ha utilizado de cada partida del presupuesto municipal.'],
  '/obras': ['Avance de obras y proyectos municipales', 'Consulta la ubicación, el presupuesto, el estado y el avance físico de cada obra municipal. Filtra por año y sigue los proyectos en ejecución.'],
  '/contrataciones': ['Contrataciones y proveedores municipales', 'Busca procesos de contratación por código, nombre o proveedor. Revisa los montos, el año y el estado de las compras y contrataciones municipales.'],
  '/documentos': ['Documentos e informes municipales', 'Encuentra y descarga los informes y documentos publicados por año y categoría. Revisa el formato y la fecha de publicación antes de abrir cada archivo.'],
  '/servicios': ['Servicios, trámites y requisitos', 'Revisa los requisitos para iniciar trámites, solicitar información pública y consultar tus obligaciones. Encuentra los pasos para obtener tu constancia.'],
  '/acceso-informacion': ['Solicitud de acceso a la información pública', 'Solicita información pública sin crear una cuenta. Conserva tu identificador y la clave de seguimiento para consultar el estado de tu solicitud.'],
  '/transparencia/ingresos': ['Recaudación e ingresos municipales', 'Consulta los totales de obligaciones emitidas, pagos confirmados, importes conciliados y saldos pendientes sin exponer datos individuales.'],
};

const privateTitles = {
  '/buscar': 'Buscar información y servicios', '/login': 'Acceso ciudadano',
  '/admin/login': 'Acceso administrador', '/admin': 'Panel de administración',
  '/mi-cuenta': 'Mi cuenta ciudadana', '/mi-cuenta/obligaciones': 'Mis obligaciones',
  '/mi-cuenta/pagos': 'Mis pagos', '/mi-cuenta/tramites': 'Mis trámites',
  '/mi-cuenta/perfil': 'Mi perfil y seguridad', '/admin/reportes': 'Reportes de recaudación',
};

export function portalRoute(pathname) {
  let path = pathname.replace(/\/+$/, '') || '/';
  if (path === '/transparencia') path = '/';
  if (path === '/transparencia/contratos') path = '/contrataciones';
  path = path.replace(/^\/transparencia(?=\/(presupuesto|obras|contrataciones|documentos)(?:\/|$))/, '');
  const match = path.match(/^\/(presupuesto|obras|contrataciones|documentos)\/([a-zA-Z0-9-]{1,80})$/);
  if (match) return { path, key: match[1] === 'presupuesto' ? 'presupuestos' : match[1], id: match[2] };
  return { path };
}

export function pageMetadata(route, record, origin) {
  const { path, key } = route;
  const page = publicPages[path];
  const restricted = /^(?:\/admin|\/mi-cuenta)(?:\/|$)/.test(path);
  const published = key && record?.publicado;
  const name = published ? record.nombre || record.titulo || record.categoria : page?.[0] || privateTitles[path]
    || (restricted ? path.startsWith('/admin') ? 'Administración municipal' : 'Mi cuenta ciudadana' : 'Página no encontrada');
  const title = name + ' | ' + portalName;
  const description = published ? String(record.descripcion || name).slice(0, 180) : page?.[1] || name;
  const url = page || published ? new globalThis.URL(path, origin).href : null;
  const schema = url && { '@context': 'https://schema.org', '@type': path === '/' ? 'WebSite' : 'WebPage',
    name: path === '/' ? portalName : name, description, url, inLanguage: 'es-PE' };
  return { title, description, url, schema, missing: !url && !privateTitles[path] && !restricted };
}

export function usesPublicationData(pathname) {
  const { path } = portalRoute(pathname.toLowerCase());
  return !['/login','/admin/login','/servicios','/acceso-informacion','/transparencia/ingresos'].includes(path)
    && path !== '/mi-cuenta' && !path.startsWith('/mi-cuenta/');
}
