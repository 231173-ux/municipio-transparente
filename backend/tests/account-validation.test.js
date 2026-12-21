import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { validContact, validPassword } from '../../shared/accounts.js';
import { crearServicioCuentas } from '../services/accountService.js';
import { migrarCuentas } from '../database/accountsMigration.js';
import { hashearClave, verificarClave } from '../services/passwords.js';

const actorId = '00000000-0000-4000-8000-000000000001';
const targetId = '00000000-0000-4000-8000-000000000002';
const taxpayerId = '00000000-0000-4000-8000-000000000003';
const actor = { id: actorId, usuario: 'gestor', roles: ['administrador'], permisos: ['cuentas.gestionar'] };

// Dobles SQL: comprueban decisiones, propiedad y orden de escrituras, no sustituyen MySQL.
function fixture({ permissions = ['cuentas.gestionar'], adminCount = 2, hash = 'a'.repeat(64), profile = null, actorRoles = ['administrador'], passwordHash = 'invalid' } = {}) {
  const calls = [];
  let committed = false, rolledBack = false;
  const db = {
    async execute(sql, params = []) {
      calls.push({ sql, params });
      let result = [];
      if (sql.startsWith('SELECT clave FROM configuracion')) result = [{ clave: 'archivos_bytes' }];
      else if (sql.startsWith('SELECT id,nombre,rol,activo,creado_en FROM usuarios WHERE id=')) result = [{ id: params[0], nombre: 'usuario', rol: params[0] === actorId ? actorRoles[0] : 'administrador', activo: 1, creado_en: '2026-11-07' }];
      else if (sql.startsWith('SELECT DISTINCT r.codigo')) result = (params[0] === actorId ? actorRoles : ['administrador']).map(codigo => ({ codigo }));
      else if (sql.startsWith('SELECT DISTINCT rp.permiso')) result = permissions.map(permiso => ({ permiso }));
      else if (sql.startsWith('SELECT COUNT(*) AS total')) result = [{ total: adminCount }];
      else if (sql.startsWith('SELECT token_hash')) result = [{ token_hash: hash, expira: Date.now() + 60000 }];
      else if (sql.startsWith('SELECT password_hash')) result = [{ password_hash: passwordHash }];
      else if (sql.startsWith('SELECT datos_cifrados')) result = profile ? [{ datos_cifrados: profile }] : [];
      else if (sql.startsWith('INSERT INTO cuenta_perfiles')) profile = params[1];
      else if (sql.startsWith('SELECT id,ambiente FROM contribuyentes')) result = [{ id: taxpayerId, ambiente: 'SIMULATION' }];
      else if (sql.startsWith('SELECT usuario_id,verificado_por')) result = [{ usuario_id: targetId, verificado_por: targetId }];
      return [result];
    },
    async query(sql) { calls.push({ sql, params: [] }); return [[]]; },
    async beginTransaction() {},
    async commit() { committed = true; },
    async rollback() { rolledBack = true; },
    release() {},
    async getConnection() { return db; },
  };
  return { service: crearServicioCuentas(db), db, calls, get committed() { return committed; }, get rolledBack() { return rolledBack; } };
}
const rejectsStatus = (promise, status) => assert.rejects(promise, error => error.status === status);
const writes = calls => calls.filter(call => /^(INSERT|UPDATE|DELETE)/.test(call.sql));

test('política de contraseña y contacto con tipos, límites y campos mínimos', () => {
  for (const value of [null, 123, '', 'Password1!', 'abcdefghijkl', 'A'.repeat(129) + 'a1!']) assert.equal(validPassword(value), false);
  assert.equal(validPassword('UnaClaveSegura2026!'), true);
  for (const key of ['displayName', 'email', 'phone']) assert.equal(validContact(key, ''), true);
  assert.equal(validContact('displayName', 'Ana\u0000'), false);
  assert.equal(validContact('displayName', 'A'.repeat(121)), false);
  assert.equal(validContact('email', 'ana@example.org'), true);
  assert.equal(validContact('email', 'ana@sin dominio'), false);
  assert.equal(validContact('phone', '+51 999-123-456'), true);
  assert.equal(validContact('phone', '<script>'), false);
  assert.equal(validContact('dni', '12345678'), false);
});

