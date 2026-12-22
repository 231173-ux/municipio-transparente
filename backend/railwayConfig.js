import { createPrivateKey } from 'node:crypto';
import { isAbsolute, relative, sep } from 'node:path';
import { factorSettings } from './services/staffAccess.js';

export function configureRailway(env, phase) {
  if (!['start','migrate'].includes(phase)) throw Error('Comando de Railway no válido.');
  if (env.PAYMENT_MODE && env.PAYMENT_MODE !== 'SIMULATION') throw Error('Solo se admite PAYMENT_MODE=SIMULATION.');
  if (env.SEED_LAB === 'true') throw Error('SEED_LAB no está permitido en producción.');
  Object.assign(env, {
    NODE_ENV:'production', HOST:'0.0.0.0', SERVE_FRONTEND:'true', TRUST_PROXY:'1',
    PAYMENT_MODE:'SIMULATION', MUNICIPAL_SANDBOX_PAYMENTS:env.MUNICIPAL_SANDBOX_PAYMENTS==='true'?'true':'false',
    ALLOW_REGISTRATION:'false', REQUIRE_STAFF_MFA:'true',
  });
  if (env.MUNICIPAL_SANDBOX_PAYMENTS === 'true') {
    if (!/^sk_test_[A-Za-z0-9_]+$/.test(env.STRIPE_SECRET_KEY || '')) throw Error('Se requiere una clave Stripe de prueba.');
    if (!env.PAYPAL_CLIENT_ID || !env.PAYPAL_CLIENT_SECRET || env.PAYPAL_BASE_URL !== 'https://api-m.sandbox.paypal.com')
      throw Error('Configura únicamente PayPal Sandbox.');
  }
  env.ADMIN_USER ||= 'admin';
  if (!/^[a-zA-Z0-9_.-]{3,60}$/.test(env.ADMIN_USER) ||
      !env.ADMIN_PASSWORD || env.ADMIN_PASSWORD.length<12 || env.ADMIN_PASSWORD.length>128)
    throw Error('Comprueba ADMIN_USER y ADMIN_PASSWORD (12 a 128 caracteres).');
  if (!env.DATA_ENCRYPTION_KEY || Buffer.from(env.DATA_ENCRYPTION_KEY,'base64').length!==32)
    throw Error('DATA_ENCRYPTION_KEY debe codificar 32 bytes.');
  try {
    const key=createPrivateKey(Buffer.from(env.RECEIPT_PRIVATE_KEY_BASE64 || '', 'base64'));
    if(key.asymmetricKeyType!=='rsa' || !(key.asymmetricKeyDetails.modulusLength>=2048)) throw Error();
  } catch {throw Error('RECEIPT_PRIVATE_KEY_BASE64 debe contener una clave RSA válida de al menos 2048 bits.');}
  if (env.ADMIN_TOTP_SECRET) {
    let secrets;
    try {secrets=JSON.parse(env.STAFF_TOTP_SECRETS || '{}');}
    catch {throw Error('Revisa el formato de STAFF_TOTP_SECRETS.');}
    if (!secrets || Array.isArray(secrets) || typeof secrets !== 'object') throw Error('Mapa de autenticadores no válido.');
    if (Object.hasOwn(secrets,env.ADMIN_USER) && secrets[env.ADMIN_USER]!==env.ADMIN_TOTP_SECRET)
      throw Error('El administrador tiene dos autenticadores diferentes configurados.');
    env.STAFF_TOTP_SECRETS=JSON.stringify({...secrets,[env.ADMIN_USER]:env.ADMIN_TOTP_SECRET});
  }
  if (factorSettings(env.ADMIN_USER,env).status!=='CONFIGURED') throw Error('Configura ADMIN_TOTP_SECRET o el autenticador individual del administrador.');
  if (phase==='migrate') return;
  let origin;
  try {
    const url=new URL(env.FRONTEND_URL || 'https://'+(env.RAILWAY_PUBLIC_DOMAIN || ''));
    if(url.protocol!=='https:' || url.username || url.password || url.pathname!=='/' || url.search || url.hash) throw Error();
    origin=url.origin;
  } catch {throw Error('Genera un dominio HTTPS en Railway y configura FRONTEND_URL.');}
  env.FRONTEND_URL=origin;
  env.CORS_ORIGINS ||= origin;
  const mount=env.RAILWAY_VOLUME_MOUNT_PATH;
  env.STORAGE_PATH ||= (mount || '/data') + '/adjuntos';
  if (!isAbsolute(env.STORAGE_PATH)) throw Error('STORAGE_PATH debe ser una ruta absoluta.');
  if (mount) {
    const path=relative(mount,env.STORAGE_PATH);
    if(isAbsolute(path) || path==='..' || path.startsWith('..'+sep)) throw Error('STORAGE_PATH debe quedar dentro del volumen de Railway.');
  } else if (env.RAILWAY_SERVICE_ID) {
    throw Error('Adjunta un volumen al servicio web en /data antes de usar el almacenamiento privado.');
  }
}
