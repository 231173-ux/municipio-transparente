import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { transaccion, leerJson } from '../database/connection.js';
import { ApiError } from '../middleware/errors.js';
import { factorSettings, trainingName } from './staffAccess.js';
import { accesoUsuario } from '../middleware/authorization.js';
import { crearCriptografia } from './receiptCrypto.js';
import { hashearClave, verificarClave } from './passwords.js';
import { permisosPorRol } from '../../shared/permissions.js';
import { accountRoleLabels, hasControlCharacters, validContact, validPassword } from '../../shared/accounts.js';

const fail = message => { throw new ApiError(400, message); };
const uuid = value => {
  if (typeof value !== 'string' || !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(value)) fail('Identificador no válido.');
  return value.toLowerCase();
};
function body(value, keys) {
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).some(key => !keys.includes(key))) fail('Campos no válidos.');
  return value;
}
function text(value, max, min = 1) {
  if (typeof value !== 'string' || value.trim().length < min || value.trim().length > max || hasControlCharacters(value)) fail('Texto ausente o no válido.');
  return value.trim();
}
function rolesValidos(value) {
  if (!Array.isArray(value) || !value.length || value.length > Object.keys(permisosPorRol).length || value.some(r => typeof r !== 'string' || !Object.hasOwn(permisosPorRol, r)) || new Set(value).size !== value.length) fail('Selecciona roles válidos sin duplicados.');
  return [...value].sort((a, b) => a === 'administrador' ? -1 : b === 'administrador' ? 1 : a.localeCompare(b));
}
const sessionId = hash => createHash('sha256').update(`municipio:cuentas:sesion:${hash}`).digest('hex');
const rows = async (cx, sql, params = []) => (await cx.execute(sql, params))[0];
function page(query = {}, search = false) {
  body(query, search ? ['limit', 'offset', 'q'] : ['limit', 'offset']);
  const integer = (value, fallback, max) => {
    if (value === undefined) return fallback;
    if (!/^\d{1,7}$/.test(String(value)) || !['string', 'number'].includes(typeof value) || Number(value) > max) fail('Paginación no válida.');
    return Number(value);
  };
  const limit = integer(query.limit, 25, 100);
  if (!limit) fail('El límite debe ser mayor que cero.');
  return [limit, integer(query.offset, 0, 1000000)];
}