test('rechaza campos privilegiados en perfil, roles desconocidos y paginación inválida', async () => {
  const { service, calls } = fixture();
  await rejectsStatus(service.actualizarPerfil(actor, { roles: ['administrador'] }), 400);
  await rejectsStatus(service.actualizarPerfil(actor, { dni: '12345678' }), 400);
  await rejectsStatus(service.actualizarCuenta(actor, targetId, { roles: ['__proto__'], reason: 'Solicitud' }), 400);
  await rejectsStatus(service.actualizarCuenta(actor, targetId, { active: 'false', reason: 'Solicitud' }), 400);
  await rejectsStatus(service.cuentas(actor, { limit: ['1', '2'] }), 400);
  await rejectsStatus(service.cuentas(actor, { limit: '0' }), 400);
  assert.equal(writes(calls).length, 0);
});

test('permiso vigente se verifica después del bloqueo aunque req.admin conceda acceso', async () => {
  const f = fixture({ permissions: [] });
  await rejectsStatus(f.service.actualizarCuenta(actor, targetId, { active: false, reason: 'Solicitud autorizada' }), 403);
  assert.equal(writes(f.calls).length, 0);
  assert.ok(f.calls.findIndex(c => c.sql.includes('FOR UPDATE')) < f.calls.findIndex(c => c.sql.includes('SELECT DISTINCT rp.permiso')));
  assert.ok(f.rolledBack);
});

test('impide modificar roles propios, auto inhabilitarse y verificar vínculo propio', async () => {
  const f = fixture({ actorRoles: ['ciudadano'] });
  await rejectsStatus(f.service.actualizarCuenta(actor, actorId, { roles: ['administrador'], reason: 'Solicitud' }), 409);
  await rejectsStatus(f.service.actualizarCuenta(actor, actorId, { active: false, reason: 'Solicitud' }), 409);
  await rejectsStatus(f.service.vincular(actor, actorId, { taxpayerId, reason: 'Solicitud' }), 409);
  assert.equal(writes(f.calls).length, 0);
});

test('no permite retirar al último administrador activo', async () => {
  const f = fixture({ adminCount: 1 });
  await rejectsStatus(f.service.actualizarCuenta(actor, targetId, { active: false, reason: 'Solicitud' }), 409);
  await rejectsStatus(f.service.actualizarCuenta(actor, targetId, { roles: ['ciudadano'], reason: 'Solicitud' }), 409);
  assert.equal(writes(f.calls).length, 0);
});

test('actualización de roles sincroniza ambas representaciones y revoca sesiones con auditoría', async () => {
  const f = fixture();
  await f.service.actualizarCuenta(actor, targetId, { roles: ['ciudadano'], reason: 'Cambio de funciones' });
  const changed = writes(f.calls);
  assert.deepEqual(changed.find(c => c.sql.startsWith('UPDATE usuarios')).params, ['ciudadano', true, targetId]);
  assert.deepEqual(changed.find(c => c.sql.startsWith('INSERT INTO usuario_roles')).params, [targetId, 'ciudadano']);
  assert.ok(changed.some(c => c.sql === 'DELETE FROM usuario_roles WHERE usuario_id=?'));
  assert.ok(changed.some(c => c.sql === 'DELETE FROM sesiones WHERE usuario_id=?'));
  assert.equal(changed.find(c => c.sql.startsWith('INSERT INTO auditoria')).params[6], 'Cambio de funciones');
  assert.ok(f.committed);
});

test('sesiones solo exponen id derivado y expiración; revocación se limita al propietario', async () => {
  const hash = 'b'.repeat(64), f = fixture({ hash });
  const sessions = await f.service.sesiones(actor);
  assert.deepEqual(Object.keys(sessions[0]), ['id', 'expiresAt']);
  assert.notEqual(sessions[0].id, hash);
  assert.equal(JSON.stringify(sessions).includes(hash), false);
  assert.deepEqual(f.calls.find(c => c.sql.startsWith('SELECT token_hash')).params.slice(0, 1), [actorId]);
  await rejectsStatus(f.service.revocarSesion(actor, 'c'.repeat(64), {}), 404);
  await f.service.revocarSesion(actor, sessions[0].id, {});
  assert.deepEqual(f.calls.find(c => c.sql.startsWith('DELETE FROM sesiones')).params, [actorId, hash]);
  assert.equal(sessions[0].id, createHash('sha256').update(`municipio:cuentas:sesion:${hash}`).digest('hex'));
});

