import mysql from 'mysql2/promise';
import { readFileSync } from 'node:fs';

export function crearPool(env = process.env) {
  if (!env.DATABASE_URL && (!env.DB_NAME || !env.DB_USER)) throw new Error('Configura DB_NAME y DB_USER, y ejecuta npm run db:init.');
  const url = env.DATABASE_URL ? new URL(env.DATABASE_URL) : null;
  if (url && url.protocol !== 'mysql:') throw new Error('DATABASE_URL debe usar mysql://.');
  return mysql.createPool({
    host: url?.hostname || env.DB_HOST || '127.0.0.1', port: Number(url?.port || env.DB_PORT || 3306),
    user: url ? decodeURIComponent(url.username) : env.DB_USER,
    password: url ? decodeURIComponent(url.password) : env.DB_PASSWORD || '',
    database: url ? decodeURIComponent(url.pathname.slice(1)) : env.DB_NAME,
    charset: 'utf8mb4', timezone: 'Z', waitForConnections: true, connectionLimit: 10, queueLimit: 50,
    multipleStatements: false, connectTimeout: 10000,
    ...(env.DB_SSL === 'true' ? { ssl: { rejectUnauthorized: true, ...(env.DB_SSL_CA_PATH ? { ca: readFileSync(env.DB_SSL_CA_PATH, 'utf8') } : {}) } } : {}),
  });
}
export async function transaccion(pool, trabajo, snapshot = false) {
  const conexion = await pool.getConnection();
  try {
    await conexion.query(snapshot ? 'SET TRANSACTION ISOLATION LEVEL REPEATABLE READ' : 'SET TRANSACTION ISOLATION LEVEL READ COMMITTED');
    await conexion.beginTransaction();
    const resultado = await trabajo(conexion);
    await conexion.commit(); return resultado;
  } catch (error) { await conexion.rollback(); throw error; }
  finally { conexion.release(); }
}
export const leerJson = valor => typeof valor === 'string' ? JSON.parse(valor) : valor;
