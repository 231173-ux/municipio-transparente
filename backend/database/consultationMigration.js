import { randomUUID } from 'node:crypto';
import { transaccion } from './connection.js';
import { concepto } from '../services/municipalMappers.js';

const version = '009_saldos_consulta';
const registro = '010_registro_obligaciones';
const catalogo = [
  ['PREDIAL', 'Impuesto predial', 'IMPUESTO'],
  ['ARBITRIOS', 'Arbitrios municipales', 'ARBITRIO'],
];

// Alta opcional de un padrón independiente. La vinculación requiere verificación administrativa.
export async function agregarPadronCiudadano(pool, env) {
  if (env.PAYMENT_MODE !== 'SIMULATION' || env.ADD_CITIZEN_TAXPAYER !== 'true') return;
  await transaccion(pool, async cx => {
    const paso = '012_padron_ciudadano';
    const [[origen]] = await cx.execute('SELECT version FROM migraciones WHERE version=? FOR UPDATE', [version]);
    if (!origen) return;
    const [[hecha]] = await cx.execute('SELECT version FROM migraciones WHERE version=?', [paso]);
    if (hecha) return;
    const id = randomUUID();
    await cx.execute('INSERT INTO contribuyentes (id,nombre,referencia,ambiente) VALUES (?,?,?,?)',
      [id,'Ciudadano 4','MT-2026-004','SIMULATION']);
    await cx.execute('INSERT INTO auditoria (id,accion,recurso,recurso_id,resumen,motivo) VALUES (?,?,?,?,?,?)',
      [randomUUID(),'TAXPAYER_CREATED','contribuyente',id,JSON.stringify({source:paso}),'Demo-Creacion de ciudadano']);
    await cx.execute('INSERT INTO migraciones(version) VALUES (?)', [paso]);
  });
}

// Solo el catálogo original, sin reactivar suspensiones ni sobrescribir ediciones posteriores.
export async function habilitarRegistroConsulta(pool, env) {
  if (env.PAYMENT_MODE !== 'SIMULATION') return;
  await avanzarCatalogo(pool, env, registro, false);
  if (env.MUNICIPAL_SANDBOX_PAYMENTS === 'true') {
    await avanzarCatalogo(pool, env, '011_pagos_sandbox', true);
  }
}

async function avanzarCatalogo(pool, env, paso, sandbox) {
  return transaccion(pool, async cx => {
    const [[origen]] = await cx.execute('SELECT version FROM migraciones WHERE version=? FOR UPDATE', [sandbox ? registro : version]);
    if (!origen) return;
    const [[hecha]] = await cx.execute('SELECT version FROM migraciones WHERE version=?', [paso]);
    if (hecha) return;
    const [[admin]] = await cx.execute("SELECT id FROM usuarios WHERE nombre=? AND rol='administrador' AND activo=1", [env.ADMIN_USER]);
    if (!admin) throw Error('Administrador inicial no disponible.');
    for (const [codigo, nombre, tipo] of catalogo) {
      const [[fila]] = await cx.execute(`SELECT * FROM conceptos_cobro
        WHERE codigo=? AND nombre=? AND tipo=? AND autoridad='Catálogo de referencia'
        AND ambiente='SIMULATION' AND version=? AND estado=?
        AND pago_en_linea=FALSE AND creado_por=? FOR UPDATE`, [codigo,nombre,tipo,sandbox?2:1,sandbox?'VIGENTE':'SUSPENDIDO',admin.id]);
      if (!fila) continue;
      fila.estado = 'VIGENTE';
      fila.pago_en_linea = sandbox;
      if (sandbox) fila.fundamento = 'Importes referenciales. Pagos en entorno sandbox, sin cargos reales.';
      fila.version++;
      await cx.execute('UPDATE conceptos_cobro SET estado=?,version=?,pago_en_linea=?,fundamento=? WHERE id=?',
        [fila.estado,fila.version,sandbox,fila.fundamento,fila.id]);
      await cx.execute('INSERT INTO versiones_concepto (id,concepto_id,version,datos,actor_id) VALUES (?,?,?,?,?)',
        [randomUUID(),fila.id,fila.version,JSON.stringify(concepto(fila)),admin.id]);
      await cx.execute('INSERT INTO auditoria (id,accion,recurso,recurso_id,resumen,motivo) VALUES (?,?,?,?,?,?)',
        [randomUUID(),'CONCEPT_ACTIVATED','concepto',fila.id,JSON.stringify({codigo,source:paso,payOnline:sandbox}),
          sandbox?'Activación de Stripe Test y PayPal Sandbox.':'Activación para registro individual y CSV sin habilitar cobros.']);
    }
    await cx.execute('INSERT INTO migraciones(version) VALUES (?)', [paso]);
  });
}

