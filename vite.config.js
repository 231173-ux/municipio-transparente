import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { pageMetadata, portalRoute } from './shared/portalPages.js'
import { renderPage } from './backend/routes/publicPages.js'
import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'
import { devIdentity, devStatusPath } from './tools/dev-identity.mjs'

function identifyPortal(server, compiled) {
  server.middlewares.use(devStatusPath, (req, res) => {
    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Cache-Control', 'no-store');
    res.end(JSON.stringify({ project: devIdentity, compiled }));
  });
}

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const debug = env.DEV_SOURCEMAPS === 'true';

  const proxy = {
    '/api': {
      target: `http://127.0.0.1:${process.env.PORT || env.PORT || 3001}`
    }
  };

  proxy['/robots.txt'] = proxy['/api'];
  proxy['/sitemap.xml'] = proxy['/api'];

  return {
    define: {
      'import.meta.env.STAFF_MFA_REQUIRED': JSON.stringify(Boolean(process.env.RAILWAY_SERVICE_ID) || env.REQUIRE_STAFF_MFA === 'true'),
    },
    plugins: [react(), !debug && {
      name: 'municipio-dependencias-ligeras',
      apply: 'serve',
      enforce: 'post',
      // Vite incrusta los mapas de dependencias precompiladas en cada respuesta.
      transform: {
        filter: { id: /\/node_modules\/\.vite\/deps\/.*\.js(?:\?|$)/ },
        handler(code) {
          return { code, map: { mappings: '' } };
        }
      }
    }, {
      name: 'municipio-dev-identity',
      configureServer(server) { identifyPortal(server, false); },
      configurePreviewServer(server) {
        identifyPortal(server, true);
        const template=readFileSync(resolve(server.config.root,server.config.build.outDir,'index.html'),'utf8');
        server.middlewares.use(async (req,res,next)=>{
          const {pathname}=new URL(req.url,'http://localhost');
          if (!['GET','HEAD'].includes(req.method) || /^\/(api|assets)(\/|$)/.test(pathname) || pathname.includes('.')) return next();
          const route=portalRoute(pathname);
          let record;
          try {
            if (route.key) {
              const response=await fetch(proxy['/api'].target+'/api/'+route.key+'/'+route.id,{signal:AbortSignal.timeout(3000)});
              if(response.ok) record=(await response.json()).data;
              else if(response.status!==404) return next();
            }
            const origin=new URL(env.FRONTEND_URL || 'http://127.0.0.1:5173').origin;
            const meta=pageMetadata(route,record,origin);
            res.statusCode=meta.missing?404:200;
            res.setHeader('Cache-Control','no-store');
            res.setHeader('Content-Type','text/html; charset=utf-8');
            res.end(renderPage(template,meta,origin));
          } catch { next(); }
        });
      }
    }],

    optimizeDeps: {
      rolldownOptions: { output: { minify: !debug } }
    },
    server: {
      warmup: { clientFiles: ['./src/main.jsx', './src/pages/public/Dashboard.jsx'] },
      host: '127.0.0.1',
      port: 5173,
      strictPort: true,
      proxy
    },

    preview: {
      host: '127.0.0.1',
      port: 4173,
      strictPort: true,
      proxy
    }
  };
});
