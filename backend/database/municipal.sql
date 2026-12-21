ALTER TABLE usuarios MODIFY rol VARCHAR(40) NOT NULL DEFAULT 'administrador';
CREATE TABLE IF NOT EXISTS roles (codigo VARCHAR(40) PRIMARY KEY, descripcion VARCHAR(180) NOT NULL) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS permisos (codigo VARCHAR(60) PRIMARY KEY) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS usuario_roles (usuario_id CHAR(36) NOT NULL, rol VARCHAR(40) NOT NULL, PRIMARY KEY(usuario_id,rol), FOREIGN KEY(usuario_id) REFERENCES usuarios(id), FOREIGN KEY(rol) REFERENCES roles(codigo)) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS rol_permisos (rol VARCHAR(40) NOT NULL, permiso VARCHAR(60) NOT NULL, PRIMARY KEY(rol,permiso), FOREIGN KEY(rol) REFERENCES roles(codigo), FOREIGN KEY(permiso) REFERENCES permisos(codigo)) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS contribuyentes (id CHAR(36) PRIMARY KEY, nombre VARCHAR(180) NOT NULL, referencia VARCHAR(40) NOT NULL UNIQUE, ambiente VARCHAR(20) NOT NULL DEFAULT 'SIMULATION') ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS vinculos_contribuyentes (usuario_id CHAR(36) NOT NULL, contribuyente_id CHAR(36) NOT NULL, verificado_por CHAR(36) NOT NULL, PRIMARY KEY(usuario_id,contribuyente_id), FOREIGN KEY(usuario_id) REFERENCES usuarios(id), FOREIGN KEY(contribuyente_id) REFERENCES contribuyentes(id), FOREIGN KEY(verificado_por) REFERENCES usuarios(id)) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS conceptos_cobro (
 id CHAR(36) PRIMARY KEY, codigo VARCHAR(40) NOT NULL UNIQUE, nombre VARCHAR(180) NOT NULL, tipo VARCHAR(30) NOT NULL,
 categoria VARCHAR(80) NOT NULL, autoridad VARCHAR(180) NOT NULL, ambito VARCHAR(30) NOT NULL DEFAULT 'SEGUN_NORMA',
 fundamento VARCHAR(1000) NOT NULL, fuente_url VARCHAR(500) NULL, vigente_desde DATE NOT NULL, vigente_hasta DATE NULL,
 estado VARCHAR(30) NOT NULL, permite_parcial BOOLEAN NOT NULL DEFAULT FALSE, pago_en_linea BOOLEAN NOT NULL DEFAULT TRUE,
 ambiente VARCHAR(20) NOT NULL DEFAULT 'SIMULATION', version INT NOT NULL DEFAULT 1, creado_por CHAR(36) NOT NULL, aprobado_por CHAR(36) NULL,
 FOREIGN KEY(creado_por) REFERENCES usuarios(id), FOREIGN KEY(aprobado_por) REFERENCES usuarios(id)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS obligaciones (
 id CHAR(36) PRIMARY KEY, contribuyente_id CHAR(36) NOT NULL, concepto_id CHAR(36) NOT NULL, periodo VARCHAR(30) NOT NULL,
 principal BIGINT UNSIGNED NOT NULL, recargos BIGINT UNSIGNED NOT NULL DEFAULT 0, descuentos BIGINT UNSIGNED NOT NULL DEFAULT 0,
 total BIGINT UNSIGNED NOT NULL, saldo BIGINT UNSIGNED NOT NULL, vencimiento DATE NOT NULL,
 estado VARCHAR(20) NOT NULL DEFAULT 'PENDING', referencia VARCHAR(80) NOT NULL UNIQUE, creada_en TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
 FOREIGN KEY(contribuyente_id) REFERENCES contribuyentes(id), FOREIGN KEY(concepto_id) REFERENCES conceptos_cobro(id),
 INDEX titular_estado(contribuyente_id,estado), CHECK(saldo<=total), CHECK(total=principal+recargos-descuentos)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS versiones_concepto (id CHAR(36) PRIMARY KEY, concepto_id CHAR(36) NOT NULL, version INT NOT NULL, datos JSON NOT NULL, actor_id CHAR(36) NOT NULL, creada_en TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP, FOREIGN KEY(concepto_id) REFERENCES conceptos_cobro(id), FOREIGN KEY(actor_id) REFERENCES usuarios(id)) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS ordenes_municipales (
 id CHAR(36) PRIMARY KEY, usuario_id CHAR(36) NOT NULL, clave_idempotencia CHAR(36) NOT NULL, huella CHAR(64) NOT NULL,
 estado VARCHAR(20) NOT NULL DEFAULT 'PENDING', total BIGINT UNSIGNED NOT NULL, moneda CHAR(3) NOT NULL DEFAULT 'PEN',
 ambiente VARCHAR(20) NOT NULL DEFAULT 'SIMULATION', expira BIGINT NOT NULL, creada_en VARCHAR(30) NOT NULL,
 UNIQUE KEY usuario_clave(usuario_id,clave_idempotencia), FOREIGN KEY(usuario_id) REFERENCES usuarios(id), INDEX(estado,expira)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS orden_detalles (
 orden_id CHAR(36) NOT NULL, obligacion_id CHAR(36) NOT NULL, descripcion VARCHAR(250) NOT NULL, concepto_codigo VARCHAR(40) NOT NULL,
 importe BIGINT UNSIGNED NOT NULL, version_concepto INT NOT NULL,
 PRIMARY KEY(orden_id,obligacion_id), FOREIGN KEY(orden_id) REFERENCES ordenes_municipales(id), FOREIGN KEY(obligacion_id) REFERENCES obligaciones(id)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS reservas_obligaciones (
 obligacion_id CHAR(36) PRIMARY KEY, orden_id CHAR(36) NOT NULL, FOREIGN KEY(obligacion_id) REFERENCES obligaciones(id), FOREIGN KEY(orden_id) REFERENCES ordenes_municipales(id)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS intentos_municipales (
 id CHAR(36) PRIMARY KEY, orden_id CHAR(36) NOT NULL, resultado VARCHAR(20) NOT NULL, referencia VARCHAR(100) NOT NULL UNIQUE,
 creado_en TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP, FOREIGN KEY(orden_id) REFERENCES ordenes_municipales(id)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS pagos_municipales (
 id CHAR(36) PRIMARY KEY, orden_id CHAR(36) NOT NULL UNIQUE, intento_id CHAR(36) NOT NULL UNIQUE,
 monto BIGINT UNSIGNED NOT NULL, moneda CHAR(3) NOT NULL DEFAULT 'PEN', estado VARCHAR(30) NOT NULL DEFAULT 'CONFIRMED',
 confirmado_en VARCHAR(30) NOT NULL, conciliado BOOLEAN NOT NULL DEFAULT FALSE,
 FOREIGN KEY(orden_id) REFERENCES ordenes_municipales(id), FOREIGN KEY(intento_id) REFERENCES intentos_municipales(id)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS aplicaciones_pago (
 pago_id CHAR(36) NOT NULL, obligacion_id CHAR(36) NOT NULL, monto BIGINT UNSIGNED NOT NULL,
 PRIMARY KEY(pago_id,obligacion_id), FOREIGN KEY(pago_id) REFERENCES pagos_municipales(id), FOREIGN KEY(obligacion_id) REFERENCES obligaciones(id)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS constancias (
 id CHAR(36) PRIMARY KEY, pago_id CHAR(36) NOT NULL UNIQUE, verificacion CHAR(36) NOT NULL UNIQUE, documento JSON NOT NULL,
 FOREIGN KEY(pago_id) REFERENCES pagos_municipales(id)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS devoluciones (
 id CHAR(36) PRIMARY KEY, pago_id CHAR(36) NOT NULL UNIQUE, monto BIGINT UNSIGNED NOT NULL, motivo VARCHAR(1000) NOT NULL,
 autorizado_por CHAR(36) NOT NULL, creada_en TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
 FOREIGN KEY(pago_id) REFERENCES pagos_municipales(id), FOREIGN KEY(autorizado_por) REFERENCES usuarios(id)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS conciliaciones (
 id CHAR(36) PRIMARY KEY, ambiente VARCHAR(20) NOT NULL DEFAULT 'SIMULATION', monto BIGINT UNSIGNED NOT NULL,
 responsable_id CHAR(36) NOT NULL, motivo VARCHAR(1000) NOT NULL, creada_en TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
 FOREIGN KEY(responsable_id) REFERENCES usuarios(id)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS tramites (
 id CHAR(36) PRIMARY KEY, codigo VARCHAR(40) NOT NULL UNIQUE, nombre VARCHAR(180) NOT NULL, descripcion VARCHAR(1500) NOT NULL,
 requisitos JSON NOT NULL, plazo VARCHAR(180) NOT NULL, gratuito BOOLEAN NOT NULL DEFAULT TRUE, activo BOOLEAN NOT NULL DEFAULT TRUE,
 fundamento VARCHAR(1000) NOT NULL
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS expedientes (
 id CHAR(36) PRIMARY KEY, numero VARCHAR(60) NOT NULL UNIQUE, tramite_id CHAR(36) NOT NULL, usuario_id CHAR(36) NULL,
 asunto VARCHAR(180) NOT NULL, detalle TEXT NOT NULL, estado VARCHAR(30) NOT NULL DEFAULT 'PRESENTADO',
 contacto_cifrado JSON NULL, seguimiento_hash CHAR(64) NULL, creado_en TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
 FOREIGN KEY(tramite_id) REFERENCES tramites(id), FOREIGN KEY(usuario_id) REFERENCES usuarios(id)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS eventos_expediente (
 id CHAR(36) PRIMARY KEY, expediente_id CHAR(36) NOT NULL, actor_id CHAR(36) NULL, estado VARCHAR(30) NOT NULL,
 comentario VARCHAR(1500) NOT NULL, creado_en TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
 FOREIGN KEY(expediente_id) REFERENCES expedientes(id), FOREIGN KEY(actor_id) REFERENCES usuarios(id)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS auditoria (
 id CHAR(36) PRIMARY KEY, actor_id CHAR(36) NULL, accion VARCHAR(80) NOT NULL, recurso VARCHAR(80) NOT NULL, recurso_id VARCHAR(60) NULL,
 resumen JSON NOT NULL, motivo VARCHAR(1000) NULL, request_id CHAR(36) NULL, creada_en TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
 FOREIGN KEY(actor_id) REFERENCES usuarios(id), INDEX(creada_en), INDEX(recurso,recurso_id)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS revisiones_publicacion (
 tipo VARCHAR(30) NOT NULL, registro_id VARCHAR(36) NOT NULL, estado VARCHAR(30) NOT NULL DEFAULT 'BORRADOR',
 creador_id CHAR(36) NULL, revisor_id CHAR(36) NULL, version INT NOT NULL DEFAULT 1, observacion VARCHAR(1000) NULL,
 PRIMARY KEY(tipo,registro_id), FOREIGN KEY(creador_id) REFERENCES usuarios(id), FOREIGN KEY(revisor_id) REFERENCES usuarios(id)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS versiones_publicacion (
 id CHAR(36) PRIMARY KEY, tipo VARCHAR(30) NOT NULL, registro_id VARCHAR(36) NOT NULL, version INT NOT NULL, datos JSON NOT NULL,
 actor_id CHAR(36) NOT NULL, accion VARCHAR(40) NOT NULL, creada_en TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
 FOREIGN KEY(actor_id) REFERENCES usuarios(id)
) ENGINE=InnoDB;
