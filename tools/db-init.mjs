import { crearPool } from '../backend/database/connection.js';
import { migrarBase } from '../backend/database/migrate.js';
const pool = crearPool({ ...process.env, DATABASE_URL: process.env.MIGRATION_DATABASE_URL || process.env.DATABASE_URL, DB_USER: process.env.DB_MIGRATION_USER || process.env.DB_USER, DB_PASSWORD: process.env.DB_MIGRATION_PASSWORD || process.env.DB_PASSWORD });
try {
  const resultado = await migrarBase(pool);
  console.log(resultado.inicializada ? 'Migraciones del portal aplicadas. Los datos anteriores se conservan.' : 'Migraciones al día. Los datos existentes se conservan.');
} catch (error) { console.error('No se pudo inicializar la BD:', error.code || error.message); process.exitCode = 1; }
finally { await pool.end(); }
