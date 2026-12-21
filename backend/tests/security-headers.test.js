import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { crearApp } from "../app.js";
import { crearAutenticacion } from "../services/authService.js";

const credenciales = { usuario: "admin-cabeceras", clave: "Clave-exclusiva-cabeceras" };

async function levantar(t) {
  const server = crearApp({ autenticacion: crearAutenticacion(credenciales) }).listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }));
  return `http://127.0.0.1:${server.address().port}`;
}

test("cabeceras de seguridad activas y sin huellas del servidor", async t => {
  const base = await levantar(t);
  const respuesta = await fetch(`${base}/api/salud`);
  assert.equal(respuesta.status, 200);
  assert.equal(respuesta.headers.get("x-frame-options"), "SAMEORIGIN");
  assert.match(respuesta.headers.get("permissions-policy") || "", /camera=\(\)/);
  assert.match(respuesta.headers.get("content-security-policy") || "", /frame-ancestors 'self'/);
  assert.equal(respuesta.headers.get("x-content-type-options"), "nosniff");
  assert.equal(respuesta.headers.get("referrer-policy"), "no-referrer");
  assert.equal(respuesta.headers.get("x-powered-by"), null);
});

test("el JSON escapa caracteres que podrían incrustarse como HTML", async t => {
  const base = await levantar(t);
  const acceso = await fetch(`${base}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(credenciales),
  });
  assert.equal(acceso.status, 200);
  const cookie = acceso.headers.get("set-cookie").split(";")[0];
  const creado = await fetch(`${base}/api/admin/presupuestos`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: cookie },
    body: JSON.stringify({ anio: 2026, categoria: "Obras & Servicios", asignado: 1000, ejecutado: 0, publicado: false, descripcion: "" }),
  });
  assert.equal(creado.status, 201);
  const texto = await creado.text();
  assert.doesNotMatch(texto, /& Servicios/);
  assert.match(texto, /\\u0026/);
  assert.equal(JSON.parse(texto).data.categoria, "Obras & Servicios");
});
