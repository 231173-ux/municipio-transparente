import mysql from 'mysql2/promise';
import { readFileSync } from 'node:fs';

export function mysqlOptions(env = process.env) {
  const raw = env.DATABASE_URL || env.MYSQL_URL;
  let connection;
  if (raw) {
    try {
      const url = new URL(raw);
      if (url.protocol !== 'mysql:') throw new Error();
      connection = {
        host:url.hostname.replace(/^\[|\]$/g,''),
        port:Number(url.port || 3306),
        user:decodeURIComponent(url.username),
        password:decodeURIComponent(url.password),
        database:decodeURIComponent(url.pathname.slice(1)),
      };
    } catch { throw new Error('DATABASE_URL o MYSQL_URL no es una URL mysql:// válida.'); }
  } else {
    connection = {
      host:env.MYSQLHOST || env.DB_HOST || '127.0.0.1',
      port:Number(env.MYSQLPORT || env.DB_PORT || 3306),
      user:env.MYSQLUSER || env.DB_USER,
      password:env.MYSQLPASSWORD || env.DB_PASSWORD || '',
      database:env.MYSQLDATABASE || env.DB_NAME,
    };
  }
  if (!connection.database || !connection.user || !connection.host ||
      !Number.isInteger(connection.port) || connection.port<1 || connection.port>65535)
    throw new Error('Configura la conexión MySQL, el nombre de la base y el usuario.');
  return {
    ...connection,
    charset: 'utf8mb4', timezone: 'Z', waitForConnections: true, connectionLimit: 10, queueLimit: 50,
    multipleStatements: false, connectTimeout: 10000,
    ...(env.DB_SSL === 'true' ? { ssl: { rejectUnauthorized: true, ...(env.DB_SSL_CA_PATH ? { ca: readFileSync(env.DB_SSL_CA_PATH, 'utf8') } : {}) } } : {}),
  };
}

export function crearPool(env = process.env) {
  return mysql.createPool(mysqlOptions(env));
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
