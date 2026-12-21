// Importación local explícita: solo configuración sandbox y sin imprimir valores.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { parseEnv } from 'node:util';
import { randomBytes, generateKeyPairSync } from 'node:crypto';
import { resolve } from 'node:path';

const carpeta = process.argv[2];
if (!carpeta) throw new Error('Indica la carpeta ComercioElectronicoLAB.');
const rutas = ['AIS84_Semana8_fintech-sandbox/fintech-sandbox/.env', 'AIS84_Semana9_carrito-pagos/carrito-pagos/backend/.env'];
const archivo = resolve('.env');
const actual = existsSync(archivo) ? readFileSync(archivo, 'utf8') : '';
const destino = parseEnv(actual);
const nuevos = {};
for (const ruta of rutas) {
  const origen = resolve(carpeta, ruta);
  if (!existsSync(origen)) continue;
  const variables = parseEnv(readFileSync(origen, 'utf8'));
  for (const nombre of ['STRIPE_SECRET_KEY', 'PAYPAL_CLIENT_ID', 'PAYPAL_CLIENT_SECRET']) {
    const valor = variables[nombre];
    if (!valor || /xxxx|TU_|YOUR_|REEMPLAZA/i.test(valor) || destino[nombre] || nuevos[nombre]) continue;
    if (nombre === 'STRIPE_SECRET_KEY' && !valor.startsWith('sk_test_')) continue;
    nuevos[nombre] = valor;
  }
}
// whsec depende del endpoint/listener: nunca se copia el secreto de otro proyecto.
if (!destino.DATA_ENCRYPTION_KEY) nuevos.DATA_ENCRYPTION_KEY = randomBytes(32).toString('base64');
if (!destino.RECEIPT_PRIVATE_KEY_BASE64) nuevos.RECEIPT_PRIVATE_KEY_BASE64 = Buffer.from(generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey.export({ type: 'pkcs8', format: 'pem' })).toString('base64');
for (const [nombre, valor] of Object.entries({ FRONTEND_URL: 'http://127.0.0.1:5173', PAYMENT_CURRENCY: 'USD', PAYPAL_BASE_URL: 'https://api-m.sandbox.paypal.com' })) if (!destino[nombre]) nuevos[nombre] = valor;
writeFileSync(archivo, `${actual.trimEnd()}\n${Object.entries(nuevos).map(([nombre, valor]) => `${nombre}=${valor}`).join('\n')}\n`, { mode: 0o600 });
console.log(`Configuración local preparada: ${Object.keys(nuevos).join(', ')}. Valores ocultos.`);