export function crearServicioCuentas(pool) {
  let criptografia;
  function crypto() {
    // crearCriptografia admite claves efímeras: aquí se rechazan para no perder perfiles al reiniciar.
    if (!process.env.DATA_ENCRYPTION_KEY) throw new ApiError(503, 'El almacenamiento cifrado de perfiles no está configurado.');
    return criptografia ||= crearCriptografia();
  }
  async function usuario(cx, id) {
    const [row] = await rows(cx, 'SELECT id,nombre,rol,activo,creado_en FROM usuarios WHERE id=?', [uuid(id)]);
    if (!row) throw new ApiError(404, 'Cuenta no encontrada.');
    return row;
  }
  async function actorActual(cx, actor, admin = false) {
    const row = await usuario(cx, actor?.id);
    if (!row.activo) throw new ApiError(401, 'La cuenta está inhabilitada.');
    const access = await accesoUsuario(cx, row.id, row.rol);
    if (admin && !access.permisos.includes('cuentas.gestionar')) throw new ApiError(403, 'No tienes permiso para gestionar cuentas.');
    return { ...row, ...access };
  }
  async function mutar(actor, admin, trabajo) {
    return transaccion(pool, async cx => {
      const locked = await rows(cx, 'SELECT clave FROM configuracion WHERE clave=? FOR UPDATE', ['archivos_bytes']);
      if (!locked.length) throw new ApiError(503, 'Configuración inicial ausente.');
      const actual = await actorActual(cx, actor, admin);
      return trabajo(cx, actual);
    });
  }
  async function audit(cx, actor, action, id, summary = {}, reason = null) {
    await cx.execute('INSERT INTO auditoria (id,actor_id,accion,recurso,recurso_id,resumen,motivo,request_id) VALUES (?,?,?,?,?,?,?,?)',
      [randomUUID(), actor.id, action, 'usuarios', id, JSON.stringify({ result: 'SUCCESS', ...summary }), reason, actor.requestId ? uuid(actor.requestId) : null]);
  }
  async function account(cx, row) {
    return { id: row.id, username: row.nombre, roles: (await accesoUsuario(cx, row.id, row.rol)).roles, active: Boolean(row.activo), createdAt: row.creado_en };
  }
  async function profile(cx, actual) {
    const [row] = await rows(cx, 'SELECT datos_cifrados FROM cuenta_perfiles WHERE usuario_id=?', [actual.id]);
    const contact = row ? crypto().descifrar(leerJson(row.datos_cifrados)) : {};
    return { id: actual.id, username: actual.nombre, roles: actual.roles, displayName: contact.displayName || '', email: contact.email || '', phone: contact.phone || '' };
  }
  async function perfil(actor) {
    return profile(pool, await actorActual(pool, actor));
  }
  async function actualizarPerfil(actor, input) {
    body(input, ['displayName', 'email', 'phone']);
    if (!Object.keys(input).length) fail('Indica los campos a actualizar.');
    const changes = {};
    for (const [key, raw] of Object.entries(input)) {
      const value = typeof raw === 'string' ? raw.trim() : raw;
      if (!validContact(key, value)) fail('Nombre mostrado o contacto no válido.');
      changes[key] = value;
    }
    return mutar(actor, false, async (cx, actual) => {
      const previous = await profile(cx, actual);
      const contact = Object.fromEntries(['displayName', 'email', 'phone'].map(key => [key, changes[key] ?? previous[key]]));
      await cx.execute('INSERT INTO cuenta_perfiles (usuario_id,datos_cifrados) VALUES (?,?) ON DUPLICATE KEY UPDATE datos_cifrados=VALUES(datos_cifrados)', [actual.id, JSON.stringify(crypto().cifrar(contact))]);
      await audit(cx, actor, 'PERFIL_ACTUALIZADO', actual.id, { fields: Object.keys(changes) });
      return { ...previous, ...contact };
    });
  }
  async function cambiarClave(actor, input) {
    body(input, ['currentPassword', 'newPassword']);
    if (typeof input.currentPassword !== 'string' || !input.currentPassword.length || input.currentPassword.length > 128) fail('Introduce tu contraseña actual.');
    if (!validPassword(input.newPassword)) fail('La contraseña nueva debe tener entre 12 y 128 caracteres, mayúscula, minúscula, número y símbolo.');
    if (input.currentPassword === input.newPassword) fail('La contraseña nueva debe ser diferente.');
    const result = await mutar(actor, false, async (cx, actual) => {
      const now = Date.now();
      const [attempt] = await rows(cx, 'SELECT cantidad,expira FROM cuenta_intentos_clave WHERE usuario_id=?', [actual.id]);
      if (attempt && Number(attempt.expira) > now && attempt.cantidad >= 5) throw new ApiError(429, 'Espera 15 minutos antes de volver a cambiar la contraseña.');
      const [[secret]] = await cx.execute('SELECT password_hash FROM usuarios WHERE id=?', [actual.id]);
      if (!await verificarClave(input.currentPassword, secret.password_hash)) {
        const count = attempt && Number(attempt.expira) > now ? attempt.cantidad + 1 : 1;
        const expires = attempt && Number(attempt.expira) > now ? Number(attempt.expira) : now + 900000;
        await cx.execute('INSERT INTO cuenta_intentos_clave (usuario_id,cantidad,expira) VALUES (?,?,?) ON DUPLICATE KEY UPDATE cantidad=VALUES(cantidad),expira=VALUES(expira)', [actual.id, count, expires]);
        await audit(cx, actor, 'CLAVE_RECHAZADA', actual.id, { result: 'INVALID_CURRENT_PASSWORD' });
        return false; // Confirmar el contador y la auditoría antes de responder 400.
      }
      await cx.execute('UPDATE usuarios SET password_hash=? WHERE id=?', [await hashearClave(input.newPassword), actual.id]);
      await cx.execute('DELETE FROM sesiones WHERE usuario_id=?', [actual.id]);
      await cx.execute('DELETE FROM cuenta_intentos_clave WHERE usuario_id=?', [actual.id]);
      await cx.execute('UPDATE acceso_temporal SET codigo_hash=NULL,vence=NULL WHERE usuario_id=?',[actual.id]);
      await audit(cx, actor, 'CLAVE_CAMBIADA', actual.id, { sessionsRevoked: true });
      return true;
    });
    if (!result) fail('La contraseña actual no es correcta.');
    return { changed: true, sessionsRevoked: true };
  }
  async function sesiones(actor) {
    const actual = await actorActual(pool, actor);
    return (await rows(pool, 'SELECT token_hash,expira FROM sesiones WHERE usuario_id=? AND expira>? ORDER BY expira DESC', [actual.id, Date.now()]))
      .map(row => ({ id: sessionId(row.token_hash), expiresAt: new Date(Number(row.expira)).toISOString() }));
  }
  async function revocarSesion(actor, id, input) {
    body(input, []);
    if (typeof id !== 'string' || !/^[a-f0-9]{64}$/.test(id)) fail('Identificador de sesión no válido.');
    return mutar(actor, false, async (cx, actual) => {
      const sessions = await rows(cx, 'SELECT token_hash FROM sesiones WHERE usuario_id=? AND expira>?', [actual.id, Date.now()]);
      const found = sessions.find(row => sessionId(row.token_hash) === id);
      if (!found) throw new ApiError(404, 'Sesión no encontrada.');
      await cx.execute('DELETE FROM sesiones WHERE usuario_id=? AND token_hash=?', [actual.id, found.token_hash]);
      await audit(cx, actor, 'SESION_REVOCADA', actual.id);
      return { revoked: true };
    });
  }
  async function cuentas(actor, query = {}) {
    await actorActual(pool, actor, true);
    const pagination = page(query, true);
    const q = query.q === undefined ? '' : text(query.q, 60, 0);
    const found = await rows(pool, "SELECT id,nombre,rol,activo,creado_en FROM usuarios WHERE LOCATE(?,nombre)>0 ORDER BY creado_en DESC,id LIMIT ? OFFSET ?", [q, ...pagination]);
    return Promise.all(found.map(async row => {
      const item=await account(pool,row);
      return {...item,reviewName:trainingName(item.username),
        staffFactor:item.roles.some(role=>role!=='ciudadano') ? factorSettings(item.username).status : null};
    }));
  }
  const fingerprint = code => createHash('sha256').update(code).digest('hex');
  async function emitirCodigo(cx, id) {
    const code = randomBytes(24).toString('hex');
    const expires = Date.now() + 15 * 60_000;
    const digest = fingerprint(code);
    await cx.execute('INSERT INTO acceso_temporal(usuario_id,codigo_hash,vence) VALUES (?,?,?) ON DUPLICATE KEY UPDATE codigo_hash=?,vence=?',
      [id,digest,expires,digest,expires]);
    return {code,expires};
  }
  async function recuperar(actor, id, input) {
    id = uuid(id);
    body(input,['verified','reason','channel']);
    const reason = text(input.reason,60,5);
    if (input.channel !== 'IN_PERSON' || !/^[A-Za-z][A-Za-z0-9_-]{4,59}$/.test(reason))
      fail('Usa una referencia de atención presencial, por ejemplo AT-2481. No incluyas datos personales.');
    if (input.verified !== true || id === actor.id) fail('Se requiere la comprobación de identidad por otra persona autorizada.');
    return mutar(actor,true,async cx => {
      const target = await usuario(cx,id);
      if (!target.activo) fail('La cuenta está inhabilitada.');
      const result = await emitirCodigo(cx,id);
      await audit(cx,actor,'ACCESO_EMITIDO',id,{identityVerified:true,channel:input.channel,expires:result.expires},reason);
      return result;
    });
  }
  async function revocarCodigo(actor,id,input) {
    id=uuid(id);
    body(input,['reason']);
    const reason=text(input.reason,500,5);
    return mutar(actor,true,async cx=>{
      await usuario(cx,id);
      const [result]=await cx.execute('UPDATE acceso_temporal SET codigo_hash=NULL,vence=NULL WHERE usuario_id=? AND codigo_hash IS NOT NULL AND vence>?',[id,Date.now()]);
      if (!result.affectedRows) throw new ApiError(409,'La cuenta no tiene códigos vigentes.');
      await audit(cx,actor,'CODIGO_REVOCADO',id,{},reason);
      return {revoked:true};
    });
  }
  async function activar(input) {
    body(input,['code','newPassword']);
    const invalid = () => fail('Código no válido o vencido. Solicita uno nuevo.');
    if (typeof input.code !== 'string' || !/^[0-9a-f]{48}$/.test(input.code)) invalid();
    if (!validPassword(input.newPassword)) fail('Usa de 12 a 128 caracteres con mayúscula, minúscula, número y símbolo.');
    const digest = fingerprint(input.code);
    const [found] = await rows(pool,'SELECT usuario_id FROM acceso_temporal WHERE codigo_hash=? AND vence>?',[digest,Date.now()]);
    if (!found) invalid();
    const hash = await hashearClave(input.newPassword);
    return transaccion(pool,async cx => {
      const id = found.usuario_id;
      const [account] = await rows(cx,'SELECT activo FROM usuarios WHERE id=? FOR UPDATE',[id]);
      if (!account?.activo) invalid();
      const [used] = await cx.execute('UPDATE acceso_temporal SET codigo_hash=NULL,vence=NULL WHERE usuario_id=? AND codigo_hash=? AND vence>?',[id,digest,Date.now()]);
      if (!used.affectedRows) invalid();
      await cx.execute('UPDATE usuarios SET password_hash=? WHERE id=?',[hash,id]);
      await cx.execute('DELETE FROM sesiones WHERE usuario_id=?',[id]);
      await cx.execute('DELETE FROM cuenta_intentos_clave WHERE usuario_id=?',[id]);
      await audit(cx,{id},'ACCESO_RESTABLECIDO',id,{sessionsRevoked:true});
      return {updated:true};
    });
  }
  async function crearCuenta(actor, input) {
    body(input, ['username', 'password', 'roles', 'reason']);
    if (typeof input.username !== 'string' || !/^[a-zA-Z0-9_.-]{3,60}$/.test(input.username)) fail('Usuario: utiliza de 3 a 60 letras, números, punto, guion o guion bajo.');
    const invite = input.password === undefined;
    if (!invite && process.env.NODE_ENV === 'production') fail('Activa la cuenta mediante invitación.');
    if (!invite && !validPassword(input.password)) fail('Contraseña: utiliza 12 a 128 caracteres, mayúscula, minúscula, número y símbolo.');
    const roles = rolesValidos(input.roles), reason = text(input.reason, 1000, 3);
    const hash = await hashearClave(invite ? randomBytes(32).toString('hex') : input.password);
    try {
      return await mutar(actor, true, async cx => {
        const id = randomUUID();
        await cx.execute('INSERT INTO usuarios (id,nombre,password_hash,rol) VALUES (?,?,?,?)', [id, input.username, hash, roles[0]]);
        for (const role of roles) await cx.execute('INSERT INTO usuario_roles (usuario_id,rol) VALUES (?,?)', [id, role]);
        await audit(cx, actor, 'CUENTA_CREADA', id, { roles, invite }, reason);
        const created = await account(cx, await usuario(cx,id));
        if (invite) created.invitation = await emitirCodigo(cx,id);
        return created;
      });
    } catch (error) {
      if (error.code === 'ER_DUP_ENTRY') throw new ApiError(409, 'El nombre de usuario no está disponible.');
      throw error;
    }
  }
  async function actualizarCuenta(actor, id, input) {
    id = uuid(id); body(input, ['roles', 'active', 'reason']);
    if (!Object.hasOwn(input, 'roles') && !Object.hasOwn(input, 'active')) fail('Indica roles o estado.');
    if (Object.hasOwn(input, 'active') && typeof input.active !== 'boolean') fail('El estado debe ser booleano.');
    const roles = Object.hasOwn(input, 'roles') ? rolesValidos(input.roles) : null;
    const reason = text(input.reason, 1000, 3);
    return mutar(actor, true, async (cx, actual) => {
      const previous = await account(cx, await usuario(cx, id));
      const nextRoles = roles || previous.roles, active = input.active ?? previous.active;
      if (id === actual.id && (!active || (roles && JSON.stringify([...previous.roles].sort()) !== JSON.stringify([...roles].sort())))) throw new ApiError(409, 'No puedes cambiar tus propios roles ni inhabilitar tu cuenta.');
      if (previous.active && previous.roles.includes('administrador') && (!active || !nextRoles.includes('administrador'))) {
        const [count] = await rows(cx, "SELECT COUNT(*) AS total FROM usuarios u WHERE u.activo=TRUE AND (u.rol='administrador' OR EXISTS (SELECT 1 FROM usuario_roles ur WHERE ur.usuario_id=u.id AND ur.rol='administrador'))");
        if (Number(count.total) <= 1) throw new ApiError(409, 'Debe permanecer al menos un administrador activo.');
      }
      await cx.execute('UPDATE acceso_temporal SET codigo_hash=NULL,vence=NULL WHERE usuario_id=?',[id]);
      await cx.execute('UPDATE usuarios SET rol=?,activo=? WHERE id=?', [roles ? roles[0] : (await usuario(cx, id)).rol, active, id]);
      if (roles) {
        await cx.execute('DELETE FROM usuario_roles WHERE usuario_id=?', [id]);
        for (const role of roles) await cx.execute('INSERT INTO usuario_roles (usuario_id,rol) VALUES (?,?)', [id, role]);
      }
      if (roles || !active) await cx.execute('DELETE FROM sesiones WHERE usuario_id=?', [id]);
      await audit(cx, actor, 'CUENTA_ACTUALIZADA', id, { before: { roles: previous.roles, active: previous.active }, after: { roles: nextRoles, active } }, reason);
      return account(cx, await usuario(cx, id));
    });
  }
  async function roles(actor) {
    await actorActual(pool, actor, true);
    return Object.keys(permisosPorRol).map(code => ({ code, name: accountRoleLabels[code] }));
  }
  async function contribuyentes(actor, query = {}) {
    await actorActual(pool, actor, true);
    return (await rows(pool, 'SELECT id,referencia FROM contribuyentes WHERE ambiente=? ORDER BY referencia,id LIMIT ? OFFSET ?', ['SIMULATION', ...page(query)]))
      .map(row => ({ id: row.id, reference: row.referencia }));
  }
  async function vinculos(actor, id) {
    await actorActual(pool, actor, true); await usuario(pool, id);
    return (await rows(pool, 'SELECT v.contribuyente_id,v.verificado_por,c.referencia FROM vinculos_contribuyentes v JOIN contribuyentes c ON c.id=v.contribuyente_id WHERE v.usuario_id=? ORDER BY c.referencia', [uuid(id)]))
      .map(row => ({ taxpayerId: row.contribuyente_id, reference: row.referencia, verifiedBy: row.verificado_por }));
  }
  async function vincular(actor, id, input, revoke = false, taxpayerId) {
    id = uuid(id); body(input, revoke ? ['reason'] : ['taxpayerId', 'reason']);
    taxpayerId = uuid(revoke ? taxpayerId : input.taxpayerId);
    const reason = text(input.reason, 1000, 3);
    return mutar(actor, true, async (cx, actual) => {
      const target = await usuario(cx, id);
      if (actual.id === id) throw new ApiError(409, 'Otro gestor debe verificar los vínculos de tu cuenta.');
      if (!revoke && !target.activo) throw new ApiError(409, 'Activa la cuenta antes de vincularla.');
      const [taxpayer] = await rows(cx, 'SELECT id,ambiente FROM contribuyentes WHERE id=?', [taxpayerId]);
      if (!taxpayer || (!revoke && taxpayer.ambiente !== 'SIMULATION')) throw new ApiError(404, 'Contribuyente no disponible.');
      const [link] = await rows(cx, 'SELECT usuario_id,verificado_por FROM vinculos_contribuyentes WHERE usuario_id=? AND contribuyente_id=?', [id, taxpayerId]);
      if (revoke && !link) throw new ApiError(404, 'Vínculo no encontrado.');
      if (!revoke && link) throw new ApiError(409, 'El vínculo ya está verificado.');
      if (revoke) await cx.execute('DELETE FROM vinculos_contribuyentes WHERE usuario_id=? AND contribuyente_id=?', [id, taxpayerId]);
      else await cx.execute('INSERT INTO vinculos_contribuyentes (usuario_id,contribuyente_id,verificado_por) VALUES (?,?,?)', [id, taxpayerId, actual.id]);
      // La tabla municipal representa vínculos vigentes; auditoria conserva cada alta y revocación.
      await audit(cx, actor, revoke ? 'VINCULO_REVOCADO' : 'VINCULO_VERIFICADO', id, { taxpayerId, verifiedBy: link?.verificado_por || actual.id }, reason);
      return { taxpayerId, verified: !revoke };
    });
  }
  return { activar, recuperar, revocarCodigo, perfil, actualizarPerfil, cambiarClave, sesiones, revocarSesion, cuentas, crearCuenta, actualizarCuenta, roles, contribuyentes, vinculos,
    vincular: (actor, id, input) => vincular(actor, id, input),
    revocarVinculo: (actor, id, taxpayerId, input) => vincular(actor, id, input, true, taxpayerId) };
}
