import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { once } from "node:events";
import { crearApp } from "../app.js";
import { crearAutenticacion } from "../services/authService.js";

const pdf = readFileSync(new URL("../assets/documento-1.pdf", import.meta.url));
const presupuesto = { anio: 2026, categoria: "Área de prueba", asignado: 1000, ejecutado: 250, publicado: false, descripcion: "Registro de prueba" };
const obra = { anio: 2026, nombre: "Obra nueva", categoria: "Vías", ubicacion: "Sector Norte", presupuesto: 2000, avance: 20, estado: "En ejecución", visual: "road", publicado: false };
const contratacion = { anio: 2026, nombre: "Proceso nuevo", codigo: "TEST-001", categoria: "Bienes", proveedor: "Proveedor", monto: 1000, estado: "En convocatoria", fecha: "2026-10-07", publicado: false };
const documento = { anio: 2026, titulo: "Informe nuevo", categoria: "Presupuesto", fecha: "2026-10-07", publicado: false, archivo: { nombre: "informe-área.pdf", tipo: "application/pdf", contenido: pdf.toString("base64") } };

async function api(t) {
  const credenciales = { usuario: "admin-pruebas", clave: "Clave-exclusiva-de-pruebas" };
  const server = crearApp({ autenticacion: crearAutenticacion(credenciales) }).listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }));
  const base = `http://127.0.0.1:${server.address().port}`;
  const acceso = await fetch(`${base}/api/auth/login`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(credenciales) });
  assert.equal(acceso.status, 200);
  const cookie = acceso.headers.get("set-cookie").split(";")[0];
  return async (ruta, { body, headers, ...options } = {}) => fetch(`${base}/api${ruta}`, {
    ...options, headers: { Cookie: cookie, ...(body === undefined ? {} : { "Content-Type": "application/json" }), ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

test("salud, listados públicos y administrativos: solo publicados en la consulta pública", async t => {
  const request = await api(t);
  assert.deepEqual(await (await request("/salud")).json(), { estado: "ok", almacenamiento: "memoria" });
  for (const [clave, cantidad, borrador] of [["presupuestos", 7, 5], ["obras", 4, 4], ["contrataciones", 4, 5], ["documentos", 4, 4]]) {
    const respuesta = await request(`/${clave}`);
    const { data, total } = await respuesta.json();
    assert.equal(total, cantidad);
    assert.ok(data.every(item => item.publicado));
    assert.equal(respuesta.headers.get("cache-control"), "no-store");
    assert.equal((await (await request(`/admin/${clave}`)).json()).total, cantidad + 1);
    assert.equal((await request(`/${clave}/${borrador}`)).status, 404);
    assert.equal((await request(`/admin/${clave}/${borrador}`)).status, 200);
  }
});

test("filtros REST por palabra sin tildes, año, categoría, estado y publicación", async t => {
  const request = await api(t);
  assert.equal((await (await request("/obras?q=rehabilitacion&anio=2025&estado=Finalizada")).json()).total, 1);
  assert.equal((await (await request("/presupuestos?categoria=Infraestructura&anio=2026")).json()).total, 1);
  assert.equal((await (await request("/admin/documentos?publicado=false")).json()).total, 1);
  assert.deepEqual((await (await request("/obras?q=noexiste")).json()).data, []);
  for (const query of ["publicado=false", "anio=texto", "anio=1999", "q=a&q=b", "desconocido=x"]) {
    assert.equal((await request(`/obras?${query}`)).status, 400);
  }
});

for (const [clave, registro, campo] of [["presupuestos", presupuesto, "categoria"], ["obras", obra, "nombre"], ["contrataciones", contratacion, "nombre"], ["documentos", documento, "titulo"]]) {
  test(`ciclo REST completo de ${clave}: POST, GET, PUT, PATCH, DELETE`, async t => {
    const request = await api(t);
    const creado = await request(`/admin/${clave}`, { method: "POST", body: registro });
    assert.equal(creado.status, 201);
    const { data } = await creado.json();
    const ruta = `/${clave}/${data.id}`;
    assert.equal(creado.headers.get("location"), `/api/admin${ruta}`);
    assert.equal((await request(ruta)).status, 404);
    const editado = { ...registro, [campo]: "Registro editado" };
    if (clave === "documentos") delete editado.archivo;
    assert.equal((await request(`/admin${ruta}`, { method: "PUT", body: editado })).status, 200);
    assert.equal((await request(`/admin${ruta}/publicacion`, { method: "PATCH", body: { publicado: true } })).status, 200);
    // Publicar es idempotente: repetir la petición no cambia a borrador.
    await request(`/admin${ruta}/publicacion`, { method: "PATCH", body: { publicado: true } });
    assert.equal((await (await request(ruta)).json()).data[campo], "Registro editado");
    if (clave === "documentos") {
      const archivo = await request(`${ruta}/archivo?descargar=1`);
      assert.equal(archivo.headers.get("content-type"), "application/pdf");
      assert.match(archivo.headers.get("content-disposition"), /attachment; filename\*=UTF-8''informe-%C3%A1rea.pdf/);
      assert.deepEqual(Buffer.from(await archivo.arrayBuffer()), pdf);
    }
    await request(`/admin${ruta}/publicacion`, { method: "PATCH", body: { publicado: false } });
    assert.equal((await request(ruta)).status, 404);
    const eliminado = await request(`/admin${ruta}`, { method: "DELETE" });
    assert.equal(eliminado.status, 204);
    assert.equal(await eliminado.text(), "");
    assert.equal((await request(`/admin${ruta}`)).status, 404);
    assert.equal((await request(`/admin${ruta}`, { method: "DELETE" })).status, 404);
    if (clave === "documentos") assert.equal((await request(`/admin${ruta}/archivo`)).status, 404);
  });
}

for (const [nombre, clave, body] of [
  ["montos incoherentes", "presupuestos", { ...presupuesto, ejecutado: 1001 }],
  ["números enviados como texto", "presupuestos", { ...presupuesto, asignado: "1000" }],
  ["año fuera de rango", "presupuestos", { ...presupuesto, anio: 1999 }],
  ["campos inesperados", "presupuestos", { ...presupuesto, id: 1 }],
  ["booleano inválido", "presupuestos", { ...presupuesto, publicado: "false" }],
  ["texto vacío", "presupuestos", { ...presupuesto, categoria: "   " }],
  ["texto demasiado largo", "presupuestos", { ...presupuesto, categoria: "a".repeat(181) }],
  ["avance fraccionario", "obras", { ...obra, avance: 1.5 }],
  ["obra finalizada incompleta", "obras", { ...obra, estado: "Finalizada", avance: 99 }],
  ["estado desconocido", "obras", { ...obra, estado: "Incorrecto" }],
  ["fecha inexistente", "contrataciones", { ...contratacion, fecha: "2026-02-30" }],
  ["fecha de otro año", "contrataciones", { ...contratacion, fecha: "2025-10-07" }],
  ["documento sin archivo", "documentos", { ...documento, archivo: undefined }],
  ["extensión falsa", "documentos", { ...documento, archivo: { ...documento.archivo, contenido: Buffer.from("no es PDF").toString("base64") } }],
  ["ruta en nombre de archivo", "documentos", { ...documento, archivo: { ...documento.archivo, nombre: "../informe.pdf" } }],
]) {
  test(`validación del servidor rechaza ${nombre} sin alterar los datos`, async t => {
    const request = await api(t);
    const antes = await (await request(`/admin/${clave}`)).json();
    const response = await request(`/admin/${clave}`, { method: "POST", body });
    assert.equal(response.status, 400);
    assert.equal(typeof (await response.json()).error.mensaje, "string");
    assert.deepEqual(await (await request(`/admin/${clave}`)).json(), antes);
  });
}

test("contrataciones duplicadas devuelven 409", async t => {
  const request = await api(t);
  const response = await request("/admin/contrataciones", { method: "POST", body: { ...contratacion, codigo: "proc-2026-001" } });
  assert.equal(response.status, 409);
});

test("CORS permite el frontend y su preflight, rechaza otro origen antes de modificar datos", async t => {
  const request = await api(t);
  const permitido = await request("/obras", { headers: { Origin: "http://localhost:5173" } });
  assert.equal(permitido.headers.get("access-control-allow-origin"), "http://localhost:5173");
  const preflight = await request("/admin/obras", { method: "OPTIONS", headers: { Origin: "http://127.0.0.1:5173", "Access-Control-Request-Method": "POST", "Access-Control-Request-Headers": "content-type" } });
  assert.equal(preflight.status, 204);
  assert.match(preflight.headers.get("access-control-allow-methods"), /POST/);
  assert.match(preflight.headers.get("access-control-allow-headers"), /Content-Type/i);
  const bloqueado = await request("/admin/obras", { method: "POST", body: obra, headers: { Origin: "https://otro.example" } });
  assert.equal(bloqueado.status, 403);
  assert.equal(bloqueado.headers.get("access-control-allow-origin"), null);
  assert.equal((await (await request("/admin/obras")).json()).total, 5);
});

test("archivos iniciales, borradores y sustitución de un archivo", async t => {
  const request = await api(t);
  assert.equal((await request("/documentos/4/archivo")).status, 404);
  assert.equal((await request("/admin/documentos/4/archivo")).status, 200);
  for (const id of [1, 2, 3, 5]) assert.equal((await request(`/documentos/${id}/archivo`)).status, 200);
  const { data } = await (await request("/admin/documentos", { method: "POST", body: documento })).json();
  const cambiado = { ...documento, archivo: { ...documento.archivo, nombre: "otro.pdf" } };
  assert.equal((await request(`/admin/documentos/${data.id}`, { method: "PUT", body: cambiado })).status, 200);
  assert.match((await request(`/admin/documentos/${data.id}/archivo`)).headers.get("content-disposition"), /otro.pdf/);
});

test("HTTP: JSON inválido, tipo incorrecto, rutas inexistentes y límites de tamaño", async t => {
  const request = await api(t);
  assert.equal((await request("/admin/obras", { method: "POST", body: {}, headers: { "Content-Type": "text/plain" } })).status, 415);
  assert.equal((await request("/admin/obras", { method: "POST", body: [] })).status, 400);
  assert.equal((await request("/admin/obras/1/publicacion", { method: "PATCH", body: { publicado: "true" } })).status, 400);
  assert.equal((await request("/inexistente")).status, 404);
  assert.equal((await request("/__proto__")).status, 404);
  assert.equal((await request("/obras", { method: "POST", body: obra })).status, 404);
  assert.equal((await request("/admin/obras/inexistente", { method: "PUT", body: obra })).status, 404);
  const grande = { ...documento, archivo: { ...documento.archivo, contenido: "a".repeat(14 * 1024 * 1024) } };
  assert.equal((await request("/admin/documentos", { method: "POST", body: grande })).status, 413);
  assert.equal((await request("/admin/obras", { method: "POST", body: { texto: "a".repeat(16 * 1024 * 1024) } })).status, 413);
  // Petición directa para que el JSON llegue malformado.
  const server = crearApp().listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => { server.close(); server.closeAllConnections(); });
  const response = await fetch(`http://127.0.0.1:${server.address().port}/api/admin/obras`, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{" });
  assert.equal(response.status, 400);
  assert.match((await response.json()).error.mensaje, /JSON válido/);
});

test("la memoria persiste entre peticiones y una nueva instancia restaura los datos iniciales", async t => {
  const request = await api(t);
  const otraInstancia = await api(t);
  const { data } = await (await request("/admin/presupuestos", { method: "POST", body: presupuesto })).json();
  assert.equal((await request(`/admin/presupuestos/${data.id}`)).status, 200);
  assert.equal((await otraInstancia(`/admin/presupuestos/${data.id}`)).status, 404);
  assert.equal((await (await otraInstancia("/admin/presupuestos")).json()).total, 8);
});
