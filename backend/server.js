import http from 'node:http';
import https from 'node:https';
import { readFileSync } from 'node:fs';
import { origenesLocales } from './app.js';
import { crearAplicacionPersistente } from './database/application.js';
const tls = process.argv.includes('--https');
const puerto = Number(tls ? process.env.HTTPS_PORT || 3443 : process.env.PORT || 3001);
const host = process.env.HOST || (process.env.NODE_ENV === 'production' ? '0.0.0.0' : '127.0.0.1');
if (!Number.isInteger(puerto) || puerto < 1 || puerto > 65535) throw new Error('El puerto debe estar entre 1 y 65535.');
if (process.env.NODE_ENV === 'production' && (!process.env.ADMIN_PASSWORD || process.env.ADMIN_PASSWORD.length < 12 || !process.env.DATA_ENCRYPTION_KEY || !process.env.RECEIPT_PRIVATE_KEY_BASE64)) throw new Error('Producción requiere contraseña de al menos 12 caracteres y claves propias de cifrado y firma.');
if (tls) {
  process.env.SERVE_FRONTEND = 'true';
  process.env.FRONTEND_URL = process.env.HTTPS_FRONTEND_URL || `https://127.0.0.1:${puerto}`;
}
const origenes = [...new Set([...(process.env.CORS_ORIGINS?.split(',').map(value => value.trim()).filter(Boolean) || origenesLocales), ...(process.env.FRONTEND_URL ? [new URL(process.env.FRONTEND_URL).origin] : [])])];
let aplicacion;
try { aplicacion = await crearAplicacionPersistente({ origenes }); }
catch (error) { console.error('No se pudo conectar o inicializar MySQL:', error.code || error.message); process.exit(1); }
const { app, pool, reviewPending } = aplicacion;
let reviewing = false;
async function reviewPayments() {
  if (reviewing) return;
  reviewing = true;
  try {
    const statuses = await reviewPending();
    if (statuses.includes('REVIEW')) console.warn('Tesorería: hay pagos sin respuesta de la pasarela.');
  } catch { console.warn('No se completó la revisión de pagos. Se reintentará en 10 minutos.'); }
  finally { reviewing = false; }
}
const reviewTimer = setInterval(reviewPayments, 600000);
reviewTimer.unref();
const servidor = tls ? https.createServer({ key: readFileSync(process.env.TLS_KEY_PATH || 'certs/localhost-key.pem'), cert: readFileSync(process.env.TLS_CERT_PATH || 'certs/localhost.pem'), minVersion: 'TLSv1.2' }, (req, res) => {
  // En localhost max-age=0 evita que HSTS fuerce HTTPS en el Vite HTTP de otro puerto.
  res.setHeader('Strict-Transport-Security', process.env.NODE_ENV === 'production' ? 'max-age=15552000' : 'max-age=0');
  app(req, res);
}) : http.createServer(app);
const servidores = [servidor];
// Límites de recepción: frenan clientes lentos o cabeceras abusivas sin acortar subidas normales.
servidor.headersTimeout = 30000;
servidor.requestTimeout = 180000;
servidor.maxHeadersCount = 100;
servidor.listen(puerto, host, () => {
  void reviewPayments();
  console.log(`Municipio Transparente: ${tls ? 'https' : 'http'}://${host}:${puerto}`);
  console.log('MySQL conectado. Pasarelas sin cargos reales.');
});
if (tls) {
  const destino = process.env.FRONTEND_URL;
  const redireccion = http.createServer((req, res) => {
    const ruta = req.url?.startsWith('/') && !req.url.startsWith('//') ? req.url : '/';
    res.writeHead(308, { Location: `${destino}${ruta}` }); res.end();
  }).listen(Number(process.env.HTTP_REDIRECT_PORT || 3080), host);
  servidores.push(redireccion);
}
for (const server of servidores) server.on('error', error => { console.error(error.code === 'EADDRINUSE' ? 'Puerto ocupado. Cierra la instancia anterior o configura otro puerto.' : 'No se pudo iniciar el servidor.'); process.exitCode = 1; });
let cerrando = false;
async function cerrar() {
  if (cerrando) return;
  cerrando = true;
  clearInterval(reviewTimer);
  await Promise.all(servidores.map(server => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); })));
  await pool.end();
}
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, cerrar);
