import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { hashearClave } from '../services/passwords.js';
import { permisos, permisosPorRol } from '../../shared/permissions.js';

export async function migrarMunicipal(cx, seed = false) {
  const [[hecha]] = await cx.execute('SELECT version FROM migraciones WHERE version=?', ['002_municipal']);
  if (hecha) return false;
  for (const sql of readFileSync(new URL('./municipal.sql', import.meta.url), 'utf8').split(';').map(s => s.trim()).filter(Boolean)) await cx.query(sql);
  await cx.beginTransaction();
  try {
    for (const permiso of permisos) await cx.execute('INSERT IGNORE INTO permisos (codigo) VALUES (?)', [permiso]);
    for (const [rol, lista] of Object.entries(permisosPorRol)) {
      await cx.execute('INSERT IGNORE INTO roles (codigo,descripcion) VALUES (?,?)', [rol, rol.replaceAll('_', ' ')]);
      for (const permiso of lista) await cx.execute('INSERT IGNORE INTO rol_permisos (rol,permiso) VALUES (?,?)', [rol, permiso]);
    }
    await cx.query('INSERT IGNORE INTO usuario_roles (usuario_id,rol) SELECT id,rol FROM usuarios WHERE rol IN (SELECT codigo FROM roles)');
    const [[admin]] = await cx.execute('SELECT id FROM usuarios WHERE rol=? ORDER BY creado_en LIMIT 1', ['administrador']);
    if (!admin) throw new Error('Se requiere el administrador inicial antes de la migración municipal.');
    const cuentas = [['vecino1','ciudadano','Vecino2026!'],['vecino2','ciudadano','Vecino2026!'],['publicador','publicador','Portal2026!'],['gestor','gestor_transparencia','Portal2026!'],['rentas','operador_rentas','Portal2026!'],['tesoreria','tesoreria','Portal2026!'],['tramites','operador_tramites','Portal2026!']];
    if(seed) {
      const ids = {};
      for (const [nombre, rol, clave] of cuentas) {
        const [[existente]] = await cx.execute('SELECT id FROM usuarios WHERE nombre=?', [nombre]);
        if (existente) throw new Error(`La cuenta ${nombre} ya existe: revisa las cuentas semilla antes de migrar.`);
        const id = randomUUID(); ids[nombre] = id;
        await cx.execute('INSERT INTO usuarios (id,nombre,password_hash,rol) VALUES (?,?,?,?)', [id, nombre, await hashearClave(clave), rol]);
        await cx.execute('INSERT INTO usuario_roles (usuario_id,rol) VALUES (?,?)', [id, rol]);
      }
      const legal = 'SIMULACIÓN ACADÉMICA. Sin ordenanza, tarifa ni valor oficial. Importes ficticios precalculados; no se habilitan cobros reales.';
      const conceptos = [];
      for (const [codigo, nombre, tipo] of [['PREDIAL','Impuesto predial','IMPUESTO'],['ARBITRIOS','Arbitrios municipales','ARBITRIO']]) {
        const id = randomUUID(); conceptos.push(id);
        await cx.execute('INSERT INTO conceptos_cobro (id,codigo,nombre,tipo,categoria,autoridad,ambito,fundamento,vigente_desde,vigente_hasta,estado,creado_por,aprobado_por) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)', [id, codigo, nombre, tipo, 'Obligaciones de simulación', 'Entidad académica sin competencia real definida', 'SEGUN_NORMA', legal, '2026-01-01', '2027-12-31', 'VIGENTE', admin.id, ids.publicador]);
        await cx.execute('INSERT INTO versiones_concepto (id,concepto_id,version,datos,actor_id) VALUES (?,?,?,?,?)', [randomUUID(), id, 1, JSON.stringify({ codigo, nombre, tipo, legalBasis: legal, environment: 'SIMULATION' }), admin.id]);
      }
      for (const [index, cuenta] of ['vecino1','vecino2'].entries()) {
        const contribuyente = randomUUID();
        await cx.execute('INSERT INTO contribuyentes (id,nombre,referencia) VALUES (?,?,?)', [contribuyente, `Contribuyente ficticio ${index ? 'B' : 'A'}`, `FICTICIO-${index ? 'B' : 'A'}`]);
        await cx.execute('INSERT INTO vinculos_contribuyentes (usuario_id,contribuyente_id,verificado_por) VALUES (?,?,?)', [ids[cuenta], contribuyente, admin.id]);
        for (const [n, principal] of [25000 + index * 2000, 27000 + index * 2000, 12000 + index * 1000].entries()) {
          await cx.execute('INSERT INTO obligaciones (id,contribuyente_id,concepto_id,periodo,principal,total,saldo,vencimiento,referencia) VALUES (?,?,?,?,?,?,?,?,?)', [randomUUID(), contribuyente, conceptos[n === 2 ? 1 : 0], ['2026-I','2026-II','2026-11'][n], principal, principal, principal, '2027-01-31', `SIM-${cuenta}-${n + 1}`]);
        }
      }
      await cx.execute('INSERT INTO tramites (id,codigo,nombre,descripcion,requisitos,plazo,gratuito,fundamento) VALUES (?,?,?,?,?,?,?,?)', [randomUUID(),'ACCESO_INFORMACION','Solicitud de acceso a información','Solicita información pública por vía digital sin cobro. No ingreses información personal real en este prototipo.',JSON.stringify(['Describe la información solicitada','Indica un medio de contacto ficticio si deseas seguimiento']), 'Plazo académico configurable; no representa un plazo legal oficial', true, legal]);
      await cx.execute('INSERT INTO tramites (id,codigo,nombre,descripcion,requisitos,plazo,gratuito,fundamento) VALUES (?,?,?,?,?,?,?,?)', [randomUUID(),'SOLICITUD_GENERAL','Solicitud administrativa general','Expediente académico para practicar revisión, observaciones y respuesta.',JSON.stringify(['Asunto claro','Descripción de la solicitud sin datos personales reales']), 'Plazo académico configurable', true, legal]);
    }
    await cx.execute('INSERT INTO revisiones_publicacion (tipo,registro_id,estado) SELECT tipo,id,IF(publicado,?,?) FROM registros', ['PUBLICADO','BORRADOR']);
    await cx.execute('INSERT INTO configuracion (clave,valor) VALUES (?,?) ON DUPLICATE KEY UPDATE valor=valor', ['municipio',JSON.stringify({ nombre: 'Municipio Transparente', ambito: 'NO_DEFINIDO', ambiente: 'SIMULATION' })]);
    await cx.execute('INSERT INTO migraciones (version) VALUES (?)', ['002_municipal']);
    await cx.commit(); return true;
  } catch (error) { await cx.rollback(); throw error; }
}
