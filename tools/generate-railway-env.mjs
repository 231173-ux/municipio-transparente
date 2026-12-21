import { generateKeyPairSync, randomBytes } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { Secret } from 'otpauth';

// Exclusivo de una instalación nueva. Nunca rota claves ni modifica el .env local.
const template = readFileSync(new URL('../.env.railway.example',import.meta.url),'utf8');
const {privateKey} = generateKeyPairSync('rsa',{modulusLength:2048});
const values = {
  ADMIN_PASSWORD: randomBytes(27).toString('base64url')+'aA1!',
  DATA_ENCRYPTION_KEY: randomBytes(32).toString('base64'),
  RECEIPT_PRIVATE_KEY_BASE64: Buffer.from(privateKey.export({type:'pkcs8',format:'pem'})).toString('base64'),
  ADMIN_TOTP_SECRET: new Secret({size:20}).base32,
};
const result = template.replace(/^([A-Z0-9_]+)=$/gm, (line,name) => Object.hasOwn(values,name) ? name+'='+values[name] : line);
if(Object.keys(values).some(name=>!result.includes(name+'='+values[name]))) throw Error('Plantilla de Railway incompleta.');
try {
  writeFileSync('.env.railway',result,{flag:'wx',mode:0o600});
  console.log('Configuración privada creada en .env.railway. No la publiques. Usa el contenido completo en el Raw Editor de Railway.');
} catch(error) {
  if(error.code!=='EEXIST') throw error;
  console.log('Se conserva .env.railway sin modificaciones.');
}