test('contraseña actual incorrecta confirma contador y auditoría sin cambiar contraseña ni sesiones', async () => {
  const f = fixture();
  await rejectsStatus(f.service.cambiarClave(actor, { currentPassword: 'incorrecta', newPassword: 'NuevaClaveSegura2026!' }), 400);
  assert.ok(f.committed);
  assert.ok(writes(f.calls).some(c => c.sql.startsWith('INSERT INTO cuenta_intentos_clave')));
  assert.ok(writes(f.calls).some(c => c.sql.startsWith('INSERT INTO auditoria')));
  assert.ok(!writes(f.calls).some(c => /^(UPDATE usuarios|DELETE FROM sesiones)/.test(c.sql)));
  assert.ok(!JSON.stringify(writes(f.calls)).includes('incorrecta'));
});

test('cambio con contraseña actual válida guarda un hash verificable y revoca todas las sesiones', async () => {
  const currentPassword = 'ActualClaveSegura2026!', newPassword = 'NuevaClaveSegura2026!';
  const f = fixture({ passwordHash: await hashearClave(currentPassword) });
  assert.deepEqual(await f.service.cambiarClave(actor, { currentPassword, newPassword }), { changed: true, sessionsRevoked: true });
  const saved = writes(f.calls).find(c => c.sql.startsWith('UPDATE usuarios SET password_hash'));
  assert.equal(await verificarClave(newPassword, saved.params[0]), true);
  assert.equal(await verificarClave(currentPassword, saved.params[0]), false);
  assert.deepEqual(saved.params.slice(1), [actorId]);
  assert.deepEqual(writes(f.calls).find(c => c.sql.startsWith('DELETE FROM sesiones')).params, [actorId]);
  assert.ok(f.committed);
  assert.ok(!JSON.stringify(writes(f.calls)).includes(newPassword));
});

test('perfil cifrado sobrevive a una nueva instancia, admite PATCH parcial y no filtra contacto en auditoría', async () => {
  const previousKey = process.env.DATA_ENCRYPTION_KEY;
  process.env.DATA_ENCRYPTION_KEY = Buffer.alloc(32, 7).toString('base64');
  try {
    const f = fixture();
    const contact = { displayName: 'Nombre visible', email: 'contacto@example.org', phone: '+51 999 123 456' };
    const profile = await f.service.actualizarPerfil(actor, contact);
    assert.equal(profile.username, 'usuario');
    const encrypted = f.calls.find(c => c.sql.startsWith('INSERT INTO cuenta_perfiles')).params[1];
    for (const value of Object.values(contact)) assert.ok(!encrypted.includes(value));
    const another = crearServicioCuentas(f.db);
    assert.deepEqual(await another.perfil(actor), profile);
    const patched = await another.actualizarPerfil(actor, { phone: '' });
    assert.equal(patched.email, contact.email);
    assert.equal(patched.phone, '');
    const audit = f.calls.filter(c => c.sql.startsWith('INSERT INTO auditoria'));
    assert.ok(!JSON.stringify(audit).includes(contact.email));
    delete process.env.DATA_ENCRYPTION_KEY;
    await rejectsStatus(another.perfil(actor), 503);
  } finally {
    if (previousKey === undefined) delete process.env.DATA_ENCRYPTION_KEY;
    else process.env.DATA_ENCRYPTION_KEY = previousKey;
  }
});

test('revocar vínculo retira solo la proyección vigente y conserva motivo y verificador en auditoría', async () => {
  const f = fixture();
  await f.service.revocarVinculo(actor, targetId, taxpayerId, { reason: 'Autorización retirada' });
  assert.deepEqual(writes(f.calls).find(c => c.sql.startsWith('DELETE')).params, [targetId, taxpayerId]);
  const audit = writes(f.calls).find(c => c.sql.startsWith('INSERT INTO auditoria'));
  assert.equal(JSON.parse(audit.params[5]).verifiedBy, targetId);
  assert.equal(audit.params[6], 'Autorización retirada');
  assert.ok(!f.calls.some(c => /^DELETE FROM (usuarios|auditoria)/.test(c.sql)));
});

test('migración 003 es reintentable y no cambia semillas ni contraseñas', async () => {
  const f = fixture();
  assert.equal(await migrarCuentas(f.db), true);
  assert.equal(f.calls.filter(c => c.sql.startsWith('CREATE TABLE IF NOT EXISTS')).length, 2);
  assert.ok(!f.calls.some(c => /^(UPDATE|DELETE|ALTER)/.test(c.sql)));
  assert.equal(f.calls.at(-1).params[0], '003_cuentas');
  const applied = { execute: async () => [[{ version: '003_cuentas' }]], query: () => assert.fail('No debe repetir DDL') };
  assert.equal(await migrarCuentas(applied), false);
});
