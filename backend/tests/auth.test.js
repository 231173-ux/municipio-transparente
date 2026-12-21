import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { crearApp } from "../app.js";
import { crearAutenticacion } from "../services/authService.js";

const credenciales = { usuario: "admin-pruebas", clave: "1234" };
async function api(t, opciones = credenciales) {
  const server = crearApp({ autenticacion: crearAutenticacion(opciones) }).listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }));
  const base = `http://127.0.0.1:${server.address().port}/api`;
  return (ruta, { body, headers, ...options } = {}) => fetch(`${base}${ruta}`, {
    ...options, headers: { ...(body === undefined ? {} : { "Content-Type": "application/json" }), ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}
async function login(request, cookie) {
  const respuesta = await request("/auth/login", { method: "POST", body: credenciales, headers: cookie ? { Cookie: cookie } : {} });
  assert.equal(respuesta.status, 200);
  return respuesta.headers.get("set-cookie").split(";")[0];
}

test("sin sesión se bloquean todos los módulos administrativos, escrituras y archivos privados", async t => {
  const request = await api(t);
  assert.deepEqual(await (await request("/auth/sesion")).json(), { data: null });
  for (const recurso of ["presupuestos", "obras", "contrataciones", "documentos"]) {
    assert.equal((await request(`/${recurso}`)).status, 200);
    for (const [method, ruta] of [["GET", ""], ["GET", "/1"], ["POST", ""], ["PUT", "/1"], ["PATCH", "/1/publicacion"], ["DELETE", "/1"]]) {
      assert.equal((await request(`/admin/${recurso}${ruta}`, { method })).status, 401);
    }
  }
  assert.equal((await request("/admin/documentos/4/archivo")).status, 401);
  assert.equal((await request("/documentos/4/archivo")).status, 404);
  assert.equal((await request("/admin/obras", { headers: { Cookie: `municipio_sesion=${"a".repeat(64)}` } })).status, 401);
});

test("login verifica usuario y clave, devuelve cookie HttpOnly y restaura la sesión", async t => {
  const request = await api(t);
  for (const body of [{ ...credenciales, usuario: "otro" }, { ...credenciales, clave: "incorrecta" }]) {
    const respuesta = await request("/auth/login", { method: "POST", body });
    assert.equal(respuesta.status, 401);
    assert.equal(respuesta.headers.get("set-cookie"), null);
    assert.deepEqual(await respuesta.json(), { error: { mensaje: "Usuario o contraseña incorrectos." } });
  }
  const respuesta = await request("/auth/login", { method: "POST", body: credenciales, headers: { Origin: "http://127.0.0.1:5173" } });
  assert.equal(respuesta.status, 200);
  assert.equal(respuesta.headers.get("access-control-allow-credentials"), "true");
  const cabecera = respuesta.headers.get("set-cookie");
  for (const valor of [/HttpOnly/, /SameSite=Strict/, /Path=\/api/, /Max-Age=7200/]) assert.match(cabecera, valor);
  const { data } = await respuesta.json();
  assert.deepEqual(Object.keys(data).sort(), ["expira", "usuario"]);
  assert.equal(data.usuario, credenciales.usuario);
  assert.ok(data.expira > Date.now());
  const headers = { Cookie: cabecera.split(";")[0] };
  assert.deepEqual(await (await request("/auth/sesion", { headers })).json(), { data });
  assert.equal((await request("/admin/obras", { headers })).status, 200);
  assert.equal((await request("/admin/documentos/4/archivo", { headers })).status, 200);
});

test("reiniciar sesión rota el token y cerrar sesión invalida incluso su reproducción", async t => {
  const request = await api(t);
  const primera = await login(request);
  const segunda = await login(request, primera);
  assert.notEqual(primera, segunda);
  assert.equal((await request("/admin/obras", { headers: { Cookie: primera } })).status, 401);
  const headers = { Cookie: segunda };
  const salida = await request("/auth/logout", { method: "POST", body: {}, headers });
  assert.equal(salida.status, 204);
  assert.match(salida.headers.get("set-cookie"), /Expires=Thu, 01 Jan 1970/);
  assert.equal((await request("/admin/obras", { headers })).status, 401);
  assert.deepEqual(await (await request("/auth/sesion", { headers })).json(), { data: null });
  assert.equal((await request("/auth/logout", { method: "POST", body: {}, headers })).status, 204);
});

test("sesiones caducadas o de otra instancia del backend no autorizan acceso", async t => {
  let ahora = Date.now();
  const request = await api(t, { ...credenciales, reloj: () => ahora, duracionMs: 1000 });
  const headers = { Cookie: await login(request) };
  const otra = await api(t);
  assert.equal((await otra("/admin/obras", { headers })).status, 401);
  ahora += 1001;
  assert.equal((await request("/admin/obras", { headers })).status, 401);
});

test("cinco intentos fallidos bloquean el acceso durante quince minutos", async t => {
  let ahora = Date.now();
  const request = await api(t, { ...credenciales, reloj: () => ahora });
  for (let i = 0; i < 5; i++) assert.equal((await request("/auth/login", { method: "POST", body: { ...credenciales, clave: "incorrecta" } })).status, 401);
  const respuesta = await request("/auth/login", { method: "POST", body: credenciales });
  assert.equal(respuesta.status, 429);
  assert.equal(respuesta.headers.get("retry-after"), "900");
  ahora += 900001;
  await login(request);
});

test("orígenes ajenos y cuerpos inválidos no permiten iniciar o cerrar sesiones", async t => {
  const request = await api(t);
  const cookie = await login(request);
  for (const ruta of ["login", "logout"]) {
    assert.equal((await request(`/auth/${ruta}`, { method: "POST", body: credenciales, headers: { Cookie: cookie, Origin: "https://ajeno.example" } })).status, 403);
    assert.equal((await request(`/auth/${ruta}`, { method: "POST", headers: { Cookie: cookie, "Content-Type": "text/plain" } })).status, 415);
  }
  for (const body of [{}, { usuario: "admin", clave: 123 }, { usuario: "", clave: "abc" }]) assert.equal((await request("/auth/login", { method: "POST", body })).status, 400);
  assert.equal((await request("/admin/obras", { headers: { Cookie: cookie } })).status, 200);
});

test("sin configuración no existe una contraseña predeterminada", async t => {
  const request = await api(t, {});
  assert.equal((await request("/auth/login", { method: "POST", body: credenciales })).status, 503);
  assert.equal((await request("/obras")).status, 200);
  assert.throws(() => crearAutenticacion({ clave: "123" }), /ADMIN_PASSWORD/);
});
