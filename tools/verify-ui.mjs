// Verificación opcional: usa Playwright ya disponible, sin añadirlo a la aplicación.
// PLAYWRIGHT_MODULE puede apuntar al paquete de un entorno de herramientas externo.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import fs from "node:fs/promises";
import { once } from "node:events";
import { resolve, join, dirname, basename } from "node:path";
import { createServer } from "vite";
import { crearApp } from "../backend/app.js";
import { crearAutenticacion } from "../backend/services/authService.js";
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
// Por defecto cada recorrido usa servidores aislados y datos nuevos.
let apiServer;
let viteServer;
let cacheDir;
const testResultsDir = resolve(".test-results");
let base = process.env.APP_URL;
const usuario = process.env.TEST_ADMIN_USER || "admin-pruebas";
const clave = process.env.TEST_ADMIN_PASSWORD || "Clave-exclusiva-de-pruebas";
if (base && !process.env.TEST_ADMIN_PASSWORD) throw new Error("Define TEST_ADMIN_PASSWORD para probar un servidor externo.");
if (!base) {
  await fs.mkdir(testResultsDir, { recursive: true });
  // Cada ejecución usa su propia caché: nunca invalida la del Vite del usuario.
  cacheDir = await fs.mkdtemp(join(testResultsDir, "vite-cache-"));
  const origenes = [];
  apiServer = crearApp({ origenes, autenticacion: crearAutenticacion({ usuario, clave }) }).listen(0, "127.0.0.1");
  await once(apiServer, "listening");
  const apiUrl = `http://127.0.0.1:${apiServer.address().port}/api`;
  viteServer = await createServer({
    cacheDir,
    server: { host: "127.0.0.1", port: 0 },
    define: { "import.meta.env.VITE_API_URL": JSON.stringify(apiUrl) },
  });
  await viteServer.listen();
  base = `http://127.0.0.1:${viteServer.httpServer.address().port}`;
  origenes.push(base);
}
const browser = await chromium.launch({ headless: true, ...(process.env.BROWSER_EXECUTABLE ? { executablePath: process.env.BROWSER_EXECUTABLE } : process.platform === "win32" ? { channel: "msedge" } : {}) });
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 }, acceptDownloads: true });
const capturar = options => process.env.NO_SCREENSHOTS === "1" ? Promise.resolve() : page.screenshot(options);
const errors = [];
const failures = [];
const checks = [];
const apiMethods = new Set();
page.on("request", request => { if (new URL(request.url()).pathname.startsWith("/api/")) apiMethods.add(request.method()); });
page.on("pageerror", (error) => errors.push(error.message));
page.on("console", (message) => { if (message.type() === "error") errors.push(`${message.text()} ${message.location().url}`); });
page.on("response", (response) => { if (response.status() >= 400 && (response.url().startsWith(base) || new URL(response.url()).pathname.startsWith("/api/"))) failures.push(`${response.status()} ${response.url()}`); });
await page.addInitScript(() => {
  window.__objectUrls = { created: [], revoked: [] };
  const create = URL.createObjectURL.bind(URL);
  const revoke = URL.revokeObjectURL.bind(URL);
  URL.createObjectURL = (file) => { const url = create(file); window.__objectUrls.created.push(url); return url; };
  URL.revokeObjectURL = (url) => { window.__objectUrls.revoked.push(url); revoke(url); };
});
const visible = async (locator) => { await locator.waitFor({ state: "visible" }); };
const nav = (nombre) => page.getByRole("navigation", { name: "Navegación principal", exact: true }).getByRole("link", { name: nombre, exact: true });
const adminNav = (nombre) => page.getByRole("navigation", { name: "Administración", exact: true }).getByRole("link", { name: nombre, exact: true });
const adminRecord = (nombre) => page.locator(".admin-record").filter({ has: page.getByRole("heading", { name: nombre, exact: true }) });
async function login() {
  await nav("Acceso administrador").click();
  if (await page.getByLabel("Nombre de usuario").isVisible()) {
    await page.getByLabel("Nombre de usuario").fill(usuario);
    await page.getByLabel("Contraseña", { exact: true }).fill(clave);
    await page.getByRole("button", { name: "Ingresar al panel" }).click();
  }
  await visible(page.getByRole("heading", { name: "Panel de administración" }));
}
await fs.mkdir(".test-results", { recursive: true });
try {
  await page.goto(base);
  await visible(page.getByRole("heading", { level: 1 }));
  assert.match(await page.locator(".stats-grid").innerText(), /12,500,000/);
  assert.match(await page.locator(".stats-grid").innerText(), /66.7%/);
  await page.getByLabel("Año de consulta").selectOption("2025");
  assert.match(await page.locator(".stats-grid").innerText(), /9,400,000/);
  assert.match(await page.locator(".stats-grid").innerText(), /90.4%/);
  await page.getByLabel("Año de consulta").selectOption("2026");
  await capturar({ path: ".test-results/home-desktop.png", fullPage: true });
  checks.push("Indicadores y cambio de año");

  await page.getByLabel("Buscar en el portal").fill("agua");
  await page.getByRole("button", { name: "Buscar", exact: true }).click();
  await visible(page.getByRole("heading", { name: "Encuentra información" }));
  assert.equal(await page.locator(".search-result").count(), 2);
  assert.equal(await nav("Buscar").getAttribute("aria-current"), "page");
  assert.match(await page.locator(".search-context").innerText(), /agua/);
  await page.getByLabel("Módulo", { exact: true }).selectOption("obras");
  assert.equal(await page.locator(".search-result").count(), 1);
  assert.match(await page.locator(".search-summary [role=status]").innerText(), /^1 registro publicado/);
  await page.reload();
  await visible(page.locator(".search-result").first());
  assert.equal(await page.getByLabel("Palabra clave").inputValue(), "agua");
  assert.equal(await page.getByLabel("Módulo", { exact: true }).inputValue(), "obras");
  await page.getByLabel("Palabra clave").fill("zzzzsinresultados");
  await visible(page.getByRole("heading", { name: "No encontramos resultados" }));
  await page.getByRole("button", { name: "Limpiar filtros" }).first().click();
  await visible(page.locator(".search-result").first());
  assert.equal(await page.locator(".search-result").count(), 19);
  assert.equal(await page.locator(".search-context").innerText(), "Información disponible");
  assert.equal(await page.getByRole("button", { name: "Limpiar filtros" }).isDisabled(), true);
  await capturar({ path: ".test-results/search-desktop.png", fullPage: true });
  checks.push("Búsqueda global, filtro de módulo y estado vacío");

  for (const [ruta, nombre] of [["presupuesto", "Presupuesto"], ["obras", "Obras y proyectos"], ["contrataciones", "Contrataciones"], ["documentos", "Documentos"]]) {
    await nav(nombre).click();
    await visible(page.getByRole("heading", { level: 1, name: nombre, exact: true }));
    assert.equal(await page.locator(".public-nav [aria-current=page]").count(), 1);
    await page.getByLabel("Buscar información").fill("zzzzsinresultados");
    await visible(page.getByRole("heading", { name: "No encontramos resultados" }));
    await page.getByRole("button", { name: "Limpiar filtros" }).first().click();
    await page.getByLabel("Año", { exact: true }).selectOption("2025");
    assert.ok(!(await page.locator("main").innerText()).includes("2026 ·"));
    await page.getByRole("button", { name: "Limpiar filtros" }).first().click();
    if (ruta === "obras") {
      const ilustraciones = new Set();
      for (const card of await page.locator(".project-card").all()) {
        await card.hover();
        const source = await card.locator(".project-art-image").evaluate(async element => {
          await element.decode();
          if (!element.naturalWidth || !element.naturalHeight) throw new Error("Ilustración sin contenido");
          return element.currentSrc;
        });
        ilustraciones.add(source);
        const layout = await card.evaluate((element) => {
          const art = element.querySelector(".project-art");
          const link = element.querySelector(".project-art-link");
          const box = element.getBoundingClientRect();
          const drawing = art.getBoundingClientRect();
          return {
            position: getComputedStyle(art).position,
            display: getComputedStyle(link).display,
            inside: drawing.left >= box.left && drawing.right <= box.right && drawing.top >= box.top && drawing.bottom <= box.bottom,
          };
        });
        assert.equal(layout.position, "relative");
        assert.equal(layout.display, "block");
        assert.equal(layout.inside, true, "La ilustración debe permanecer dentro de su tarjeta");
      }
      assert.equal(ilustraciones.size, 4, "Las cuatro categorías deben mostrar ilustraciones diferentes");
      checks.push("Cuatro ilustraciones locales cargadas y contenidas en las tarjetas, incluido hover");
    }
    await capturar({ path: `.test-results/${ruta}-desktop.png`, fullPage: true });
    await page.goto(`${base}/${ruta}/1`);
    await visible(page.getByRole("heading", { level: 1 }));
    assert.ok(!(await page.locator("h1").innerText()).includes("no disponible"));
  }
  checks.push("Cuatro módulos: filtros, limpieza, detalle y navegación activa");

  for (const ruta of ["presupuesto/5", "obras/4", "contrataciones/5", "documentos/4"]) {
    await page.goto(`${base}/${ruta}`);
    await visible(page.getByRole("heading", { name: "Información no disponible" }));
  }
  await page.goto(`${base}/direccion-inexistente`);
  await visible(page.getByRole("heading", { name: "Página no encontrada" }));
  checks.push("Borradores excluidos de detalles y ruta inexistente");

  for (const [id, extension, signature] of [[1, "pdf", "%PDF"], [2, "pdf", "%PDF"], [3, "xlsx", "PK"], [5, "pdf", "%PDF"]]) {
    await page.goto(`${base}/documentos/${id}`);
    const pending = page.waitForEvent("download");
    await page.getByRole("link", { name: "Descargar archivo", exact: true }).click();
    const download = await pending;
    assert.equal(download.suggestedFilename(), `documento-${id}.${extension}`);
    const path = await download.path();
    assert.ok((await fs.readFile(path)).subarray(0, 4).toString().startsWith(signature));
  }
  checks.push("Descargas PDF y XLSX con contenido real");

  for (const width of [320, 375, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    for (const ruta of ["", "presupuesto", "obras", "contrataciones", "documentos", "buscar", "admin/login"]) {
      await page.goto(`${base}/${ruta}`);
      await visible(page.getByRole("heading", { level: 1 }));
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, `Overflow ${width} /${ruta}`);
    }
  }
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto(base);
  await page.getByRole("button", { name: "Menú", exact: true }).click();
  assert.equal(await page.getByRole("button", { name: "Cerrar", exact: true }).getAttribute("aria-expanded"), "true");
  await page.keyboard.press("Escape");
  assert.equal(await page.getByRole("button", { name: "Menú", exact: true }).getAttribute("aria-expanded"), "false");
  await page.getByRole("button", { name: "Menú", exact: true }).click();
  await nav("Obras y proyectos").click();
  assert.equal(await page.getByRole("button", { name: "Menú", exact: true }).getAttribute("aria-expanded"), "false");
  await page.goto(base);
  await capturar({ path: ".test-results/home-mobile.png", fullPage: true });
  await page.goto(`${base}/buscar`);
  await visible(page.getByRole("heading", { name: "Encuentra información" }));
  await capturar({ path: ".test-results/search-mobile.png", fullPage: true });
  await page.goto(`${base}/admin/login`);
  await visible(page.getByRole("heading", { name: "Acceso administrador" }));
  await capturar({ path: ".test-results/login-mobile.png", fullPage: true });
  checks.push("Sin desbordamiento a 320, 375, 768, 1024 y 1440 px; menú móvil y Escape");

  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto(`${base}/admin/obras`);
  await visible(page.getByRole("heading", { name: "Acceso administrador" }));
  assert.equal(await nav("Acceso administrador").getAttribute("aria-current"), "page");
  await capturar({ path: ".test-results/login-desktop.png", fullPage: true });
  await login();
  await capturar({ path: ".test-results/admin-desktop.png", fullPage: true });
  await adminNav("Presupuesto").click();
  await page.getByRole("button", { name: "Nuevo registro" }).click();
  await page.getByLabel("Año de consulta").fill("2026");
  await page.getByLabel("Categoría", { exact: true }).fill("Presupuesto de prueba UI");
  await page.getByLabel("Presupuesto asignado (S/)").fill("1000");
  await page.getByLabel("Presupuesto ejecutado (S/)").fill("1200");
  await page.getByRole("button", { name: "Guardar borrador" }).click();
  await visible(page.getByRole("alert"));
  assert.match(await page.getByRole("alert").innerText(), /no puede superar/);
  await page.getByLabel("Presupuesto ejecutado (S/)").fill("250");
  await page.getByRole("button", { name: "Guardar borrador" }).click();
  await visible(adminRecord("Presupuesto de prueba UI"));
  await page.getByRole("link", { name: "Ver portal público" }).click();
  await nav("Presupuesto").click();
  await page.getByLabel("Buscar información").fill("Presupuesto de prueba UI");
  await visible(page.getByRole("heading", { name: "No encontramos resultados" }));
  await login();
  await adminNav("Presupuesto").click();
  await adminRecord("Presupuesto de prueba UI").getByRole("button", { name: "Publicar", exact: true }).click();
  await visible(page.getByText("Registro publicado. Ya está visible en el portal ciudadano.", { exact: true }));
  await page.getByRole("link", { name: "Ver portal público" }).click();
  assert.match(await page.locator(".stats-grid").innerText(), /12,501,000/);
  await nav("Presupuesto").click();
  await page.getByLabel("Buscar información").fill("Presupuesto de prueba UI");
  assert.equal(await page.locator("tbody tr").count(), 1);
  await login();
  await adminNav("Presupuesto").click();
  await adminRecord("Presupuesto de prueba UI").getByRole("button", { name: /Editar/ }).click();
  await page.getByLabel("Presupuesto asignado (S/)").fill("2000");
  await page.getByRole("button", { name: "Guardar y publicar" }).click();
  await adminRecord("Presupuesto de prueba UI").getByRole("button", { name: "Retirar", exact: true }).click();
  await visible(adminRecord("Presupuesto de prueba UI").getByText("Borrador", { exact: true }));
  assert.match(await adminRecord("Presupuesto de prueba UI").innerText(), /Borrador/);
  await adminRecord("Presupuesto de prueba UI").getByRole("button", { name: /Eliminar/ }).click();
  await page.getByRole("button", { name: "Cancelar", exact: true }).click();
  await visible(adminRecord("Presupuesto de prueba UI"));
  await adminRecord("Presupuesto de prueba UI").getByRole("button", { name: /Eliminar/ }).click();
  await page.getByRole("button", { name: "Confirmar eliminación" }).click();
  await adminRecord("Presupuesto de prueba UI").waitFor({ state: "detached" });
  checks.push("Acceso administrador, validación de montos, CRUD de presupuesto y sincronización pública");

  await adminNav("Obras y proyectos").click();
  await page.getByRole("button", { name: "Nuevo registro" }).click();
  await page.getByLabel("Nombre de la obra").fill("Obra prueba UI");
  await page.getByLabel("Categoría", { exact: true }).fill("Espacios públicos");
  await page.getByLabel("Ubicación").fill("Zona de ejemplo");
  await page.getByLabel("Presupuesto de la obra").fill("2000");
  await page.getByLabel("Estado de la obra").selectOption("Finalizada");
  await page.getByRole("button", { name: "Guardar borrador" }).click();
  await visible(page.getByRole("alert"));
  await page.getByLabel("Avance físico").fill("100");
  await page.getByRole("button", { name: "Guardar borrador" }).click();
  await visible(adminRecord("Obra prueba UI"));
  await adminNav("Contrataciones").click();
  await page.getByRole("button", { name: "Nuevo registro" }).click();
  await page.getByLabel("Nombre del proceso").fill("Proceso prueba UI");
  await page.getByLabel("Código del proceso").fill("UI-001");
  await page.getByLabel("Proveedor").fill("Proveedor UI");
  await page.getByLabel("Monto del proceso").fill("4000");
  await page.getByRole("button", { name: "Guardar borrador" }).click();
  await visible(adminRecord("Proceso prueba UI"));
  checks.push("Formularios de obras y contrataciones; coherencia del avance finalizado");

  await adminNav("Documentos").click();
  await page.getByRole("button", { name: "Nuevo registro" }).click();
  await page.getByLabel("Título del documento").fill("Archivo local prueba UI");
  await page.getByLabel("Categoría", { exact: true }).fill("Presupuesto");
  await page.getByLabel("Archivo local", { exact: true }).setInputFiles({ name: "invalido.exe", mimeType: "application/octet-stream", buffer: Buffer.from("demo") });
  await visible(page.getByRole("alert"));
  await page.getByLabel("Archivo local", { exact: true }).setInputFiles("backend/assets/documento-1.pdf");
  await visible(page.getByTitle("Vista previa de Archivo local prueba UI"));
  await page.getByRole("checkbox").check();
  await page.getByRole("button", { name: "Guardar y publicar" }).click();
  await page.getByRole("link", { name: "Ver portal público" }).click();
  await nav("Documentos").click();
  await page.getByLabel("Buscar información").fill("Archivo local prueba UI");
  await page.getByRole("link", { name: "Ver documento", exact: true }).click();
  await visible(page.getByTitle("Vista previa de Archivo local prueba UI"));
  assert.ok((await page.getByTitle("Vista previa de Archivo local prueba UI").getAttribute("src")).includes("/api/documentos/"));
  const localDownload = page.waitForEvent("download");
  await page.getByRole("link", { name: "Descargar archivo", exact: true }).click();
  assert.equal((await localDownload).suggestedFilename(), "documento-1.pdf");
  await nav("Inicio").click();
  // La portada puede tener una URL activa para la tarjeta del nuevo documento.
  await nav("Presupuesto").click();
  await visible(page.getByRole("heading", { name: "Presupuesto", exact: true, level: 1 }));
  await page.waitForFunction(() => window.__objectUrls.created.every((url) => window.__objectUrls.revoked.includes(url)));
  const urls = await page.evaluate(() => window.__objectUrls);
  assert.ok(urls.created.length > 0);
  assert.ok(urls.created.every((url) => urls.revoked.includes(url)));
  checks.push("Archivo local: formato rechazado, PDF previsualizado y descargado, URLs liberadas");

  await login();
  await adminNav("Documentos").click();
  await adminRecord("Archivo local prueba UI").getByRole("button", { name: /Editar/ }).click();
  await page.getByLabel("Archivo local", { exact: true }).setInputFiles({ name: "imagen.png", mimeType: "image/png", buffer: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=", "base64") });
  await visible(page.getByRole("img", { name: "Vista previa: Archivo local prueba UI" }));
  await page.getByRole("button", { name: "Guardar y publicar" }).click();
  await adminRecord("Informe pendiente de publicación").getByRole("button", { name: "Publicar", exact: true }).click();
  await visible(page.getByText("Registro publicado. Ya está visible en el portal ciudadano.", { exact: true }));
  await page.setViewportSize({ width: 375, height: 812 });
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
  await capturar({ path: ".test-results/admin-mobile.png", fullPage: true });
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.getByRole("link", { name: "Ver portal público" }).click();
  await nav("Documentos").click();
  await page.getByLabel("Buscar información").fill("Informe pendiente");
  await page.getByRole("link", { name: "Ver documento", exact: true }).click();
  await visible(page.getByText("Los archivos Word y Excel se descargan", { exact: false }));
  const wordDownload = page.waitForEvent("download");
  await page.getByRole("link", { name: "Descargar archivo", exact: true }).click();
  assert.equal((await wordDownload).suggestedFilename(), "documento-4.docx");
  checks.push("Reemplazo con imagen, borrador Word publicado y descargado, administración móvil");

  await page.reload();
  await visible(page.getByRole("heading", { name: "Informe pendiente de publicación", exact: true }));
  await page.goto(`${base}/admin`);
  await visible(page.getByRole("heading", { name: "Panel de administración" }));
  await page.getByRole("button", { name: "Cerrar sesión", exact: true }).click();
  await visible(page.getByRole("heading", { name: "Acceso administrador" }));
  await page.goto(`${base}/admin`);
  await visible(page.getByRole("heading", { name: "Acceso administrador" }));
  assert.deepEqual(await page.evaluate(() => ({ local: localStorage.length, session: sessionStorage.length })), { local: 0, session: 0 });
  checks.push("Recarga conserva registros y sesión; cerrar sesión protege el panel; sin localStorage ni sessionStorage");
  for (const method of ["GET", "POST", "PUT", "PATCH", "DELETE"]) assert.ok(apiMethods.has(method), `React debe enviar ${method} a la API`);
  checks.push("Comunicación real de React mediante GET, POST, PUT, PATCH y DELETE");

  // Los fallos siguientes son deliberados y se comprueban en otra página.
  // Se separan de los errores inesperados del recorrido normal.
  const recovery = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const recoveryErrors = [];
  recovery.on("pageerror", error => recoveryErrors.push(error.message));
  await recovery.route("**/api/**", route => route.abort("connectionfailed"));
  await recovery.goto(base);
  await visible(recovery.getByRole("heading", { name: "No pudimos cargar la información" }));
  assert.equal(await recovery.locator(".stats-grid").count(), 0);
  await recovery.unroute("**/api/**");
  await recovery.getByRole("button", { name: "Reintentar" }).click();
  await visible(recovery.locator(".stats-grid"));
  await recovery.goto(`${base}/admin/login`);
  await recovery.getByLabel("Nombre de usuario").fill(usuario);
  await recovery.getByLabel("Contraseña", { exact: true }).fill("incorrecta");
  await recovery.getByRole("button", { name: "Mostrar contraseña" }).click();
  assert.equal(await recovery.getByLabel("Contraseña", { exact: true }).getAttribute("type"), "text");
  await recovery.getByRole("button", { name: "Ocultar contraseña" }).click();
  assert.equal(await recovery.getByLabel("Contraseña", { exact: true }).getAttribute("type"), "password");
  await recovery.getByRole("button", { name: "Ingresar al panel" }).click();
  await visible(recovery.getByText("Usuario o contraseña incorrectos.", { exact: true }));
  await recovery.getByLabel("Contraseña", { exact: true }).fill(clave);
  await recovery.getByRole("button", { name: "Ingresar al panel" }).click();
  await visible(recovery.getByRole("heading", { name: "Panel de administración" }));
  await recovery.getByRole("navigation", { name: "Administración", exact: true }).getByRole("link", { name: "Presupuesto", exact: true }).click();
  await recovery.getByRole("button", { name: "Nuevo registro" }).click();
  await recovery.getByLabel("Categoría", { exact: true }).fill("Registro con reintento");
  await recovery.getByLabel("Presupuesto asignado (S/)").fill("900");
  const fallaGuardado = async route => {
    if (route.request().method() === "POST") await route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ error: { mensaje: "No se pudo guardar. Inténtalo nuevamente." } }) });
    else await route.continue();
  };
  await recovery.route("**/api/admin/presupuestos", fallaGuardado);
  await recovery.getByRole("button", { name: "Guardar borrador" }).click();
  await visible(recovery.getByRole("alert"));
  assert.match(await recovery.getByRole("alert").innerText(), /No se pudo guardar/);
  assert.equal(await recovery.getByLabel("Categoría", { exact: true }).inputValue(), "Registro con reintento");
  assert.equal(await recovery.locator(".success-message").count(), 0);
  await recovery.unroute("**/api/admin/presupuestos", fallaGuardado);
  let liberar;
  const espera = new Promise(resolve => { liberar = resolve; });
  const retraso = async route => {
    if (route.request().method() === "POST") await espera;
    await route.continue();
  };
  await recovery.route("**/api/admin/presupuestos", retraso);
  await recovery.getByRole("button", { name: "Guardar borrador" }).click();
  await visible(recovery.getByRole("button", { name: "Guardando…", exact: true }));
  assert.equal(await recovery.getByRole("button", { name: "Guardando…", exact: true }).isDisabled(), true);
  await recovery.keyboard.press("Escape");
  assert.equal(await recovery.getByRole("dialog").isVisible(), true);
  liberar();
  await recovery.getByRole("dialog").waitFor({ state: "hidden" });
  await recovery.unroute("**/api/admin/presupuestos", retraso);
  const registroRecuperado = recovery.locator(".admin-record").filter({ has: recovery.getByRole("heading", { name: "Registro con reintento", exact: true }) });
  await visible(registroRecuperado);
  assert.equal(await registroRecuperado.count(), 1);
  await registroRecuperado.getByRole("button", { name: /Eliminar/ }).click();
  await recovery.getByRole("button", { name: "Confirmar eliminación" }).click();
  await registroRecuperado.waitFor({ state: "detached" });
  assert.deepEqual(recoveryErrors, []);
  await recovery.close();
  checks.push("Errores de conexión y guardado: reintento, formulario conservado y bloqueo de doble envío");
  assert.deepEqual(errors, [], `Errores de consola: ${errors.join("; ")}`);
  assert.deepEqual(failures, [], `Recursos fallidos: ${failures.join("; ")}`);
  await fs.writeFile(".test-results/verification.json", JSON.stringify({ checks, errors, failures }, null, 2));
  console.log(JSON.stringify({ passed: checks.length, checks, errors, failures }, null, 2));
} catch (error) {
  await capturar({ path: ".test-results/failure.png", fullPage: true });
  console.error(JSON.stringify({ completed: checks, errors, failures, url: page.url() }));
  throw error;
} finally {
  await browser.close();
  await viteServer?.close();
  if (cacheDir && dirname(cacheDir) === testResultsDir && basename(cacheDir).startsWith("vite-cache-")) {
    await fs.rm(cacheDir, { recursive: true, force: true });
  }
  if (apiServer) await new Promise(resolve => { apiServer.close(resolve); apiServer.closeAllConnections(); });
}
