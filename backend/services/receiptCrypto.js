import { createCipheriv, createDecipheriv, createHash, generateKeyPairSync, randomBytes, sign, verify, constants, createPrivateKey, createPublicKey } from 'node:crypto';

// Semana 7: cifrado autenticado de la instantánea y comprobantes firmados.
export function crearCriptografia({ clave = process.env.DATA_ENCRYPTION_KEY, privada = process.env.RECEIPT_PRIVATE_KEY_BASE64 } = {}) {
  const aes = clave ? Buffer.from(clave, 'base64') : randomBytes(32);
  if (aes.length !== 32) throw new Error('DATA_ENCRYPTION_KEY debe contener 32 bytes en base64.');
  const privateKey = privada ? createPrivateKey(Buffer.from(privada, 'base64')) : generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey;
  const publicKey = createPublicKey(privateKey);
  const opciones = { key: privateKey, padding: constants.RSA_PKCS1_PSS_PADDING, saltLength: 32 };
  return {
    cifrar(datos) {
      const iv = randomBytes(12);
      const cipher = createCipheriv('aes-256-gcm', aes, iv);
      const contenido = Buffer.concat([cipher.update(JSON.stringify(datos), 'utf8'), cipher.final()]);
      return { iv: iv.toString('base64'), tag: cipher.getAuthTag().toString('base64'), contenido: contenido.toString('base64') };
    },
    descifrar(datos) {
      const decipher = createDecipheriv('aes-256-gcm', aes, Buffer.from(datos.iv, 'base64'));
      decipher.setAuthTag(Buffer.from(datos.tag, 'base64'));
      return JSON.parse(Buffer.concat([decipher.update(Buffer.from(datos.contenido, 'base64')), decipher.final()]).toString('utf8'));
    },
    firmar(datos) {
      const payload = JSON.stringify(datos);
      return { algoritmo: 'RSA-PSS-SHA256', payload, sha256: createHash('sha256').update(payload).digest('hex'), firma: sign('sha256', Buffer.from(payload), opciones).toString('base64'), clavePublica: publicKey.export({ type: 'spki', format: 'pem' }) };
    },
    verificar(comprobante) {
      try {
        // Hasta 50 obligaciones con su fundamento histórico; límite acotado.
        if (typeof comprobante?.payload !== 'string' || comprobante.payload.length > 256000 || typeof comprobante.firma !== 'string' || comprobante.firma.length > 1000) return false;
        // Se usa la clave de la aplicación, nunca una clave enviada por el cliente.
        return comprobante.sha256 === createHash('sha256').update(comprobante.payload).digest('hex') && verify('sha256', Buffer.from(comprobante.payload), { key: publicKey, padding: constants.RSA_PKCS1_PSS_PADDING, saltLength: 32 }, Buffer.from(comprobante.firma, 'base64'));
      } catch { return false; }
    },
  };
}
