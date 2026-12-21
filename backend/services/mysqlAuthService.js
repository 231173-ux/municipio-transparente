import { createHash, randomBytes, randomUUID } from "node:crypto";
import { factorSettings } from './staffAccess.js';
import { TOTP } from 'otpauth';
import { Router } from "express";
import { transaccion } from "../database/connection.js";
import { ApiError } from "../middleware/errors.js";
import { verificarClave, hashearClave } from "./passwords.js";
import { accesoUsuario } from "../middleware/authorization.js";
import { esCuentaCiudadana } from '../../shared/citizens.js';

const cookieNombre = "municipio_sesion";
const ventanaIntentos = 15 * 60 * 1000;
const resumirToken = token => createHash("sha256").update(token).digest("hex");
// Una codificación válida obliga al mismo trabajo incluso sin cuenta configurada.
const hashSimulado = `scrypt$32768$8$3$${"00".repeat(16)}$${"00".repeat(64)}`;
const credencialesIncorrectas = () => new ApiError(401, "Usuario o contraseña incorrectos.");

function tokenDe(req) {
  const cookie = req.headers.cookie?.split(";").map(valor => valor.trim()).find(valor => valor.startsWith(`${cookieNombre}=`));
  const token = cookie?.slice(cookieNombre.length + 1);
  return token?.length === 64 && /^[a-f0-9]{64}$/.test(token) ? token : null;
}

