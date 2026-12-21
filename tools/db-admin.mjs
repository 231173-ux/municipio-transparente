import { crearPool, transaccion } from '../backend/database/connection.js';
import { hashearClave } from '../backend/services/passwords.js';
import { randomUUID } from 'node:crypto';
const pool = crearPool();
try {
  if (!process.env.ADMIN_USER || !process.env.ADMIN_PASSWORD) throw new Error('Configura ADMIN_USER y ADMIN_PASSWORD en .env.');
  const hash = await hashearClave(process.env.ADMIN_PASSWORD);
  await transaccion(pool, async cx => {
    await cx.execute('INSERT INTO usuarios (id,nombre,password_hash) VALUES (?,?,?) ON DUPLICATE KEY UPDATE password_hash=?,activo=TRUE', [randomUUID(), process.env.ADMIN_USER, hash, hash]);
    await cx.execute('UPDATE acceso_temporal SET codigo_hash=NULL, vence=NULL WHERE usuario_id IN (SELECT id FROM usuarios WHERE nombre=?)', [process.env.ADMIN_USER]);
    await cx.execute('DELETE FROM sesiones WHERE usuario_id IN (SELECT id FROM usuarios WHERE nombre=?)', [process.env.ADMIN_USER]);
  });
  console.log('Credenciales actualizadas en la BD. Sesiones anteriores invalidadas.');
} finally { await pool.end(); }
