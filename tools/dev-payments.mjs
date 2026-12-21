import { spawn } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

if (!process.env.STRIPE_SECRET_KEY?.startsWith('sk_test_')) throw new Error('Configura STRIPE_SECRET_KEY de prueba en .env.');
const shim = join(process.env.APPDATA || '', 'npm/node_modules/@stripe/cli/bin/shim.js');
const comando = process.env.STRIPE_CLI_PATH || (existsSync(shim) ? process.execPath : 'stripe');
const args = !process.env.STRIPE_CLI_PATH && existsSync(shim) ? [shim] : [];
const apiPort = process.env.PORT || '3001';
const listener = spawn(comando, [...args, 'listen', '--events', 'checkout.session.completed,checkout.session.async_payment_succeeded,checkout.session.async_payment_failed,checkout.session.expired', '--forward-to', `http://127.0.0.1:${apiPort}/api/v1/integrations/payments/stripe/webhook`], {
  env: { ...process.env, STRIPE_API_KEY: process.env.STRIPE_SECRET_KEY }, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true,
});
let backend;
let buffer = '';
let iniciado = false;
function salida(data) {
  buffer = (buffer + data.toString()).slice(-6000);
  const secreto = buffer.match(/whsec_[a-zA-Z0-9]+/)?.[0];
  if (secreto && !iniciado) {
    iniciado = true;
    const ruta = resolve('.env');
    const actual = readFileSync(ruta, 'utf8');
    const nuevo = /^STRIPE_WEBHOOK_SECRET=.*$/m.test(actual) ? actual.replace(/^STRIPE_WEBHOOK_SECRET=.*$/m, `STRIPE_WEBHOOK_SECRET=${secreto}`) : `${actual.trimEnd()}\nSTRIPE_WEBHOOK_SECRET=${secreto}\n`;
    writeFileSync(ruta, nuevo, { mode: 0o600 });
    console.log('Webhook sandbox conectado. Secreto guardado en .env sin mostrar su valor.');
    backend = spawn(process.execPath, ['--watch', 'backend/server.js'], { env: { ...process.env, STRIPE_WEBHOOK_SECRET: secreto }, stdio: 'inherit', windowsHide: true });
    backend.on('exit', code => { listener.kill(); process.exitCode = code || 0; });
  }
  // La CLI puede mostrar el secreto: no reenviar su salida sin filtrar.
  if (iniciado && /-->\s+checkout\./.test(data.toString())) console.log('Evento de checkout recibido por Stripe CLI.');
}
listener.stdout.on('data', salida); listener.stderr.on('data', salida);
listener.on('error', () => { console.error('No se pudo iniciar Stripe CLI. Instálala o configura STRIPE_CLI_PATH.'); process.exitCode = 1; });
listener.on('exit', code => { backend?.kill(); if (!iniciado) console.error('Stripe CLI no pudo conectar el listener. Comprueba sus credenciales y la conexión.'); process.exitCode = code || 0; });
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => { backend?.kill(); listener.kill(); });
