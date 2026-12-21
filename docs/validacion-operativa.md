# Validación operativa · Municipio Transparente

**Alcance** — Portal local con MySQL y medios de pago de validación. La entrega no autoriza recaudación real. Se conservan las cuentas y registros del equipo.

## MT-03 · Cierre de Tesorería

En Transacciones, comparar primero el extracto del proveedor. Una fila representa una transacción, hasta 100 por envío. La referencia de Stripe es el identificador de intención de pago. La de PayPal es el identificador de captura. Se conservan las cuatro columnas anteriores para cotejar brutos. Para comprobar la liquidación, usar el formato extendido.

```text
pasarela;referencia;moneda;centimos;comision;devolucion;neto
STRIPE;REFERENCIA_1;PEN;38000;500;0;37500
PAYPAL;REFERENCIA_2;USD;10000;200;0;9800
```

Las referencias de este ejemplo son ilustrativas. Los importes se expresan en unidades menores enteras. Se verifica la igualdad entre neto y bruto menos comisión y devolución. La interfaz separa totales por pasarela y moneda. Un informe sin comisiones indica neto sin informar. El importe municipal en soles se contrasta por separado con la aplicación contable. Se registra la revisión, con huella del extracto y diferencias, sin copiar su contenido completo en la bitácora.

Si aparece una devolución, separar la excepción y verificarla en la pasarela. La acción de Tesorería **Verificar y registrar devolución** consulta la devolución total ya efectuada. No la inicia. Solo una respuesta coincidente permite restituir el saldo con bloqueo transaccional. Las respuestas pendientes, parciales, inconsistentes o sin referencia comprobable requieren revisión. Repetir la operación no repone dos veces el saldo. Los casos se comprobaron con respuestas controladas y MySQL aislado. Referencias de proveedor para [reembolsos de Stripe](https://docs.stripe.com/api/refunds/list) y [capturas de PayPal](https://developer.paypal.com/docs/api/payments/v2/).

**Para cerrar** — Tesorería debe aportar una muestra anonimizada del extracto que utilizará, su política de comisiones y devoluciones parciales y el criterio de liquidación por moneda. Aún se necesita confirmar el abono real contra la fuente bancaria autorizada y aprobar los convenios antes de habilitar recaudación.

## MT-04 · Personal y segundo factor

En Administración de cuentas, revisar el rol, el estado y el indicador de autenticador. Una coincidencia de nombre con el catálogo de clase solo es una advertencia. El diagnóstico actual encontró ocho cuentas activas, siete nombres de clase y seis perfiles de personal sin segundo factor. Estas cifras se superponen.

1. Identificar al responsable inicial y al suplente. Validar sus accesos antes de inhabilitar otras cuentas. Para una nueva instalación usar `SEED_LAB=false` y cuentas nominales.
2. Provisionar en privado un secreto individual de autenticador para cada persona. La correspondencia exacta de usuario y secreto Base32 se configura en `STAFF_TOTP_SECRETS` del servidor. No entregar el mapa completo al personal. Evitar copiar credenciales en el chat, el repositorio o las capturas.
3. El acceso administrativo exige el factor cuando está configurado, cuando `REQUIRE_STAFF_MFA=true` o en producción. Las configuraciones inválidas y las claves compartidas se rechazan. Comprobar el primer ingreso de cada responsable antes de extender la exigencia a todo el personal.
4. Ejecutar `npm run ops:check` tras cada cambio. Devuelve 0 si pasan los controles incluidos, 2 si quedan configuraciones pendientes y 1 si no puede completar el diagnóstico. No autoriza el paso a producción.

## MT-05 · Ensayo de recuperación

Desde la raíz, utilizar un respaldo propio v2 y claves persistentes con el servidor MySQL 8 local instalado.

```powershell
npm run db:backup
npm run db:rehearse -- .runtime/NOMBRE.sql.gz.enc --integration --scale
```

La prueba usa puertos y directorios temporales. Coteja cada archivo con su registro de MySQL y valida el formato de una muestra. La primera base restaurada tenía 12 obligaciones, 10 pagos y 10 constancias verificadas, sin adjuntos. Para la segunda se generaron 48 PNG de distintas dimensiones para seis expedientes. Se verificaron los 76 645 956 bytes y sus huellas. Diez imágenes pasaron también por el validador del portal. Copia cifrada en 4,72 s y restauración con verificación en 17,91 s. Estos tiempos incluyen únicamente el ensayo local.

**Para operación** — Definir cada cuánto hacer copias, cuántos datos se admite perder, el tiempo límite para recuperar el servicio y la ubicación externa de las copias. La prueba de escala local queda completada.

## MT-06 · Recepción de PayPal

El diagnóstico consultó las suscripciones de la aplicación sandbox mediante la API del comercio. Se encontraron cero receptores. Registrar en la aplicación correcta un receptor público HTTPS con la ruta `/api/v1/integrations/payments/paypal/webhook`. Si el dominio de la API es distinto al del portal, definir `PAYPAL_WEBHOOK_ORIGIN` con el origen HTTPS sin ruta. Guardar el ID devuelto en `PAYPAL_WEBHOOK_ID` y reiniciar la API.

Suscribir `CHECKOUT.ORDER.APPROVED`, `PAYMENT.CAPTURE.COMPLETED`, `PAYMENT.CAPTURE.DECLINED` y `PAYMENT.CAPTURE.PENDING`. Verificar con `npm run ops:check`. Después, en sandbox, cerrar el navegador tras aprobar una orden y comprobar que el servidor registra una única constancia aunque se repita el evento. El identificador por sí solo no demuestra la entrega. Consultar [integración de webhooks](https://developer.paypal.com/api/rest/webhooks/rest/) y [eventos de PayPal](https://developer.paypal.com/api/rest/webhooks/event-names/).

## MT-13 · Propuesta de atención presencial para aprobación

1. Un operador autorizado comprueba presencialmente la identidad y la titularidad de la cuenta. Ante discrepancias detiene el trámite y deriva el caso a la persona responsable. No modificar automáticamente los vínculos tributarios.
2. En la cuenta correcta se registra una referencia de atención como `AT-2481`. No se admiten referencias exclusivamente numéricas. No registrar nombres, documentos personales, contraseñas ni imágenes de identificación. El operador no puede emitirse un código a sí mismo.
3. Entregar en privado el código de un uso. Caduca a los 15 minutos y se oculta al cambiar de pestaña. Si se interrumpe la entrega, usar **Revocar el código vigente** y consignar el motivo. Ocultarlo no equivale a revocarlo.
4. El titular elige la contraseña en el portal. Se cierran sus sesiones previas al completar la activación. El código anterior ya no funciona. La emisión, revocación y activación dejan constancia en auditoría. La recuperación no elimina el segundo factor.

**Para cerrar** — Aprobar quién comprueba la identidad, qué documento se acepta, qué referencia se registra y cómo se atiende la pérdida del autenticador del personal. La comprobación humana no puede acreditarse desde el código.

## MT-14 y MT-18 · Acta de accesibilidad pendiente de uso real

En un teléfono con TalkBack o VoiceOver y un equipo con lector de pantalla o control de voz, registrar dispositivo, navegador, tecnología de apoyo, tarea, resultado e incidencia. No incluir credenciales. Ver [nombre visible y accesible](https://www.w3.org/WAI/WCAG22/Understanding/label-in-name.html) y [tamaño de objetivos](https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum.html).

| Tarea | Criterio para aceptar |
| --- | --- |
| Volver al inicio con voz | El nombre «Municipio Transparente» activa el enlace esperado. |
| Entrar y salir del menú | Se anuncia su estado, se llega a los enlaces y al cerrar vuelve el foco al botón. |
| Buscar y abrir un documento | Se identifica el título y se distingue ver de descargar. |
| Revisar una obligación sin pagar | Se anuncia la selección, método, moneda y total. Se puede volver sin confirmar. |
| Revisar perfil y recuperación | Campos, ayudas y errores se anuncian en orden y se pueden operar con una mano. |

Las comprobaciones automatizadas con navegador y teclado son complementarias. El acta queda pendiente de evaluación por una persona con los equipos indicados.
