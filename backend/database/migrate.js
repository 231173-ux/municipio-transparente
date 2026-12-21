import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { crearDatosIniciales } from '../data/portal.js';
import { catalogoInicial } from '../data/products.js';
import { tiposArchivo } from '../../shared/files.js';
import { hashearClave } from '../services/passwords.js';
import { migrarMunicipal } from './municipalMigration.js';
import { migrarCuentas } from './accountsMigration.js';
import { migrarAdjuntos } from './attachmentsMigration.js';
import { migrarMetodosPago } from './paymentMethodsMigration.js';

export async function migrarBase(pool) {
  const cx = await pool.getConnection();
  let bloqueada = false;
  try {
    const [[base]] = await cx.query('SELECT DATABASE() AS nombre');
    const [[lock]] = await cx.execute('SELECT GET_LOCK(?,30) AS obtenido', [`${base.nombre}:migracion`]);
    if (lock.obtenido !== 1) throw new Error('Otra migración está en curso.');
    bloqueada = true;
    const seed = process.env.SEED_LAB === 'true';
    if (seed && process.env.NODE_ENV === 'production') throw new Error('No se permiten semillas de clase en producción.');
    const sentencias = readFileSync(new URL('./schema.sql', import.meta.url), 'utf8').split(';').map(s => s.trim()).filter(Boolean);
    for (const sql of sentencias) await cx.query(sql);
    const [[anterior]] = await cx.execute('SELECT version FROM migraciones WHERE version=?', ['001_inicial']);
    async function ampliar() {
      const municipal=await migrarMunicipal(cx,seed), cuentas=await migrarCuentas(cx), adjuntos=await migrarAdjuntos(cx), pagos=await migrarMetodosPago(cx);
      const [[metrics]] = await cx.execute('SELECT version FROM migraciones WHERE version=?', ['006_metricas_publicas']);
      if (!metrics) {
        await cx.query(`CREATE TABLE IF NOT EXISTS metricas_publicas (
          dia DATE NOT NULL, seccion VARCHAR(40) NOT NULL, evento VARCHAR(24) NOT NULL,
          cantidad BIGINT UNSIGNED NOT NULL, PRIMARY KEY (dia, seccion, evento)
        ) ENGINE=InnoDB`);
        await cx.execute('INSERT INTO migraciones(version) VALUES(?)', ['006_metricas_publicas']);
      }
      const [[access]] = await cx.execute('SELECT version FROM migraciones WHERE version=?', ['007_acceso']);
      if (!access) {
        await cx.query(`CREATE TABLE IF NOT EXISTS acceso_temporal (
          usuario_id CHAR(36) PRIMARY KEY, codigo_hash CHAR(64) UNIQUE, vence BIGINT,
          ultimo_paso BIGINT, FOREIGN KEY(usuario_id) REFERENCES usuarios(id) ON DELETE CASCADE
        ) ENGINE=InnoDB`);
        await cx.execute('INSERT INTO migraciones(version) VALUES(?)', ['007_acceso']);
      }
      return municipal || cuentas || adjuntos || pagos || !metrics || !access;
    }
    if (anterior) return { inicializada: await ampliar() };
    if (!process.env.ADMIN_USER || !process.env.ADMIN_PASSWORD) throw new Error('Configura ADMIN_USER y ADMIN_PASSWORD antes de inicializar la BD.');
    const hash = await hashearClave(process.env.ADMIN_PASSWORD);
    await cx.beginTransaction();
    const datos = seed ? crearDatosIniciales() : {};
    let bytes = 0;
    for (const [tipo, registros] of Object.entries(datos)) for (const registro of registros) {
      await cx.execute('INSERT INTO registros (tipo,id,datos,publicado,codigo) VALUES (?,?,?,?,?)', [tipo, String(registro.id), JSON.stringify(registro), registro.publicado, tipo === 'contrataciones' ? registro.codigo : null]);
      if (tipo === 'documentos') {
        const archivo = readFileSync(new URL(`../assets/${registro.archivoNombre}`, import.meta.url)); bytes += archivo.length;
        await cx.execute('INSERT INTO archivos (tipo,registro_id,nombre,mime,contenido) VALUES (?,?,?,?,?)', [tipo, String(registro.id), registro.archivoNombre, tiposArchivo[registro.formato.toLowerCase()], archivo]);
      }
    }
    await cx.execute('INSERT INTO configuracion (clave,valor) VALUES (?,?)', ['archivos_bytes', JSON.stringify(bytes)]);
    for (const p of seed ? catalogoInicial : []) await cx.execute('INSERT INTO productos (id,nombre,descripcion,precio_centimos,stock) VALUES (?,?,?,?,?)', [p.id, p.nombre, p.descripcion, p.precioCentimos, p.stock]);
    await cx.execute('INSERT INTO usuarios (id,nombre,password_hash) VALUES (?,?,?)', [randomUUID(), process.env.ADMIN_USER, hash]);
    await cx.execute('INSERT INTO migraciones (version) VALUES (?)', ['001_inicial']);
    await cx.commit(); await ampliar(); return { inicializada: true };
  } catch (error) { await cx.rollback(); throw error; }
  finally {
    if (bloqueada) await cx.execute('SELECT RELEASE_LOCK(?)', [`${(await cx.query('SELECT DATABASE() AS nombre'))[0][0].nombre}:migracion`]);
    cx.release();
  }
}
