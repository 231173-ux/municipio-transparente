import { useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { usePortal } from '../context/PortalContext';
import { metricSection } from '../../shared/publicMetrics';

const preference = 'municipio:estadisticas';
const api = (import.meta.env.VITE_API_URL || '/api').replace(/\/(?:v1)?$/, '').replace(/\/$/, '');

function allowed() {
  try { return sessionStorage.getItem(preference) === 'yes'; }
  catch { return false; }
}

export default function PublicMetrics() {
  const [enabled, setEnabled] = useState(allowed);
  const { pathname, search } = useLocation();
  const lastSearch=useRef('');
  const {cargando,faltantes}=usePortal();
  const lastView = useRef(null);
  const section = metricSection(pathname);
  useEffect(() => {
    if (!enabled || !section) {
      lastView.current = null;
      return;
    }
    function count(event) {
      // Solo códigos de catálogo. Nunca enviar URL, consulta, usuario ni cookies.
      fetch(api + '/v1/public/metrics', {
        method: 'POST', credentials: 'omit', keepalive: true, referrerPolicy: 'no-referrer',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ event, section, consent: true }),
      }).catch(() => {}); // Las estadísticas nunca bloquean el trámite.
    }
    if (lastView.current !== pathname) {
      count('page_view');
      lastView.current = pathname;
    }
    const params=new URLSearchParams(search);
    const active=pathname==='/buscar' && Boolean(params.get('q')?.trim() || params.get('modulo'));
    if (!active) lastSearch.current='';
    let timer;
    function finishSearch(){
      const summary=document.querySelector('[data-results]');
      if(!active || cargando || !summary || lastSearch.current===search) return;
      lastSearch.current=search;
      count('search');
      if(!faltantes.length && summary.dataset.results==='0') count('search_empty');
    }
    if(active) timer=setTimeout(finishSearch,650);
    function click(event) {
      const link = event.target.closest('main a');
      if (!link) return;
      finishSearch();
      if (link.hasAttribute('download')) count('file_download');
      else if (link.closest('.hero-services, .service-matches') || link.pathname.startsWith('/mi-cuenta') || ['/servicios','/acceso-informacion'].includes(link.pathname)) count('service_open');
    }
    function submit(event) {
      if (event.target.matches('.global-filters')) finishSearch();
    }
    document.addEventListener('click', click, true);
    document.addEventListener('submit', submit, true);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('click', click, true);
      document.removeEventListener('submit', submit, true);
    };
  }, [enabled, pathname, section, search, cargando, faltantes.length]);

  if (!section) return null;
  return <details className="usage-preferences">
    <summary>Privacidad y estadísticas</summary>
    <p>Si lo autorizas, contaremos las vistas, búsquedas enviadas, accesos a servicios y clics de descarga por sección pública. No guardamos el texto de búsqueda ni identificadores personales en las estadísticas.</p>
    <label><input type="checkbox" checked={enabled} onChange={event => {
      const next = event.target.checked;
      try {
        if (next) sessionStorage.setItem(preference, 'yes');
        else sessionStorage.removeItem(preference);
      } catch { /* Sin almacenamiento, el permiso dura hasta recargar. */ }
      setEnabled(next);
    }} />Permitir estadísticas en esta pestaña</label>
  </details>;
}
