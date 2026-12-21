import { crearPool } from '../backend/database/connection.js';
const pool = crearPool();
try {
  const [[version]] = await pool.query('SELECT DATABASE() AS base, VERSION() AS motor');
  const [tablas] = await pool.query('SHOW TABLES');
  const [[registros]] = await pool.query('SELECT COUNT(*) AS total FROM registros');
  const [[ordenes]] = await pool.query('SELECT COUNT(*) AS total FROM pedidos');
  const [[usuarios]] = await pool.query('SELECT COUNT(*) AS total FROM usuarios');
  const [[municipales]] = await pool.query('SELECT COUNT(*) AS total FROM ordenes_municipales');
  const [[obligaciones]] = await pool.query('SELECT COUNT(*) AS total FROM obligaciones');
  const [[pagos]] = await pool.query('SELECT COUNT(*) AS total FROM pagos_municipales');
  console.log(JSON.stringify({ base: version.base, motor: version.motor, tablas: tablas.length, registros: registros.total, ordenesLegadas: ordenes.total, ordenesMunicipales: municipales.total, obligaciones: obligaciones.total, pagosMunicipales: pagos.total, usuarios: usuarios.total }, null, 2));
} catch (error) { console.error('No se pudo comprobar MySQL:', error.code || error.name); process.exitCode = 1; }
finally { await pool.end(); }