// Un ejercicio: cuatro cuotas trimestrales y doce mensuales. Importes en céntimos.
function cuotasConsulta(predial, arbitrios) {
  if (![predial, arbitrios].every(n => Number.isSafeInteger(n) && n > 0 && n <= 1000000000)) {
    throw Error('Importe de consulta inválido.');
  }
  const cuotas = [];
  for (let i = 0; i < 12; i++) {
    const fecha = new Date(Date.UTC(2026, 10 + i, 0)).toISOString().slice(0, 10);
    cuotas.push(['ARBITRIOS', fecha.slice(0, 7), fecha, arbitrios]);
    if (i % 3 === 1) {
      const trimestre = ['2026-IV', '2027-I', '2027-II', '2027-III'][Math.floor(i / 3)];
      cuotas.push(['PREDIAL', trimestre, fecha, predial]);
    }
  }
  return cuotas;
}

// Importación opcional de los dos conceptos del catálogo local. Sin pagos ni altas de usuarios.
// El administrador debe verificar los vínculos por separado desde la gestión de cuentas.
export async function importarSaldosConsulta(pool, env) {
  if (env.PAYMENT_MODE !== 'SIMULATION' || env.MUNICIPAL_SANDBOX_PAYMENTS !== 'false') {
    throw Error('La importación requiere pagos externos desactivados.');
  }
  return transaccion(pool, async cx => {
    await cx.execute('SELECT clave FROM configuracion WHERE clave=? FOR UPDATE', ['municipio']);
    const [[anterior]] = await cx.execute('SELECT version FROM migraciones WHERE version=?', [version]);
    if (anterior) return 0;
    const lote = JSON.parse(Buffer.from(env.IMPORT_OBLIGATIONS_BASE64, 'base64').toString('utf8'));
    if (!Array.isArray(lote) || lote.length !== 3 || !lote.every(par => Array.isArray(par) && par.length === 2)) {
      throw Error('Lote de saldos inválido.');
    }
    const planes = lote.map(par => cuotasConsulta(...par));
    const [[admin]] = await cx.execute("SELECT id FROM usuarios WHERE nombre=? AND activo=1 AND rol='administrador' FOR UPDATE", [env.ADMIN_USER]);
    const [[previos]] = await cx.query('SELECT EXISTS(SELECT 1 FROM contribuyentes) OR EXISTS(SELECT 1 FROM conceptos_cobro) AS existen');
    if (!admin || previos.existen) throw Error('Se requiere el administrador inicial y un padrón vacío.');

    // No publicar tarifas ni atribuir aprobaciones en el destino.
    const conceptos = new Map();
    for (const [codigo, nombre, tipo] of catalogo) {
      const id = randomUUID();
      const fundamento = 'Importes referenciales para consulta. Sin valor de cobro.';
      await cx.execute(`INSERT INTO conceptos_cobro
        (id,codigo,nombre,tipo,categoria,autoridad,fundamento,vigente_desde,vigente_hasta,estado,pago_en_linea,ambiente,creado_por)
        VALUES (?,?,?,?,?,?,?,'2026-01-01','2027-12-31','SUSPENDIDO',FALSE,'SIMULATION',?)`,
      [id, codigo, nombre, tipo, 'Tributos municipales', 'Catálogo de referencia', fundamento, admin.id]);
      const [[fila]] = await cx.execute('SELECT * FROM conceptos_cobro WHERE id=?', [id]);
      await cx.execute('INSERT INTO versiones_concepto (id,concepto_id,version,datos,actor_id) VALUES (?,?,1,?,?)',
        [randomUUID(), id, JSON.stringify(concepto(fila)), admin.id]);
      conceptos.set(codigo, id);
    }

    let cantidad = 0;
    for (const [index, cuotas] of planes.entries()) {
      const id = randomUUID();
      const referencia = 'MT-2026-00' + (index + 1);
      await cx.execute('INSERT INTO contribuyentes (id,nombre,referencia,ambiente) VALUES (?,?,?,?)',
        [id, 'Ciudadano ' + (index + 1), referencia, 'SIMULATION']);
      for (const [codigo, periodo, fecha, monto] of cuotas) {
        await cx.execute(`INSERT INTO obligaciones
          (id,contribuyente_id,concepto_id,periodo,principal,total,saldo,vencimiento,referencia)
          VALUES (?,?,?,?,?,?,?,?,?)`,
        [randomUUID(), id, conceptos.get(codigo), periodo, monto, monto, monto, fecha, [referencia,codigo,periodo].join('-')]);
        cantidad++;
      }
    }
    await cx.execute('INSERT INTO auditoria (id,accion,recurso,resumen,motivo) VALUES (?,?,?,?,?)',
      [randomUUID(), 'OBLIGATIONS_IMPORTED', 'obligaciones', JSON.stringify({ count: cantidad, environment: 'SIMULATION', source: version }), 'Saldos de consulta sin recaudación en línea.']);
    await cx.execute('INSERT INTO migraciones (version) VALUES (?)', [version]);
    return cantidad;
  });
}
