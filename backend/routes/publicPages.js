import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import express from 'express';
import { publicPages, portalRoute, pageMetadata, portalName } from '../../shared/portalPages.js';

const escape = value => String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;').replaceAll('"', '&quot;');

export function renderPage(html, meta, origin) {
  const tags = [
    '<title>' + escape(meta.title) + '</title>',
    '<meta name="description" content="' + escape(meta.description) + '">',
    '<meta name="robots" content="' + (meta.url ? 'index, follow' : 'noindex, nofollow') + '">',
  ];
  if (meta.url) {
    tags.push('<link data-portal-meta rel="canonical" href="' + escape(meta.url) + '">');
    for (const [key, value] of Object.entries({ title: meta.title, description: meta.description, url: meta.url, type: 'website', site_name: portalName })) {
      tags.push('<meta data-portal-meta property="og:' + key + '" content="' + escape(value) + '">');
    }
    tags.push('<script data-portal-meta type="application/ld+json">' +
      JSON.stringify(meta.schema).replaceAll('<', '\\u003c') + '</script>');
  }
  return html.replace('<html ', '<html data-portal-origin="' + escape(origin) + '" ')
    .replace(/<meta name="(?:robots|description)"[^>]*>/g, '')
    .replace(/<title>.*?<\/title>/, () => tags.join('\n    '));
}

export function servePortal(app, service, serveFrontend) {
  const origin = new URL(process.env.FRONTEND_URL || 'http://127.0.0.1:5173').origin;
  app.get('/robots.txt', (req, res) => {
    res.type('text').send('User-agent: *\nDisallow: /api/\nDisallow: /admin\nDisallow: /mi-cuenta\nDisallow: /login\nDisallow: /buscar\nSitemap: ' + origin + '/sitemap.xml\n');
  });
  app.get('/sitemap.xml', async (req, res) => {
    const paths = Object.keys(publicPages);
    for (const key of ['presupuestos', 'obras', 'contrataciones', 'documentos']) {
      const slug = key === 'presupuestos' ? 'presupuesto' : key;
      for (const item of await service.listar(key, {}, false)) paths.push('/' + slug + '/' + encodeURIComponent(item.id));
    }
    const urls = paths.map(path => '<url><loc>' + escape(origin + path) + '</loc></url>');
    res.type('application/xml').send('<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">' + urls.join('\n') + '</urlset>');
  });
  if (!serveFrontend) return;
  const dist = resolve('dist');
  const template = readFileSync(resolve(dist, 'index.html'), 'utf8');
  app.use('/assets', express.static(resolve(dist, 'assets'), {
    setHeaders: res => res.set('Cache-Control', 'public, max-age=31536000, immutable'),
  }));
  app.get('/index.html', (req, res) => res.redirect(308, '/'));
  app.use(express.static(dist, { index: false }));
  app.get('/{*ruta}', async (req, res, next) => {
    if (/^\/(?:api|assets)(?:\/|$)/.test(req.path)) return next();
    const route = portalRoute(req.path);
    let record;
    if (route.key) {
      try { record = await service.obtener(route.key, route.id, false); }
      catch (error) { if (error.status !== 404) throw error; }
    }
    const meta = pageMetadata(route, record, origin);
    if (!meta.url) res.set('X-Robots-Tag', 'noindex, nofollow');
    res.status(meta.missing ? 404 : 200).type('html').send(renderPage(template, meta, origin));
  });
}