export function crearAutenticacionMySQL(pool, { reloj = Date.now, duracionMs = 7200000 } = {}) {
  const router = Router();
  const ahora = () => Number(reloj());
  const opcionesCookie = req => ({ httpOnly: true, sameSite: "strict", secure: req.secure || process.env.NODE_ENV === "production", path: "/api" });
  const datosSesion = sesion => sesion ? { id: sesion.id, usuario: sesion.usuario, expira: Number(sesion.expira), roles: sesion.roles, permisos: sesion.permisos } : null;

  async function obtenerSesion(req) {
    const tiempo = ahora();
    await pool.execute("DELETE FROM sesiones WHERE expira <= ?", [tiempo]);
    const token = tokenDe(req);
    if (!token) return null;
    const [filas] = await pool.execute("SELECT u.id, u.nombre AS usuario, u.rol, s.expira FROM sesiones s JOIN usuarios u ON u.id = s.usuario_id WHERE s.token_hash = ? AND s.expira > ? AND u.activo = TRUE", [resumirToken(token), tiempo]);
    return filas[0] ? { ...filas[0], ...await accesoUsuario(pool, filas[0].id, filas[0].rol) } : null;
  }

  async function reservarIntento(ip) {
    return transaccion(pool, async conexion => {
      // Esta fila estable serializa también el límite global de 2000 IPs.
      // Los bloqueos se liberan antes de ejecutar scrypt.
      const [configuracion] = await conexion.execute("SELECT clave FROM configuracion WHERE clave = ? FOR UPDATE", ["archivos_bytes"]);
      if (!configuracion.length) throw new Error("Configuración inicial ausente.");
      const tiempo = ahora();
      await conexion.execute("DELETE FROM intentos_login WHERE expira <= ?", [tiempo]);
      const [filas] = await conexion.execute("SELECT cantidad, expira FROM intentos_login WHERE ip = ? FOR UPDATE", [ip]);
      if (filas.length && Number(filas[0].cantidad) >= 5) return { bloqueado: true, expira: Number(filas[0].expira) };
      if (filas.length) {
        await conexion.execute("UPDATE intentos_login SET cantidad = cantidad + 1 WHERE ip = ?", [ip]);
      } else {
        const [totales] = await conexion.execute("SELECT COUNT(*) AS total FROM intentos_login");
        if (Number(totales[0].total) >= 2000) throw new ApiError(503, "Inténtalo de nuevo en unos minutos.");
        await conexion.execute("INSERT INTO intentos_login (ip, cantidad, expira) VALUES (?, ?, ?)", [ip, 1, tiempo + ventanaIntentos]);
      }
      return { bloqueado: false };
    });
  }

  router.get(["/sesion", "/me"], async (req, res) => {
    res.json({ data: datosSesion(await obtenerSesion(req)) });
  });
  router.post('/register', async (req, res) => {
    if (process.env.ALLOW_REGISTRATION !== 'true' || process.env.NODE_ENV === 'production') throw new ApiError(404, 'El registro no está habilitado.');
    if (!req.is('application/json')) throw new ApiError(415, 'Utiliza Content-Type: application/json.');
    const { usuario, clave } = req.body || {};
    if (typeof usuario !== 'string' || !/^[a-zA-Z0-9_.-]{3,60}$/.test(usuario) || typeof clave !== 'string' || clave.length < 8 || clave.length > 128 || Object.keys(req.body).some(k => !['usuario','clave'].includes(k))) throw new ApiError(400, 'Utiliza un usuario de 3 a 60 caracteres y una contraseña de al menos 8.');
    const hash = await hashearClave(clave);
    const id = randomUUID();
    try {
      await transaccion(pool, async cx => {
        await cx.execute('INSERT INTO usuarios (id,nombre,password_hash,rol) VALUES (?,?,?,?)', [id, usuario, hash, 'ciudadano']);
        await cx.execute('INSERT INTO usuario_roles (usuario_id,rol) VALUES (?,?)', [id, 'ciudadano']);
        await cx.execute('INSERT INTO auditoria (id,actor_id,accion,recurso,recurso_id,resumen,request_id) VALUES (?,?,?,?,?,?,?)', [randomUUID(),id,'CUENTA_CREADA','usuarios',id,JSON.stringify({ rol: 'ciudadano' }), req.requestId || null]);
      });
    } catch (error) { if (error.code === 'ER_DUP_ENTRY') throw new ApiError(409, 'Ese nombre de usuario no está disponible.'); throw error; }
    res.status(201).json({ data: { created: true } });
  });

  router.post("/login", async (req, res) => {
    if (!req.is("application/json")) throw new ApiError(415, "Utiliza Content-Type: application/json.");
    const body = req.body;
    if(body?.portal!==undefined&&!['ciudadano','administracion'].includes(body.portal))throw new ApiError(400,'El espacio de acceso no es válido.');
    if (!body || typeof body.usuario !== "string" || typeof body.clave !== "string" || !body.usuario.trim() || !body.clave || body.usuario.length > 60 || body.clave.length > 128) {
      throw new ApiError(400, "Introduce tu usuario y contraseña.");
    }
    const origen = req.ip;
    const intento = await reservarIntento(origen);
    if (intento.bloqueado) {
      res.set("Retry-After", String(Math.max(1, Math.ceil((intento.expira - ahora()) / 1000))));
      throw new ApiError(429, "Demasiados intentos. Espera 15 minutos antes de volver a intentarlo.");
    }
    const [usuarios] = await pool.execute("SELECT id, nombre, password_hash, rol FROM usuarios WHERE nombre = ? AND activo = TRUE", [body.usuario.trim()]);
    const usuario = usuarios[0];
    const hash = usuario?.password_hash || hashSimulado;
    const valida = await verificarClave(body.clave, hash);
    if (!valida || !usuario) {
      // Un hash malformado tampoco debe omitir el coste de autenticación.
      if (usuario && (hash.length !== 178 || !/^scrypt\$32768\$8\$3\$[a-f0-9]{32}\$[a-f0-9]{128}$/.test(hash))) await verificarClave(body.clave, hashSimulado);
      throw credencialesIncorrectas();
    }
    const token = randomBytes(32).toString("hex");
    const previo = tokenDe(req);
    const sesion = await transaccion(pool, async conexion => {
      // Mismo orden de bloqueos que el contador, incluida su eliminación.
      await conexion.execute("SELECT clave FROM configuracion WHERE clave = ? FOR UPDATE", ["archivos_bytes"]);
      const [actuales] = await conexion.execute("SELECT id, nombre, password_hash, rol FROM usuarios WHERE id = ? AND activo = TRUE FOR UPDATE", [usuario.id]);
      if (!actuales.length || actuales[0].password_hash !== hash) throw credencialesIncorrectas();
      const access=await accesoUsuario(conexion,actuales[0].id,actuales[0].rol);
      if(body.portal==='ciudadano'&&!esCuentaCiudadana(access))throw new ApiError(403,'Esta cuenta pertenece al personal. Utiliza el acceso administrador o ingresa con tu cuenta ciudadana.');
      if(body.portal==='administracion'&&esCuentaCiudadana(access))throw new ApiError(403,'Esta cuenta es ciudadana. Utiliza el acceso ciudadano.');
      const tiempo = ahora();
      if (!esCuentaCiudadana(access)) {
        const {required,secret} = factorSettings(actuales[0].nombre);
        if (required) {
          const token = body.otp;
          if (typeof secret !== 'string' || !/^[A-Z2-7]{32,}$/.test(secret) ||
              typeof token !== 'string' || !/^[0-9]{6}$/.test(token))
            throw credencialesIncorrectas();
          const delta = new TOTP({secret}).validate({token, timestamp:tiempo, window:1});
          if (delta === null) throw credencialesIncorrectas();
          const step = Math.floor(tiempo / 30000) + delta;
          const [[record]] = await conexion.execute('SELECT ultimo_paso FROM acceso_temporal WHERE usuario_id=? FOR UPDATE',[usuario.id]);
          if (record?.ultimo_paso != null && Number(record.ultimo_paso) >= step) throw credencialesIncorrectas();
          await conexion.execute('INSERT INTO acceso_temporal(usuario_id,ultimo_paso) VALUES (?,?) ON DUPLICATE KEY UPDATE ultimo_paso=?',[usuario.id,step,step]);
        }
      }
      const expira = tiempo + duracionMs;
      await conexion.execute("DELETE FROM sesiones WHERE expira <= ?", [tiempo]);
      if (previo) await conexion.execute("DELETE FROM sesiones WHERE token_hash = ?", [resumirToken(previo)]);
      await conexion.execute("INSERT INTO sesiones (token_hash, usuario_id, expira) VALUES (?, ?, ?)", [resumirToken(token), usuario.id, expira]);
      await conexion.execute("DELETE FROM intentos_login WHERE ip = ?", [origen]);
      await conexion.execute('INSERT INTO auditoria (id,actor_id,accion,recurso,recurso_id,resumen,request_id) VALUES (?,?,?,?,?,?,?)', [randomUUID(), usuario.id, 'SESION_INICIADA', 'usuarios', usuario.id, JSON.stringify({ resultado: 'CORRECTO' }), req.requestId || null]);
      return { id: actuales[0].id, usuario: actuales[0].nombre, expira, ...access };
    });
    res.cookie(cookieNombre, token, { ...opcionesCookie(req), maxAge: duracionMs });
    res.json({ data: datosSesion(sesion) });
  });

  router.post("/logout", async (req, res) => {
    if (!req.is("application/json")) throw new ApiError(415, "Utiliza Content-Type: application/json.");
    const token = tokenDe(req);
    if (token) await pool.execute("DELETE FROM sesiones WHERE token_hash = ?", [resumirToken(token)]);
    res.clearCookie(cookieNombre, opcionesCookie(req));
    res.status(204).end();
  });

  return {
    router,
    async requerirSesion(req, res, next) {
      try {
        const sesion = await obtenerSesion(req);
        if (!sesion) return next(new ApiError(401, "Tu sesión ha finalizado. Inicia sesión para continuar."));
        req.admin = { id: sesion.id, usuario: sesion.usuario, rol: sesion.rol, roles: sesion.roles, permisos: sesion.permisos, requestId: req.requestId };
        next();
      } catch (error) {
        next(error);
      }
    },
  };
}
