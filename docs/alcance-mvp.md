# Alcance implementado — 7 de noviembre de 2026

Consulta la [revisión de entrega](correcciones.md) para conocer los controles y las limitaciones actuales.

La especificación del usuario se implementa progresivamente. Esta entrega cubre el MVP enumerado en su sección 16 y conserva los cuatro módulos públicos existentes. No representa a una municipalidad ni habilita obligaciones reales.

## Roles y permisos efectivos

Fuente ejecutable: `shared/permissions.js`, migrada a `roles`, `permisos` y `rol_permisos`. Express vuelve a consultar el acceso de la cuenta activa; ocultar botones no sustituye autorización.

| Rol | Permisos implementados |
| --- | --- |
| Visitante | Sin cuenta: transparencia publicada, descargas, catálogo, resumen agregado y solicitudes gratuitas de información. |
| ciudadano | Perfil básico, contribuyentes verificados, obligaciones/órdenes/pagos/constancias/expedientes propios. No modifica importes. El botón de aprobación es exclusivo del simulador académico. |
| gestor_transparencia | transparencia.leer, transparencia.editar |
| publicador | transparencia.leer, transparencia.publicar, conceptos.leer, conceptos.aprobar |
| operador_rentas | conceptos.leer, conceptos.editar, obligaciones.leer, obligaciones.cargar, reportes.leer |
| tesoreria | pagos.leer, pagos.devolver, pagos.conciliar, reportes.leer |
| operador_tramites | tramites.gestionar |
| administrador | Todos los permisos declarados. Sigue sujeto a motivos, transacciones y prohibición de aprobar lo que creó. |

`cuentas.gestionar` permite gestionar cuentas, roles y vínculos verificados, con motivos y revocación de sesiones. `configuracion.gestionar` sigue reservado para configuración institucional futura. Los empleados consultan los expedientes de la entidad académica única; no existe segmentación por dependencias múltiples.

## Catálogo inicial

| Código | Naturaleza | Fundamento | Activación |
| --- | --- | --- | --- |
| PREDIAL | Impuesto, saldos precalculados de dos periodos ficticios | Sin ordenanza, fórmula ni valor oficial | VIGENTE en SIMULATION; fechas 2026-01-01 a 2027-12-31 |
| ARBITRIOS | Arbitrios, saldo precalculado ficticio | Sin tarifa ni competencia municipal real declarada | VIGENTE en SIMULATION; mismas fechas |

La vigencia habilita el ejercicio académico, no cobros reales. Las ampliaciones se crean en BORRADOR y requieren otra cuenta para aprobarlas. La versión normativa y el importe se capturan en la orden/constancia; editar el concepto no reescribe la constancia anterior. El pago de una orden exige además que el concepto siga vigente.

## Reglas verificadas

- Saldos y totales calculados exclusivamente por Express en enteros PEN; se rechazan importes añadidos por el navegador.
- El vínculo usuario/contribuyente se verifica al consultar, generar y confirmar órdenes y descargar constancias. Un ID ajeno no permite consultar una deuda.
- Clave UUID de idempotencia por usuario; la misma clave con otro contenido se rechaza. Solo una reserva activa por obligación. La confirmación, saldo, aplicación y constancia se guardan en una transacción.
- Las reservas caducadas se liberan al consultar o intentar operar; no se añade un scheduler externo en este MVP.
- Repetir confirmación o devolución no genera un segundo movimiento. La devolución conserva el pago y restaura saldos una vez.
- Una orden emitida no es dinero recaudado. Los reportes separan obligaciones emitidas, pagos confirmados, importes conciliados y saldos pendientes. Conciliar aquí es una operación simulada, no comparación con un estado bancario.
- Expedientes: PRESENTADO → EN_REVISION → OBSERVADO/APROBADO/DENEGADO; OBSERVADO → SUBSANACION por su propietario; SUBSANACION → EN_REVISION; APROBADO/DENEGADO → CERRADO. El pago no aprueba expedientes.
- Transparencia: BORRADOR → EN_REVISION → PUBLICADO por otra cuenta; archivar conserva datos y versiones. Las publicaciones existentes se conservaron al migrar.
- El acceso anónimo a información es gratuito; token aleatorio de seguimiento guardado como hash. El seguimiento devuelve únicamente estado y fechas, sin contacto ni detalle.

## Mejoras de los labs conservadas

REST, CORS con orígenes concretos, MySQL parametrizado, sesiones HttpOnly/SameSite, hashes scrypt con sal, limitación de escrituras/login, AES-GCM para contacto, RSA-PSS y SHA-256 para constancias, transacciones e idempotencia. Las claves no se envían al frontend. La tienda antigua queda fuera del punto de entrada activo y conserva su historial. Los nuevos adaptadores municipales conectan Stripe test y PayPal sandbox con órdenes y saldos propios.

## Limitaciones explícitas

Implementados en la ampliación: perfil cifrado editable, cambio de contraseña con clave actual, sesiones/revocación, cuentas y roles, vínculos administrados, archivos privados, filtros/paginación, reportes por fecha y respaldo cifrado verificable.

No están implementados todavía: recuperación por canal verificado/MFA, predios/fraccionamientos, cálculo legal de deuda, resolución normativa, cobranza real, webhook PayPal y devoluciones de pasarelas, conciliación bancaria, firma legal, reservas, notificaciones, tableros de gastos/planillas, integración con padrón, despliegue o dominio.

