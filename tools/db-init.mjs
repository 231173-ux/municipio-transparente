import { crearPool } from '../backend/database/connection.js';
import { migrarBase } from '../backend/database/migrate.js';
import { agregarPadronCiudadano, habilitarRegistroConsulta } from '../backend/database/consultationMigration.js';
const env = {...process.env};
if (env.MIGRATION_DATABASE_URL) env.DATABASE_URL = env.MIGRATION_DATABASE_URL;
else if (!env.DATABASE_URL && !env.MYSQL_URL && env.DB_MIGRATION_USER) {
  env.MYSQLUSER = env.DB_MIGRATION_USER;
  env.MYSQLPASSWORD = env.DB_MIGRATION_PASSWORD || env.DB_PASSWORD;
}
const pool = crearPool(env);
try {
  const resultado = await migrarBase(pool);
  if (process.env.IMPORT_PUBLICATIONS_SHA256) {
    const { importarPublicaciones } = await import('../backend/database/publicationsMigration.js');
    const cantidad = await importarPublicaciones(pool, process.env.IMPORT_PUBLICATIONS_SHA256);
    console.log('Publicaciones importadas:', cantidad);
  }
  if (env.IMPORT_OBLIGATIONS_BASE64) {
    const { importarSaldosConsulta } = await import('../backend/database/consultationMigration.js');
    console.log('Saldos importados:', await importarSaldosConsulta(pool, env));
  }
  await habilitarRegistroConsulta(pool, env);
  await agregarPadronCiudadano(pool, env);
  console.log(resultado.inicializada ? 'Migraciones del portal aplicadas. Los datos anteriores se conservan.' : 'Migraciones al día. Los datos existentes se conservan.');
} catch (error) { console.error('No se pudo inicializar la BD:', error.code || error.message); process.exitCode = 1; }
finally { await pool.end(); }
