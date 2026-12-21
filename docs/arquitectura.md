# Arquitectura del MVP

Se amplía el proyecto existente por módulos, manteniendo React/JavaScript y Express. La base real es MySQL 8; Workbench permite inspeccionarla y no forma parte de la cadena de ejecución HTTP.

```mermaid
flowchart LR
  V[Visitante] --> R[React y React Router]
  C[Ciudadano] --> R
  A[Personal autorizado] --> R
  R -->|fetch y cookie HttpOnly| E[Express /api y /api/v1]
  E --> AU[Sesión y permisos RBAC]
  E --> PU[Consulta pública gratuita]
  AU --> P[Servicio de transparencia]
  AU --> M[Servicio municipal]
  PU --> DB[(MySQL 8)]
  P --> DB
  M -->|Transacciones y bloqueos| DB
  M --> S[Simulador local sin cobros]
  M --> F[Constancia RSA-PSS y SHA-256]
  P --> B[Auditoría y versiones]
  M --> B
  B --> DB
```

`backend/database/application.js` construye la aplicación real. `backend/app.js` admite adaptadores de prueba para comprobar componentes anteriores aisladamente, pero el servidor cotidiano nunca sustituye MySQL por arrays si falla la conexión. Los secretos viven en `.env` y no en variables VITE_.

## Relaciones principales

Diagrama resumido; los scripts SQL contienen las 39 tablas y sus restricciones completas.

```mermaid
erDiagram
  usuarios ||--o{ sesiones : inicia
  usuarios ||--o{ usuario_roles : tiene
  roles ||--o{ usuario_roles : asigna
  roles ||--o{ rol_permisos : concede
  permisos ||--o{ rol_permisos : define
  usuarios ||--o{ vinculos_contribuyentes : verifica
  contribuyentes ||--o{ vinculos_contribuyentes : vincula
  contribuyentes ||--o{ obligaciones : adeuda
  conceptos_cobro ||--o{ versiones_concepto : versiona
  conceptos_cobro ||--o{ obligaciones : clasifica
  usuarios ||--o{ ordenes_municipales : genera
  ordenes_municipales ||--|{ orden_detalles : captura
  obligaciones ||--o{ orden_detalles : incluye
  obligaciones ||--o| reservas_obligaciones : reserva
  ordenes_municipales ||--o{ intentos_municipales : intenta
  ordenes_municipales ||--o| pagos_municipales : confirma
  pagos_municipales ||--|{ aplicaciones_pago : aplica
  obligaciones ||--o{ aplicaciones_pago : recibe
  pagos_municipales ||--|| constancias : firma
  pagos_municipales ||--o| devoluciones : revierte
  tramites ||--o{ expedientes : recibe
  usuarios o|--o{ expedientes : presenta
  expedientes ||--|{ eventos_expediente : registra
  usuarios o|--o{ auditoria : actua
```

La relación publicación/versión es lógica por `tipo` e identificador; se conserva el modelo de registros polimórficos anterior. La revisión almacena creador, revisor, versión y estado editorial. El borrado cotidiano archiva publicaciones; el backend no ofrece borrado físico de obligaciones, pagos ni bitácora.

## Confirmación del pago académico

```mermaid
sequenceDiagram
  participant C as Ciudadano
  participant API as Express
  participant DB as MySQL
  C->>API: obligationIds + Idempotency-Key
  API->>DB: Verificar vínculo, vigencia, saldo y bloquear filas
  API->>DB: Guardar orden, importes y reserva
  API-->>C: Orden PENDING calculada en PEN
  C->>API: simulate SUCCESS o FAILURE
  API->>DB: Bloquear orden y obligaciones
  alt Rechazo
    API->>DB: FAILED y liberar reserva; conservar saldo
  else Aprobación
    API->>DB: Pago único, aplicaciones, saldo y constancia
    API->>DB: Auditoría y COMMIT
  end
  API-->>C: Estado persistido por el servidor
```

No se llama a un banco ni se confía en parámetros de retorno para acreditar pagos. En un desarrollo posterior, un adaptador autenticado de proveedor sustituirá la confirmación del simulador sin permitir que el navegador elija el resultado de una operación real.

## Ampliación de identidad y archivos

Se añadieron cuenta_perfiles (contacto cifrado), cuenta_intentos_clave (protección de cambio de contraseña) y expediente_archivos (metadatos/ruta UUID/SHA-256). Los routers de cuentas y adjuntos se montan antes del municipal para conservar los contratos existentes. Las mutaciones de acceso se serializan con un bloqueo de configuración, registran motivo y revocan sesiones cuando cambia el rol o la cuenta se inhabilita.

Los archivos privados se guardan fuera de public/dist. El respaldo SQL cifrado no incluye el disco: deben respaldarse ambos. Los reportes usan una transacción de lectura con instantánea consistente y fechas de corte de Perú.

## Pasarelas municipales

`municipalGateways.js` contiene adaptadores Stripe test y PayPal Orders v2 sandbox. `municipalCheckout.js` coordina MySQL y HTTP sin mantener transacciones abiertas durante solicitudes externas. La tabla checkout_municipal conserva método, sesión, importe/currency de pasarela, tasa racional y lease. Los timestamps de checkout se leen como UNIX_TIMESTAMP para evitar depender de la zona horaria del servidor MySQL.

Flujo: reserva de obligaciones y snapshot PEN → elección de método → cotización persistente → creación idempotente → aprobación del comprador → verificación/captura del servidor → transacción única de pago, aplicaciones y constancia firmada. PayPal convierte PEN a USD con enteros y tasa fija 3.80; el saldo municipal no cambia de moneda. Un estado incierto mantiene la reserva. La expiración se acepta al verificarla con el proveedor.

El webhook Stripe usa express.raw antes del parser JSON. Su firma se verifica con el SDK; nunca se toman los parámetros del retorno como evidencia financiera. Las claves viven exclusivamente en backend. El origen ACADEMIC_SEED identifica el historial inicial, SANDBOX la evidencia externa y SIMULATION el motor local. Se conservan las tablas de la tienda retirada. Las cuentas del personal no acceden a endpoints ciudadanos; ambas vistas pueden usar su propio perfil/seguridad.
