# Municipio Transparente

Portal de consulta de presupuestos, obras, contrataciones, documentos e ingresos municipales. La ciudadanía puede presentar solicitudes, gestionar expedientes y consultar obligaciones. El personal administra los contenidos y revisa la recaudación según sus permisos. El proyecto usa React, Vite, Express y MySQL 8.

## Validación de operaciones

Consulta el [procedimiento de Tesorería, acceso, copias y accesibilidad](docs/validacion-operativa.md). Para comprobar el estado de los autenticadores y la suscripción del comercio, ejecuta `npm run ops:check`. Es una consulta sin cambios en cuentas ni pagos. El código de salida 2 identifica configuración pendiente. El ensayo ampliado de MySQL añade la opción `--scale` a `db:rehearse -- .runtime/NOMBRE.sql.gz.enc --integration`.

## Revisión de entrega

Consulta el [seguimiento de las 23 observaciones](docs/correcciones.md) y las [mediciones locales](docs/validacion-local.json). Se corrigieron las reservas pendientes, el estado de las devoluciones, la revisión de moneda, la navegación móvil, el buscador y la carga independiente de las publicaciones. Se añadieron el cotejo de extractos, invitaciones, recuperación con código temporal, segundo factor para personal y restauración aislada de la copia cifrada.

Desde esta carpeta, ejecuta `npm run portal` y abre [Municipio Transparente](http://127.0.0.1:5173/). La app usa la base existente. Para instalaciones nuevas, configura las claves y ejecuta `npm run db:init` antes del primer inicio. La versión 007 no precarga cuentas ni operaciones de clase salvo solicitud explícita con `SEED_LAB=true` en la instalación inicial de desarrollo.

La recaudación real continúa bloqueada. El entorno local no acredita una liquidación bancaria. No publiques las cuentas de clase ni las claves de este equipo.

## Mejoras de las semanas 12 a 16

Se revisaron las presentaciones de las cinco semanas y los laboratorios de la 12 a la 15. Para la semana 16 se encontró la práctica dentro de la presentación. Los materiales originales se conservaron intactos.

| Semana | Aplicación al portal |
| --- | --- |
| 12 | El reporte sigue las órdenes desde su creación hasta la confirmación y calcula las tasas con los totales del periodo. |
| 13 | Cada página pública tiene un título y una descripción propios. Las imágenes utilizan WebP en tres tamaños. El buscador y los accesos están disponibles mientras cargan las cifras. |
| 14 | El buscador reconoce tareas como pagar el predial, descargar una constancia y solicitar información. El acceso ciudadano recupera el destino elegido tras iniciar sesión. |
| 15 | Estadísticas propias y voluntarias por sección, orientación sobre trámites y pagos, y un tablero con filtros de fechas. |
| 16 | La aplicación carga código por ruta y utiliza caché para recursos con nombre versionado. Express genera metadatos, datos estructurados, direcciones canónicas y un mapa del sitio público. |

Se descartaron publicidad de pago, segmentación comercial y rastreadores externos. Las estadísticas permanecen en MySQL. No se instalaron dependencias adicionales.

### Medir la portada con Lighthouse móvil

1. Con MySQL activo y el proyecto configurado, ejecuta `npm run portal`. Compila el frontend, inicia o reutiliza la API y sirve la compilación en [el puerto 5173](http://127.0.0.1:5173/). Si ya ejecutabas `npm run dev`, detén esa terminal con Ctrl+C antes de cambiar de modo.
2. En una ventana de incógnito abre la portada. Pulsa F12, selecciona Lighthouse, modo Navegación, dispositivo móvil y las cuatro categorías. Repite tres veces y compara la mediana. La carga del equipo y la versión del navegador influyen en los resultados.
3. Para volver a editar, detén el portal con Ctrl+C y ejecuta `npm run dev`. Este modo incluye React en desarrollo y recarga automática. Para depurar también las dependencias precompiladas, configura `DEV_SOURCEMAPS=true` en `.env.local` y reinicia. Tras editar el código, vuelve a ejecutar `npm run portal` para generar la nueva versión.

Las tarjetas seleccionan imágenes por ancho y densidad de pantalla. El navegador puede diferir la presentación de las listas fuera de pantalla y el portal reutiliza los formatos de fecha, soles y porcentajes.

En esta instalación, Lighthouse 13.9.1 en Edge móvil emulado midió 70 de rendimiento al inicio en desarrollo. Tras los ajustes, la portada compilada en el mismo puerto obtuvo 99, 100 y 100. Accesibilidad, prácticas recomendadas y SEO obtuvieron 100 en las tres mediciones. Las medianas fueron 0,9 s para el contenido principal (LCP), 50 ms de bloqueo (TBT) y 0 de desplazamiento visual (CLS). La comparación incluye el cambio del servidor de desarrollo a la compilación local.

### Cómo comprobar los cambios

1. Ejecuta `npm run db:init` al actualizar otra instalación y después `npm run dev`. En esta computadora se aplicaron las migraciones hasta `007_acceso`.
2. En el inicio, busca «cómo pagar el impuesto predial». Elige el servicio e inicia sesión con una cuenta ciudadana. Se abre Mis obligaciones. Los nombres de usuario ya no aparecen preseleccionados.
3. En el pie de una página pública, expande **Privacidad y estadísticas** para autorizar o retirar la medición. Está desactivada al inicio. La pestaña conserva solo la preferencia en sessionStorage.
4. En **Administración → Reportes**, selecciona un periodo y, si corresponde, un concepto. Consulta las tasas por pasarela y descarga el CSV. El permiso requerido es `reportes.leer`.
5. Para servir el HTML con los metadatos completos, configura `FRONTEND_URL` con el origen del portal. Compila con `npm run build` y sirve el frontend desde Express con `SERVE_FRONTEND=true`. En desarrollo, Vite redirige `/sitemap.xml` y `/robots.txt` al backend.

### Cómo interpretar el tablero

- **Órdenes en línea** cuenta órdenes distintas de Stripe o PayPal por fecha de creación en hora de Perú. Se excluyen el historial inicial y los registros locales. Una cesta con varios conceptos se cuenta una vez si contiene el concepto seleccionado.
- **Sesiones de pago** cuenta las órdenes con un identificador de sesión entregado por la pasarela. No implica que el vecino haya autorizado el pago.
- **Finalización** divide pagos confirmados por órdenes creadas. Una orden pendiente puede completarse después del corte. Los importes de recaudación mantienen el filtro por fecha de confirmación y abarcan los registros del libro de pagos.
- **Uso público** muestra eventos por sección de origen. Un clic de descarga no garantiza que el archivo se haya guardado. Son contadores orientativos, no usuarios únicos ni comprobantes contables. El filtro de concepto no se aplica a la navegación.
- `POST /api/v1/public/metrics` recibe solo el consentimiento, un evento permitido y una sección pública. El servidor asigna la fecha. `GET /api/v1/admin/reports/usage` devuelve totales por sección y evento, sin cuentas, términos de búsqueda, direcciones IP ni identificadores de documentos.

### Límites del entorno local

Stripe y PayPal están en entornos de validación sin cargos reales. El portal exige una pasarela disponible. Solo los procesos de verificación que habilitan expresamente el motor local pueden aceptar resultados manuales. Los datos precargados y las constancias carecen de validez oficial. No se deben introducir datos bancarios reales ni publicar las cuentas locales.

## Backend detenido y aviso de desconexión

El portal muestra **Backend desactivado** y permite reintentar la consulta de registros cuando la API vuelve a responder.

Para iniciar únicamente el frontend, sin encender la API automáticamente:

```powershell
npm run dev -- --frontend-only
```

Para reactivar el backend posteriormente, usa `npm run dev:api` en otra terminal. El aviso global vuelve a consultar la salud cada ocho segundos; después puedes pulsar Reintentar para cargar los datos.

El iniciador mantiene el frontend disponible si se detiene el proceso de la API.

## Ejecutar en Windows

Requisitos: Node.js >=22.13.0, npm y MySQL Server 8 activo. Workbench administra la base; no necesita permanecer abierto.

En esta computadora, con la base y `.env` ya configurados, basta con:

```powershell
cd C:\Users\USER\Desktop\MunicipioSOFT\transparencia-municipal
npm run dev
```

Abre [el portal](http://127.0.0.1:5173) o [el acceso ciudadano](http://127.0.0.1:5173/login). El comando comprueba MySQL mediante `/api/salud` y levanta la API si no está funcionando. Si esta carpeta ya está abierta, muestra la dirección existente sin iniciar otro Vite. Mantén abierta la terminal que inició los procesos; Ctrl+C detiene los que le pertenecen. Si solo reutiliza procesos anteriores, no los detiene.

Para una instalación nueva, primero ejecuta `npm install`, configura `.env` y usa `npm run db:init` y `npm run db:check`. `npm run db:neighbors` carga el historial inicial académico cuando corresponda; no es un requisito para iniciar diariamente.

Para recibir también webhooks de Stripe con su CLI local, inicia **primero** `npm run dev:payments` y después, en otra terminal, `npm run dev`. El segundo comando reutilizará esa API. No ejecutes `dev:payments` si ya hay otra API en el puerto 3001. El inicio habitual con `npm run dev` permite verificar el pago al regresar del proveedor sin iniciar Stripe CLI.

`npm run dev:api` continúa disponible para trabajar con el backend en modo watch. La API iniciada automáticamente por `npm run dev` necesita reiniciarse si modificas su código; el frontend conserva la actualización habitual de Vite. Para forzar la optimización de dependencias, detén el frontend anterior y ejecuta `npm run dev -- --force`.

**No uses `npm run dev api`:** no es el nombre de un script. Usa `npm run dev:api` si necesitas iniciar solo el backend.

`db:neighbors` es idempotente: conserva el historial existente y solo crea sus cuatro asientos si faltan. No restablece contraseñas, no paga las obligaciones originales y no llama a proveedores. Si un asiento fue alterado, se detiene para su revisión.

## Cuentas locales

| Usuario | Contraseña local | Acceso |
| --- | --- | --- |
| vecino1 | Vecino2026! | Vecino 1, contribuyente A |
| vecino2 | Vecino2026! | Vecino 2, contribuyente B |
| admin | 1234 | Administración; conservada por petición del usuario |
| gestor | Portal2026! | Borradores de transparencia |
| publicador | Portal2026! | Revisión y aprobación por otra cuenta |
| rentas | Portal2026! | Conceptos y obligaciones |
| tesoreria | Portal2026! | Transacciones y cierre académico local |
| tramites | Portal2026! | Expedientes y observaciones |

Son cuentas del entorno académico local. El registro crea exclusivamente ciudadanos y no les asigna deudas ajenas; los vínculos requieren verificación del personal. Las contraseñas se almacenan con scrypt y sal. Cambiar `.env` no cambia hashes existentes.

| Cuenta | Concepto / periodo | Método del historial inicial | Importe |
| --- | --- | --- | --- |
| Vecino 1 | Predial 2026-III | Tarjeta · Stripe | S/ 240.00 |
| Vecino 1 | Arbitrios 2026-09 | PayPal | S/ 105.00 |
| Vecino 2 | Predial 2026-III | Tarjeta · Stripe | S/ 265.00 |
| Vecino 2 | Arbitrios 2026-09 | PayPal | S/ 115.00 |

Estos asientos tienen origen `ACADEMIC_SEED`; **no corresponden a operaciones procesadas por Stripe o PayPal**. Las transacciones nuevas verificadas con el proveedor tienen origen `SANDBOX`, con su referencia externa. El motor local anterior conserva origen `SIMULATION`.

## Pagar desde la cuenta ciudadana

1. Entra en `/login` con `vecino1` o `vecino2`, contraseña local `Vecino2026!`, y abre «Mis obligaciones».
2. Pulsa «Añadir a la cesta» en uno o varios periodos del mismo titular. El total se actualiza en la barra fija, sin bajar al final de la lista.
3. Revisa la cesta y elige el método. Stripe usa PEN. PayPal muestra USD y la tasa fija antes de continuar. El navegador solo envía los IDs de las obligaciones: el servidor calcula precios y conversión.
4. Pulsa **Pagar con tarjeta**. La aplicación crea/recupera la orden internamente y abre Stripe directamente.
5. En Stripe sandbox introduce correo/nombre, tarjeta `4242 4242 4242 4242`, vencimiento `12/30` y CVC `123`; completa los campos que solicite el proveedor y pulsa «Pagar».
6. Al regresar, el backend verifica el estado con Stripe; el webhook firmado también puede confirmarlo. Solo una confirmación válida cambia el saldo y emite la constancia. La recarga conserva el resultado en MySQL.

PayPal abre su página sandbox y requiere una cuenta Personal sandbox distinta del comercio. Para ejecutar el recorrido automatizado de aprobación, configura solo en `.env` `PAYPAL_SANDBOX_BUYER_EMAIL` y `PAYPAL_SANDBOX_BUYER_PASSWORD` para el recorrido de QA; no son variables VITE_ ni se exponen en la web.

Si regresas sin completar, puedes retomar el intento desde «Mis pagos». Un timeout conserva la reserva hasta comprobar el estado. La orden es el registro interno de la operación, no un trámite adicional que el vecino deba realizar.

## Configuración y seguridad

Los secretos viven en `.env`, ignorado por Git. Nunca se envían claves privadas a variables `VITE_`. `.env.example` documenta los nombres sin valores secretos.

| Variable | Uso |
| --- | --- |
| DB_HOST, DB_PORT, DB_NAME, DB_USER, DB_PASSWORD | Cuenta DML de MySQL; `DATABASE_URL` es alternativa |
| DB_MIGRATION_USER, DB_MIGRATION_PASSWORD | Cuenta separada para migraciones |
| DATA_ENCRYPTION_KEY | AES-256-GCM para contacto y respaldos |
| RECEIPT_PRIVATE_KEY_BASE64 | Firma RSA-PSS persistente de constancias |
| PAYMENT_MODE | SIMULATION para este entorno académico |
| MUNICIPAL_SANDBOX_PAYMENTS | true habilita los checkout sandbox fuera de producción |
| PAYPAL_PEN_PER_USD | 3.80, tasa fija almacenada con cada checkout PayPal |
| FRONTEND_URL | Origen de retorno; HTTPS o HTTP local, sin rutas ni credenciales |
| STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET | Clave sk_test_ y firma de webhook; nunca sk_live_ |
| PAYPAL_CLIENT_ID, PAYPAL_CLIENT_SECRET | Credenciales del comercio sandbox |
| PAYPAL_BASE_URL | https://api-m.sandbox.paypal.com exclusivamente |
| CORS_ORIGINS | Orígenes autorizados, sin comodín para cookies |
| STORAGE_PATH | Directorio privado de adjuntos, fuera de public/dist |
| ALLOW_REGISTRATION | Registro ciudadano habilitado solo fuera de producción |

Las migraciones 001–005 amplían el esquema a **39 tablas** y conservan los datos anteriores. `005_pasarelas` añade `checkout_municipal` y método/origen a las órdenes. La API falla si MySQL no responde; no cambia silenciosamente a memoria.

Los adjuntos PDF/PNG/JPEG admiten hasta 5 MiB y diez archivos por expediente, con validación de bytes, autorización y SHA-256. Las sesiones usan cookie HttpOnly/SameSite y hash del token en MySQL. Roles, vínculos, cambios de contraseña y archivos privados mantienen auditoría.

## API y documentación

Contrato generado en `docs/openapi.json` (**73 rutas**):

```powershell
node tools/export-openapi.mjs
```

Las nuevas rutas son `GET /api/v1/payment-options`, `GET /api/v1/payment-orders/:id/checkout`, `POST /api/v1/payment-orders/:id/start`, `/verify`, `/capture` y `POST /api/v1/integrations/payments/stripe/webhook`. Las operaciones ciudadanas requieren titularidad; los POST de checkout reciben un objeto JSON vacío. La firma del webhook se valida sobre los bytes originales antes del parser JSON.

## Verificación realizada

```powershell
npm run lint
npm run build
npm test
npm run test:db
node --env-file=.env tools/verify-gateways.mjs
```

ESLint y compilación correctos. Pasaron 102 pruebas unitarias y 32 de integración con MySQL. Los recorridos en Edge cubrieron el portal con Vite y el frontend compilado con Express, el menú móvil, la búsqueda, el acceso ciudadano y el reporte por periodo. Se comprobaron anchos de 320 a 1366 píxeles. Las pasarelas se validaron con adaptadores aislados, sin transacciones externas nuevas.

El JavaScript de entrada y sus módulos precargados pasaron de unos 418 kB a 303 kB antes de comprimir. En una carga local del frontend compilado a 390 px se midieron 1,21 s de LCP y 0 de CLS. Estos resultados corresponden a Edge local, sin limitación de red. No representan métricas de producción.

### Antecedentes y verificaciones opcionales

Se verificó un pago completo en **Stripe Checkout test**, con tarjeta sandbox 4242 e importe S/ 38.00. El proveedor devolvió PAID, el backend registró una sola aplicación, el saldo quedó en cero y la firma de la constancia fue válida. Los fixtures SQL se eliminaron al terminar; la evidencia firmada de QA queda en `.test-results/stripe-checkout-confirmed.json`, ignorado por Git. No se movió dinero real.

La conexión PayPal anterior creó y consultó una orden pendiente por USD 10.00. La captura se verifica con adaptadores aislados y MySQL real; no se afirma una aprobación externa del comprador. Antes de un despliegue se debe verificar la conciliación con el proveedor.

Para repetir el pago completo Stripe en esta computadora, con frontend, API y listener ya levantados:

```powershell
node --env-file=.env tools/verify-stripe-checkout.mjs
```

Este recorrido exige claves sk_test_ y PAYMENT_MODE=SIMULATION, crea sus propios datos de QA y los elimina al terminar. No usa obligaciones de los vecinos ni toma capturas. La tarjeta y el CVC solo se escriben en los campos alojados por Stripe.

Los recorridos usan Playwright externo, sin añadirlo a las dependencias:

```powershell
$env:PLAYWRIGHT_MODULE='ruta\al\paquete\playwright'
$env:BROWSER_EXECUTABLE='ruta\al\ejecutable\real\msedge.exe'
$env:NO_SCREENSHOTS='1'
node --env-file=.env tools/verify-municipal.mjs
node --env-file=.env tools/verify-neighbors.mjs
```

El primer recorrido mantiene el motor local de forma aislada. El segundo no modifica los pagos iniciales de los vecinos y usa fixtures propios para los checkout. `verify-gateways.mjs` comprueba conectividad sin autorizar pagos. Los scripts antiguos de tienda se conservan como referencia de los labs, fuera de las rutas activas.

## Alcance y pendientes

Siguen siendo académicos los contribuyentes, importes, conceptos y el historial inicial. Las constancias tienen firma técnica y aviso sin validez oficial. Stripe y PayPal operan exclusivamente en sandbox, sin dinero real. Las credenciales locales no constituyen una configuración de producción.

La cesta agrupa únicamente obligaciones. Los documentos públicos se consultan gratuitamente. La «Práctica de pagos» sigue retirada; su antigua API responde 410 y su historial se conserva.

Quedan pendientes los convenios de recaudación, devoluciones y liquidación externa, el registro del webhook público de PayPal, el padrón y cálculo tributario autorizados y el despliegue. La activación y recuperación requieren identificación previa del titular. Consulta el procedimiento de la revisión de entrega.

La conciliación académica solo incluye origen SIMULATION; excluye SANDBOX e historial inicial. No existe validación legal de tarifas ni firma oficial. No se modificaron ni completaron los laboratorios y no se tomaron capturas.

## Respaldos

```powershell
npm run db:backup
npm run db:backup -- --verify "C:\ruta\respaldo-....sql.gz.enc"
```

Los respaldos v2 incluyen SQL y adjuntos privados en un flujo comprimido y cifrado. Conserva las claves fuera del respaldo y verifica el procedimiento con `npm run db:rehearse -- .runtime/NOMBRE.sql.gz.enc --integration`. Las copias anteriores a v2 requieren su inventario privado por separado.

## Archivos de esta entrega

### Creados

- `backend/routes/publicPages.js`
- `backend/services/paymentFunnel.js`
- `backend/services/publicMetrics.js`
- `backend/tests/portal-improvements.test.js`
- `shared/portalPages.js`
- `shared/publicMetrics.js`
- `src/assets/projects/building-1200.webp`
- `src/assets/projects/building-640.webp`
- `src/assets/projects/park-1200.webp`
- `src/assets/projects/park-640.webp`
- `src/assets/projects/road-1200.webp`
- `src/assets/projects/road-640.webp`
- `src/assets/projects/water-1200.webp`
- `src/assets/projects/water-640.webp`
- `src/components/PageMetadata.jsx`
- `src/components/PaymentFunnel.jsx`
- `src/components/PublicMetrics.jsx`
- `src/components/UsageReport.jsx`
- `src/data/citizenServices.js`
- `src/utils/catalog.js`

### Modificados

- `README.md`
- `backend/app.js`
- `backend/database/application.js`
- `backend/database/migrate.js`
- `backend/integration/municipal-checkout.test.js`
- `backend/integration/municipal.test.js`
- `backend/routes/municipalCheckoutRoutes.js`
- `backend/routes/municipalRoutes.js`
- `backend/server.js`
- `backend/services/municipalReports.js`
- `backend/services/municipalService.js`
- `docs/openapi.json`
- `index.html`
- `shared/municipalPayments.js`
- `src/App.jsx`
- `src/assets/projects/README.md`
- `src/components/DataBoundary.jsx`
- `src/components/EncabezadoPagina.jsx`
- `src/components/Footer.jsx`
- `src/components/Header.jsx`
- `src/components/HeroSearch.jsx`
- `src/components/Icon.jsx`
- `src/components/MunicipalCheckout.jsx`
- `src/components/MunicipalUI.jsx`
- `src/components/ObligationBasket.jsx`
- `src/components/ProjectCard.jsx`
- `src/components/ReceiptDetails.jsx`
- `src/context/PortalProvider.jsx`
- `src/index.css`
- `src/layouts/AdminLayout.jsx`
- `src/layouts/CitizenLayout.jsx`
- `src/layouts/PublicLayout.jsx`
- `src/pages/admin/AdminDashboard.jsx`
- `src/pages/admin/AdminModule.jsx`
- `src/pages/admin/Login.jsx`
- `src/pages/admin/MunicipalAdmin.jsx`
- `src/pages/citizen/CitizenLogin.jsx`
- `src/pages/citizen/CitizenPortal.jsx`
- `src/pages/citizen/Obligations.jsx`
- `src/pages/public/Dashboard.jsx`
- `src/pages/public/DetailPage.jsx`
- `src/pages/public/MunicipalServices.jsx`
- `src/pages/public/SearchPage.jsx`
- `src/styles/Dashboard.css`
- `src/styles/Municipal.css`
- `tools/export-openapi.mjs`
- `tools/verify-municipal.mjs`
- `vite.config.js`