Los documentos públicos anteriores conservan BLOB en MySQL; los nuevos adjuntos privados se guardan en STORAGE_PATH con UUID y SHA-256. Obligaciones, órdenes, pagos, expedientes y auditoría disponen de filtros y paginación; los catálogos mantienen límites. Los reportes/CSV admiten from/to y conceptId. Las fechas usan días de Perú y los saldos representan la situación actual del conjunto de obligaciones emitidas en el intervalo, no una reconstrucción de saldo histórico. La bitácora se añade desde la aplicación, pero el usuario DML de BD no es una garantía criptográfica de inmutabilidad. La política de retención, respaldos cifrados recurrentes, segregación por dependencias y endurecimiento operativo deben definirse antes de un despliegue real.

No se asegura cumplimiento normativo de un municipio existente. Los indicadores públicos de recaudación pertenecen exclusivamente a SIMULATION y no publican nombres ni deuda individual.

## Guion breve para clase

1. Visitar presupuesto/obras/documentos sin sesión y descargar un archivo gratuito.
2. Iniciar sesión con vecino1, consultar los tres saldos pendientes y el historial inicial de predial/arbitrios.
3. Generar una orden con Stripe o PayPal sandbox, completar el flujo del proveedor y descargar la constancia con aviso NO OFICIAL. Recargar y comprobar que el pago permanece.
4. Entrar con vecino2: no aparece la deuda ni constancia del primer vecino.
5. Crear un borrador como gestor y publicarlo con publicador; mostrar que no se permite autoaprobación.
6. Consultar transacciones, reporte agregado y auditoría como administrador. Explicar por qué emitido, confirmado y conciliado no son lo mismo.
7. Crear un expediente y mostrar que su estado es independiente del pago.

Los recorridos automáticos de `tools/verify-ui.mjs`, `tools/verify-municipal.mjs` y las pruebas MySQL proporcionan evidencia ejecutable sin completar laboratorios ni tomar capturas.

## Manejo de archivos

Los PDF/PNG/JPEG de expedientes admiten hasta 5 MiB y diez archivos por expediente. La carga se limita a PRESENTADO, OBSERVADO y SUBSANACION. Cada descarga verifica autorización, tamaño y SHA-256. Las rutas físicas no forman parte de la respuesta. Los archivos no se sirven públicamente. Se comprobó cuota concurrente y rechazo de archivos alterados.

## Correcciones de uso en auditoría y obligaciones

La bitácora presenta actividades y resúmenes legibles, sin JSON como contenido principal; conserva los registros y sus identificadores. La búsqueda reconoce las etiquetas en español y permite filtrar por código de actividad mediante action.

La interfaz de carga masiva utiliza CSV UTF-8, con coma o punto y coma, y las columnas contribuyente, concepto, periodo, importe, vencimiento, referencia. El importe se ingresa en soles; la conversión a céntimos es exacta y rechaza decimales adicionales. El usuario revisa los errores por fila y confirma antes de registrar. La API conserva validación, permisos, motivo y transacción atómica. Los catálogos del formulario se consultan en lotes de hasta 100 registros.

## Cuentas ciudadanas y checkout sandbox

Vecino 1 y Vecino 2 están separados del personal tanto en rutas React como en la API. Historial inicial: cuatro pagos ACADEMIC_SEED, sin referencias de capturas externas. Los checkout nuevos son SANDBOX y solo se acreditan al verificar evidencia del proveedor. Stripe opera en PEN y PayPal en USD, con la tasa fija autorizada de 3.80 PEN por USD y cálculo entero. Los saldos permanecen en PEN.

Los POST start/verify/capture reciben un JSON vacío y requieren ciudadano titular. Checkout se guarda en MySQL, con lease y parámetros idempotentes estables. Un timeout conserva la reserva. El webhook Stripe valida la firma raw y recupera la sesión del proveedor; la consulta de retorno también verifica/captura. El cierre académico local excluye SANDBOX e historial inicial. No se simulan devoluciones externas.

Se probaron sesiones reales pendientes en ambas pasarelas sin autorizar cargos. La captura completa y sus reintentos se verificaron con dobles y MySQL real. No se afirma que los cuatro pagos iniciales fueran procesados por los proveedores. La confirmación PayPal sin regreso del comprador requiere aún un webhook; no se inventa una cancelación/expiración remota para liberar fondos inciertos.

## Cesta ciudadana y validación de Stripe

La interfaz de obligaciones presenta tarjetas compactas y una cesta que conserva su selección entre filtros/páginas durante la visita. El total y Pagar permanecen fijos en escritorio y móvil. PAYABLE reúne saldos pendientes, vencidos y parciales; el desglose y fundamento se expanden sin saturar la lista. Las fechas se muestran sin desplazamiento de día.

Pagar crea o recupera internamente la orden y abre directamente la pasarela. Los IDs se envían al servidor; el cliente no decide importes ni confirma pagos. Una URL reutilizada se verifica antes de volver a abrirla. La cesta no ofrece cantidades, cupones ni ventas de información pública.

Se completó Stripe Checkout test con tarjeta sandbox 4242 por S/ 38.00: proveedor PAID, saldo cero, constancia firmada válida y persistencia tras recargar. Se usaron datos propios de QA y se eliminaron al terminar. PayPal mantiene el backend y las pruebas aisladas; su aprobación externa se aplaza por instrucción del usuario hasta disponer de comprador Personal sandbox.
