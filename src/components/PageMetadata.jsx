import { useEffect, useMemo } from 'react';
import { useLocation } from 'react-router-dom';
import { usePortal } from '../context/PortalContext';
import { portalRoute, pageMetadata, portalName } from '../../shared/portalPages';

export default function PageMetadata() {
  const { pathname } = useLocation();
  const { datos, cargando } = usePortal();
  const route = useMemo(() => portalRoute(pathname), [pathname]);
  const record = datos[route.key]?.find(item => String(item.id) === route.id);
  const pending = Boolean(route.key && cargando);
  useEffect(() => {
    const origin = document.documentElement.dataset.portalOrigin || window.location.origin;
    const meta = pageMetadata(route, record, origin);
    document.title = pending ? portalName : meta.title;
    document.querySelector('meta[name="description"]').content = meta.description;
    document.querySelector('meta[name="robots"]').content = meta.url ? 'index, follow' : 'noindex, nofollow';
    document.head.querySelectorAll('[data-portal-meta]').forEach(node => node.remove());
    if (!meta.url) return;
    function add(tag, attributes) {
      const node = document.createElement(tag);
      node.dataset.portalMeta = '';
      Object.assign(node, attributes);
      document.head.append(node);
      return node;
    }
    add('link', { rel: 'canonical', href: meta.url });
    for (const [key, content] of Object.entries({ title: meta.title, description: meta.description, url: meta.url, type: 'website', site_name: portalName })) {
      add('meta', { content }).setAttribute('property', 'og:' + key);
    }
    add('script', { type: 'application/ld+json', textContent: JSON.stringify(meta.schema) });
  }, [route, record, pending]);
  return null;
}
