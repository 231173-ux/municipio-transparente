// Un único punto de inicio local. Reutiliza el frontend de esta carpeta sin matar procesos.
import { spawn } from 'node:child_process';
import { createConnection } from 'node:net';
import { setTimeout as delay } from 'node:timers/promises';
import { build, createServer, preview } from 'vite';
import { devIdentity, devStatusPath, projectRoot } from './dev-identity.mjs';

const args = process.argv.slice(2);
if (args.some(arg => !['--force', '--frontend-only', '--compiled'].includes(arg))) {
  console.error('Utiliza npm run dev para abrir el proyecto. Para iniciar solo la API: npm run dev:api.');
  process.exit(1);
}
const frontendUrl = 'http://127.0.0.1:5173';
const apiUrl = `http://127.0.0.1:${process.env.PORT || 3001}`;
const frontendOnly = args.includes('--frontend-only');
const compiled = args.includes('--compiled');
let backend, vite, closing = false;
async function json(url) {
  try { const response = await fetch(url, { signal: AbortSignal.timeout(1500) }); return response.ok ? await response.json() : null; }
  catch { return null; }
}
const healthyApi = async () => { const result = await json(`${apiUrl}/api/salud`); return result?.estado === 'ok' && result?.almacenamiento === 'mysql'; };
function occupied(port) {
  return new Promise(resolve => {
    const socket = createConnection({ host: '127.0.0.1', port });
    const finish = result => { socket.destroy(); resolve(result); };
    socket.once('connect', () => finish(true)); socket.once('error', () => finish(false)); socket.setTimeout(1000, () => finish(true));
  });
}
async function close() {
  if (closing) return;
  closing = true;
  await vite?.close();
  backend?.kill();
}
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => { void close(); });
try {
  const status = await json(`${frontendUrl}${devStatusPath}`);
  const existing = status?.project === devIdentity;
  if (existing && Boolean(status.compiled) !== compiled) {
    throw new Error(`El portal está en modo ${status.compiled ? 'compilado' : 'desarrollo'}. Detén esa terminal con Ctrl+C antes de iniciar npm run ${compiled ? 'portal' : 'dev'}.`);
  }
  if (!existing && await occupied(5173)) throw new Error('El puerto 5173 está ocupado por otro servicio. No se cerró ningún proceso; libera ese puerto antes de iniciar este proyecto.');
  if (!frontendOnly && !await healthyApi()) {
    if (await occupied(Number(process.env.PORT || 3001))) throw new Error('El puerto de la API está ocupado, pero /api/salud no responde correctamente. Revisa esa instancia y MySQL.');
    console.log('Iniciando la API municipal…');
    backend = spawn(process.execPath, ['--env-file-if-exists=.env', 'backend/server.js'], { cwd: projectRoot, env: process.env, stdio: 'inherit', windowsHide: true });
    let startError;
    backend.once('error', error => { startError = error; });
    let ready = false;
    for (let attempt = 0; attempt < 40 && !closing; attempt++) {
      if (await healthyApi()) { ready = true; break; }
      if (startError || backend.exitCode !== null) break;
      await delay(250);
    }
    if (!ready) throw new Error('La API no pudo iniciarse. Revisa MySQL y la configuración local de .env.');
    backend.once('exit', () => { if (!closing) console.warn('Backend desactivado. El frontend sigue disponible para mostrar el aviso de desconexión.'); });
  }
  if (existing) console.log(`El portal de esta carpeta ya está funcionando: ${frontendUrl}`);
  else if (compiled) {
    await build({ root: projectRoot });
    vite = await preview({ root: projectRoot, preview: { port: 5173, strictPort: true } });
    vite.printUrls();
  }
  else {
    vite = await createServer({ root: projectRoot, ...(args.includes('--force') ? { optimizeDeps: { force: true } } : {}) });
    await vite.listen(); vite.printUrls();
  }
  console.log(frontendOnly ? 'Solo frontend: el backend no se inicia automáticamente.' : `API disponible: ${apiUrl}/api/salud`);
  if (backend) console.log('Esta terminal mantiene la API activa. Ctrl+C detiene los procesos iniciados aquí.');
} catch (error) {
  console.error(error.message); process.exitCode = 1; await close();
}
