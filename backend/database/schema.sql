CREATE TABLE IF NOT EXISTS migraciones (
  version VARCHAR(60) PRIMARY KEY, aplicada_en TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS usuarios (
  id CHAR(36) PRIMARY KEY, nombre VARCHAR(60) NOT NULL UNIQUE,
  password_hash VARCHAR(512) NOT NULL, rol ENUM('administrador') NOT NULL DEFAULT 'administrador',
  activo BOOLEAN NOT NULL DEFAULT TRUE, creado_en TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS sesiones (
  token_hash CHAR(64) PRIMARY KEY, usuario_id CHAR(36) NOT NULL, expira BIGINT NOT NULL,
  FOREIGN KEY (usuario_id) REFERENCES usuarios(id) ON DELETE CASCADE, INDEX (expira)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS intentos_login (
  ip VARCHAR(64) PRIMARY KEY, cantidad INT NOT NULL, expira BIGINT NOT NULL
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS registros (
  tipo ENUM('presupuestos','obras','contrataciones','documentos') NOT NULL,
  id VARCHAR(36) NOT NULL, datos JSON NOT NULL, publicado BOOLEAN NOT NULL,
  codigo VARCHAR(180) COLLATE utf8mb4_0900_ai_ci NULL,
  PRIMARY KEY (tipo,id), UNIQUE KEY codigo_contratacion (tipo,codigo),
  INDEX consulta_publica (tipo,publicado), actualizado_en TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS archivos (
  tipo ENUM('presupuestos','obras','contrataciones','documentos') NOT NULL DEFAULT 'documentos',
  registro_id VARCHAR(36) NOT NULL, nombre VARCHAR(255) NOT NULL, mime VARCHAR(100) NOT NULL, contenido MEDIUMBLOB NOT NULL,
  PRIMARY KEY (tipo,registro_id), FOREIGN KEY (tipo,registro_id) REFERENCES registros(tipo,id) ON DELETE CASCADE
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS configuracion (
  clave VARCHAR(60) PRIMARY KEY, valor JSON NOT NULL
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS productos (
  id INT UNSIGNED PRIMARY KEY, nombre VARCHAR(180) NOT NULL, descripcion VARCHAR(500) NOT NULL,
  precio_centimos INT UNSIGNED NOT NULL, stock INT UNSIGNED NOT NULL, reservado INT UNSIGNED NOT NULL DEFAULT 0,
  CHECK (reservado <= stock)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS pedidos (
  id CHAR(36) PRIMARY KEY, clave_idempotencia CHAR(36) NOT NULL UNIQUE, huella CHAR(64) NOT NULL,
  proveedor ENUM('stripe','paypal') NOT NULL, estado ENUM('pendiente','pagado','cancelado','reembolsado') NOT NULL,
  moneda CHAR(3) NOT NULL, totales JSON NOT NULL, detalle_cifrado JSON NOT NULL,
  creado_en VARCHAR(30) NOT NULL, pagado_en VARCHAR(30) NULL,
  pasarela_id VARCHAR(255) NULL, captura_id VARCHAR(255) NULL, url_pago TEXT NULL,
  operacion VARCHAR(30) NULL, lease_token CHAR(36) NULL, lease_hasta BIGINT NULL,
  UNIQUE KEY referencia_pasarela (proveedor,pasarela_id), INDEX estado_creacion (estado,creado_en)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS pedido_items (
  pedido_id CHAR(36) NOT NULL, producto_id INT UNSIGNED NOT NULL,
  cantidad INT UNSIGNED NOT NULL, precio_centimos INT UNSIGNED NOT NULL,
  PRIMARY KEY (pedido_id,producto_id), FOREIGN KEY (pedido_id) REFERENCES pedidos(id),
  FOREIGN KEY (producto_id) REFERENCES productos(id), CHECK (cantidad > 0)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS eventos_pago (
  id VARCHAR(255) PRIMARY KEY, pedido_id CHAR(36) NOT NULL, tipo VARCHAR(100) NOT NULL,
  recibido_en TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP, FOREIGN KEY (pedido_id) REFERENCES pedidos(id)
) ENGINE=InnoDB;
