// Inicialización local: completa claves ausentes; nunca rota claves existentes.
import { readFileSync, writeFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import { randomBytes, generateKeyPairSync, createPrivateKey } from 'node:crypto';
let content = readFileSync('.env', 'utf8');
const env = parseEnv(content), pending = {};
if (env.DATA_ENCRYPTION_KEY && Buffer.from(env.DATA_ENCRYPTION_KEY, 'base64').length !== 32) throw new Error('La clave AES existente no es válida. Revísala sin reemplazar las claves de una instalación con datos.');
if (env.RECEIPT_PRIVATE_KEY_BASE64) createPrivateKey(Buffer.from(env.RECEIPT_PRIVATE_KEY_BASE64, 'base64'));
if (!env.DATA_ENCRYPTION_KEY) pending.DATA_ENCRYPTION_KEY = randomBytes(32).toString('base64');
if (!env.RECEIPT_PRIVATE_KEY_BASE64) pending.RECEIPT_PRIVATE_KEY_BASE64 = Buffer.from(generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey.export({ type: 'pkcs8', format: 'pem' })).toString('base64');
for (const [key, value] of Object.entries(pending)) {
  const pattern = new RegExp(`^${key}=.*$`, 'm');
  content = pattern.test(content) ? content.replace(pattern, `${key}=${value}`) : `${content.trimEnd()}\n${key}=${value}\n`;
}
if (Object.keys(pending).length) writeFileSync('.env', content, { mode: 0o600 });
console.log(Object.keys(pending).length ? 'Claves faltantes generadas en .env. Valores ocultos; conserva un respaldo protegido.' : 'Las claves existentes se validaron y conservaron.');
