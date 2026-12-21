import { randomBytes } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import mysql from 'mysql2';

let texto = readFileSync('.env', 'utf8');
const vars = parseEnv(texto);
const valores = {
  DB_HOST: vars.DB_HOST || '127.0.0.1', DB_PORT: vars.DB_PORT || '3306',
  DB_NAME: vars.DB_NAME || 'transparencia_municipal', DB_USER: vars.DB_USER || 'municipio_portal',
  DB_PASSWORD: vars.DB_PASSWORD || randomBytes(24).toString('hex'),
  DB_MIGRATION_USER: vars.DB_MIGRATION_USER || 'municipio_migrator',
  DB_MIGRATION_PASSWORD: vars.DB_MIGRATION_PASSWORD || randomBytes(24).toString('hex'),
};
for (const key of ['DB_NAME', 'DB_USER', 'DB_MIGRATION_USER']) if (!/^[a-zA-Z_][a-zA-Z0-9_]{0,31}$/.test(valores[key])) throw new Error(`Nombre inválido: ${key}`);
if (!['127.0.0.1', 'localhost'].includes(valores.DB_HOST)) throw new Error('Este script prepara exclusivamente MySQL local. En hosting utiliza las cuentas del proveedor.');
for (const [key, value] of Object.entries(valores)) if (!vars[key]) {
  const linea = `${key}=${JSON.stringify(value)}`;
  const patron = new RegExp(`^${key}=.*$`, 'm');
  texto = patron.test(texto) ? texto.replace(patron, linea) : `${texto.trimEnd()}\n${linea}\n`;
}
writeFileSync('.env', texto, { mode: 0o600 });
const base = mysql.escapeId(valores.DB_NAME);
let sql = `CREATE DATABASE IF NOT EXISTS ${base} CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;\n`;
for (const [usuario, clave, permisos] of [[valores.DB_USER, valores.DB_PASSWORD, 'SELECT,INSERT,UPDATE,DELETE'], [valores.DB_MIGRATION_USER, valores.DB_MIGRATION_PASSWORD, 'SELECT,INSERT,UPDATE,DELETE,CREATE,ALTER,INDEX,REFERENCES']]) {
  const cuenta = `${mysql.escape(usuario)}@'localhost'`;
  sql += `CREATE USER IF NOT EXISTS ${cuenta} IDENTIFIED BY ${mysql.escape(clave)};\nGRANT ${permisos} ON ${base}.* TO ${cuenta};\n`;
}
sql += `SELECT SCHEMA_NAME FROM information_schema.SCHEMATA WHERE SCHEMA_NAME=${mysql.escape(valores.DB_NAME)};\n`;
mkdirSync('.runtime', { recursive: true });
writeFileSync('.runtime/db-provision.sql', sql, { mode: 0o600 });
console.log('Preparado .runtime/db-provision.sql para ejecutar una vez en Workbench. No se muestran claves ni se cambian cuentas existentes.');
