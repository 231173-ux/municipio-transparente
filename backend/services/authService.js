import { createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { Router } from "express";
import { ApiError } from "../middleware/errors.js";
// Adaptador en memoria para pruebas; backend/server.js utiliza mysqlAuthService.

const derivarClave = promisify(scrypt);
const opcionesHash = { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 };
const cookieNombre = "municipio_sesion";
const ventanaIntentos = 15 * 60 * 1000;
const resumirToken = token => createHash("sha256").update(token).digest("hex");

export function crearAutenticacion({ usuario = "admin", clave, reloj = Date.now, duracionMs = 2 * 60 * 60 * 1000 } = {}) {
  if (clave !== undefined && (typeof clave !== "string" || clave.length < 4 || clave.length > 128)) {
    throw new Error("ADMIN_PASSWORD debe tener entre 4 y 128 caracteres.");
  }
  if (typeof usuario !== "string" || !usuario.trim() || usuario.length > 60) throw new Error("ADMIN_USER no es válido.");
  const nombre = usuario.trim();
  const sal = randomBytes(16);
  // Únicamente se conserva el hash derivado; nunca se devuelve al cliente.
  const hashEsperado = clave === undefined ? null : derivarClave(clave, sal, 64, opcionesHash);
  const sesiones = new Map();
  const intentos = new Map();
  const router = Router();
  const opcionesCookie = req => ({ httpOnly: true, sameSite: "strict", secure: req.secure || process.env.NODE_ENV === "production", path: "/api" });

  function tokenDe(req) {
    const cookie = req.headers.cookie?.split(";").map(value => value.trim()).find(value => value.startsWith(`${cookieNombre}=`));
    const token = cookie?.slice(cookieNombre.length + 1);
    return token && /^[a-f0-9]{64}$/.test(token) ? token : null;
  }
  function limpiarCaducados() {
    const ahora = reloj();
    for (const [id, sesion] of sesiones) if (sesion.expira <= ahora) sesiones.delete(id);
    for (const [id, intento] of intentos) if (intento.expira <= ahora) intentos.delete(id);
  }
  function obtenerSesion(req) {
    limpiarCaducados();
    const token = tokenDe(req);
    return token ? sesiones.get(resumirToken(token)) : null;
  }
  function invalidar(req) {
    const token = tokenDe(req);
    if (token) sesiones.delete(resumirToken(token));
  }
  const datosSesion = sesion => sesion ? { usuario: nombre, expira: sesion.expira } : null;

  router.get("/sesion", (req, res) => res.json({ data: datosSesion(obtenerSesion(req)) }));
  router.post("/login", async (req, res) => {
    if (!req.is("application/json")) throw new ApiError(415, "Utiliza Content-Type: application/json.");
    if (!hashEsperado) throw new ApiError(503, "El acceso administrativo todavía no está configurado en el servidor.");
    const body = req.body;
    if (!body || typeof body.usuario !== "string" || typeof body.clave !== "string" || !body.usuario.trim() || !body.clave || body.usuario.length > 60 || body.clave.length > 128) {
      throw new ApiError(400, "Introduce tu usuario y contraseña.");
    }
    limpiarCaducados();
    const origen = req.ip;
    const intento = intentos.get(origen) || { cantidad: 0, expira: reloj() + ventanaIntentos };
    if (intento.cantidad >= 5) {
      res.set("Retry-After", String(Math.ceil((intento.expira - reloj()) / 1000)));
      throw new ApiError(429, "Demasiados intentos. Espera 15 minutos antes de volver a intentarlo.");
    }
    if (!intentos.has(origen) && intentos.size >= 1000) throw new ApiError(503, "Inténtalo de nuevo en unos minutos.");
    intento.cantidad += 1;
    intentos.set(origen, intento);
    const hashRecibido = await derivarClave(body.clave, sal, 64, opcionesHash);
    if (!timingSafeEqual(hashRecibido, await hashEsperado) || body.usuario.trim() !== nombre) {
      throw new ApiError(401, "Usuario o contraseña incorrectos.");
    }
    intentos.delete(origen);
    invalidar(req);
    if (sesiones.size >= 1000) throw new ApiError(503, "No se puede abrir otra sesión en este momento.");
    const token = randomBytes(32).toString("hex");
    const sesion = { expira: reloj() + duracionMs };
    sesiones.set(resumirToken(token), sesion);
    res.cookie(cookieNombre, token, { ...opcionesCookie(req), maxAge: duracionMs });
    res.json({ data: datosSesion(sesion) });
  });
  router.post("/logout", (req, res) => {
    if (!req.is("application/json")) throw new ApiError(415, "Utiliza Content-Type: application/json.");
    invalidar(req);
    res.clearCookie(cookieNombre, opcionesCookie(req));
    res.status(204).end();
  });
  return {
    router,
    requerirSesion(req, res, next) {
      if (!obtenerSesion(req)) return next(new ApiError(401, "Tu sesión ha finalizado. Inicia sesión para continuar."));
      next();
    },
  };
}
