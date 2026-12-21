CREATE DATABASE IF NOT EXISTS `transparencia_municipal` CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;

USE `transparencia_municipal`;

SET @municipio_fk = @@SESSION.foreign_key_checks;

SET SESSION foreign_key_checks=0;

CREATE TABLE IF NOT EXISTS `acceso_temporal` (
  `usuario_id` char(36) NOT NULL,
  `codigo_hash` char(64) DEFAULT NULL,
  `vence` bigint DEFAULT NULL,
  `ultimo_paso` bigint DEFAULT NULL,
  PRIMARY KEY (`usuario_id`),
  UNIQUE KEY `codigo_hash` (`codigo_hash`),
  CONSTRAINT `acceso_temporal_ibfk_1` FOREIGN KEY (`usuario_id`) REFERENCES `usuarios` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `aplicaciones_pago` (
  `pago_id` char(36) NOT NULL,
  `obligacion_id` char(36) NOT NULL,
  `monto` bigint unsigned NOT NULL,
  PRIMARY KEY (`pago_id`,`obligacion_id`),
  KEY `obligacion_id` (`obligacion_id`),
  CONSTRAINT `aplicaciones_pago_ibfk_1` FOREIGN KEY (`pago_id`) REFERENCES `pagos_municipales` (`id`),
  CONSTRAINT `aplicaciones_pago_ibfk_2` FOREIGN KEY (`obligacion_id`) REFERENCES `obligaciones` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `archivos` (
  `tipo` enum('presupuestos','obras','contrataciones','documentos') NOT NULL DEFAULT 'documentos',
  `registro_id` varchar(36) NOT NULL,
  `nombre` varchar(255) NOT NULL,
  `mime` varchar(100) NOT NULL,
  `contenido` mediumblob NOT NULL,
  PRIMARY KEY (`tipo`,`registro_id`),
  CONSTRAINT `archivos_ibfk_1` FOREIGN KEY (`tipo`, `registro_id`) REFERENCES `registros` (`tipo`, `id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `auditoria` (
  `id` char(36) NOT NULL,
  `actor_id` char(36) DEFAULT NULL,
  `accion` varchar(80) NOT NULL,
  `recurso` varchar(80) NOT NULL,
  `recurso_id` varchar(60) DEFAULT NULL,
  `resumen` json NOT NULL,
  `motivo` varchar(1000) DEFAULT NULL,
  `request_id` char(36) DEFAULT NULL,
  `creada_en` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `actor_id` (`actor_id`),
  KEY `creada_en` (`creada_en`),
  KEY `recurso` (`recurso`,`recurso_id`),
  CONSTRAINT `auditoria_ibfk_1` FOREIGN KEY (`actor_id`) REFERENCES `usuarios` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `checkout_municipal` (
  `orden_id` char(36) NOT NULL,
  `proveedor` varchar(20) NOT NULL,
  `estado` varchar(20) NOT NULL DEFAULT 'CREATING',
  `monto` bigint unsigned NOT NULL,
  `moneda` char(3) NOT NULL,
  `cambio_numerador` bigint unsigned DEFAULT NULL,
  `cambio_denominador` bigint unsigned DEFAULT NULL,
  `proveedor_id` varchar(255) DEFAULT NULL,
  `transaccion_id` varchar(255) DEFAULT NULL,
  `url_pago` text,
  `operacion` varchar(20) DEFAULT NULL,
  `lease_token` char(36) DEFAULT NULL,
  `lease_hasta` bigint DEFAULT NULL,
  `creado_en` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `actualizado_en` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`orden_id`),
  UNIQUE KEY `sesion_proveedor` (`proveedor`,`proveedor_id`),
  UNIQUE KEY `transaccion_proveedor` (`proveedor`,`transaccion_id`),
  CONSTRAINT `checkout_municipal_ibfk_1` FOREIGN KEY (`orden_id`) REFERENCES `ordenes_municipales` (`id`),
  CONSTRAINT `checkout_municipal_chk_1` CHECK ((`proveedor` in (_utf8mb4'STRIPE',_utf8mb4'PAYPAL'))),
  CONSTRAINT `checkout_municipal_chk_2` CHECK ((`monto` > 0))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `conceptos_cobro` (
  `id` char(36) NOT NULL,
  `codigo` varchar(40) NOT NULL,
  `nombre` varchar(180) NOT NULL,
  `tipo` varchar(30) NOT NULL,
  `categoria` varchar(80) NOT NULL,
  `autoridad` varchar(180) NOT NULL,
  `ambito` varchar(30) NOT NULL DEFAULT 'SEGUN_NORMA',
  `fundamento` varchar(1000) NOT NULL,
  `fuente_url` varchar(500) DEFAULT NULL,
  `vigente_desde` date NOT NULL,
  `vigente_hasta` date DEFAULT NULL,
  `estado` varchar(30) NOT NULL,
  `permite_parcial` tinyint(1) NOT NULL DEFAULT '0',
  `pago_en_linea` tinyint(1) NOT NULL DEFAULT '1',
  `ambiente` varchar(20) NOT NULL DEFAULT 'SIMULATION',
  `version` int NOT NULL DEFAULT '1',
  `creado_por` char(36) NOT NULL,
  `aprobado_por` char(36) DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `codigo` (`codigo`),
  KEY `creado_por` (`creado_por`),
  KEY `aprobado_por` (`aprobado_por`),
  CONSTRAINT `conceptos_cobro_ibfk_1` FOREIGN KEY (`creado_por`) REFERENCES `usuarios` (`id`),
  CONSTRAINT `conceptos_cobro_ibfk_2` FOREIGN KEY (`aprobado_por`) REFERENCES `usuarios` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `conciliaciones` (
  `id` char(36) NOT NULL,
  `ambiente` varchar(20) NOT NULL DEFAULT 'SIMULATION',
  `monto` bigint unsigned NOT NULL,
  `responsable_id` char(36) NOT NULL,
  `motivo` varchar(1000) NOT NULL,
  `creada_en` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `responsable_id` (`responsable_id`),
  CONSTRAINT `conciliaciones_ibfk_1` FOREIGN KEY (`responsable_id`) REFERENCES `usuarios` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `configuracion` (
  `clave` varchar(60) NOT NULL,
  `valor` json NOT NULL,
  PRIMARY KEY (`clave`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `constancias` (
  `id` char(36) NOT NULL,
  `pago_id` char(36) NOT NULL,
  `verificacion` char(36) NOT NULL,
  `documento` json NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `pago_id` (`pago_id`),
  UNIQUE KEY `verificacion` (`verificacion`),
  CONSTRAINT `constancias_ibfk_1` FOREIGN KEY (`pago_id`) REFERENCES `pagos_municipales` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `contribuyentes` (
  `id` char(36) NOT NULL,
  `nombre` varchar(180) NOT NULL,
  `referencia` varchar(40) NOT NULL,
  `ambiente` varchar(20) NOT NULL DEFAULT 'SIMULATION',
  PRIMARY KEY (`id`),
  UNIQUE KEY `referencia` (`referencia`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `cuenta_intentos_clave` (
  `usuario_id` char(36) NOT NULL,
  `cantidad` int unsigned NOT NULL,
  `expira` bigint NOT NULL,
  PRIMARY KEY (`usuario_id`),
  CONSTRAINT `cuenta_intentos_clave_ibfk_1` FOREIGN KEY (`usuario_id`) REFERENCES `usuarios` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `cuenta_perfiles` (
  `usuario_id` char(36) NOT NULL,
  `datos_cifrados` json NOT NULL,
  `actualizado_en` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`usuario_id`),
  CONSTRAINT `cuenta_perfiles_ibfk_1` FOREIGN KEY (`usuario_id`) REFERENCES `usuarios` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `devoluciones` (
  `id` char(36) NOT NULL,
  `pago_id` char(36) NOT NULL,
  `monto` bigint unsigned NOT NULL,
  `motivo` varchar(1000) NOT NULL,
  `autorizado_por` char(36) NOT NULL,
  `creada_en` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `pago_id` (`pago_id`),
  KEY `autorizado_por` (`autorizado_por`),
  CONSTRAINT `devoluciones_ibfk_1` FOREIGN KEY (`pago_id`) REFERENCES `pagos_municipales` (`id`),
  CONSTRAINT `devoluciones_ibfk_2` FOREIGN KEY (`autorizado_por`) REFERENCES `usuarios` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `eventos_expediente` (
  `id` char(36) NOT NULL,
  `expediente_id` char(36) NOT NULL,
  `actor_id` char(36) DEFAULT NULL,
  `estado` varchar(30) NOT NULL,
  `comentario` varchar(1500) NOT NULL,
  `creado_en` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `expediente_id` (`expediente_id`),
  KEY `actor_id` (`actor_id`),
  CONSTRAINT `eventos_expediente_ibfk_1` FOREIGN KEY (`expediente_id`) REFERENCES `expedientes` (`id`),
  CONSTRAINT `eventos_expediente_ibfk_2` FOREIGN KEY (`actor_id`) REFERENCES `usuarios` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `eventos_pago` (
  `id` varchar(255) NOT NULL,
  `pedido_id` char(36) NOT NULL,
  `tipo` varchar(100) NOT NULL,
  `recibido_en` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `pedido_id` (`pedido_id`),
  CONSTRAINT `eventos_pago_ibfk_1` FOREIGN KEY (`pedido_id`) REFERENCES `pedidos` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `expediente_archivos` (
  `id` char(36) NOT NULL,
  `expediente_id` char(36) NOT NULL,
  `uploader_id` char(36) NOT NULL,
  `nombre` varchar(180) NOT NULL,
  `mime` varchar(30) NOT NULL,
  `tamano` int unsigned NOT NULL,
  `sha256` char(64) NOT NULL,
  `storage_key` char(36) NOT NULL,
  `creado_en` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  UNIQUE KEY `storage_key` (`storage_key`),
  KEY `uploader_id` (`uploader_id`),
  KEY `expediente_fecha` (`expediente_id`,`creado_en`,`id`),
  CONSTRAINT `expediente_archivos_ibfk_1` FOREIGN KEY (`expediente_id`) REFERENCES `expedientes` (`id`),
  CONSTRAINT `expediente_archivos_ibfk_2` FOREIGN KEY (`uploader_id`) REFERENCES `usuarios` (`id`),
  CONSTRAINT `expediente_archivos_chk_1` CHECK (((`tamano` > 0) and (`tamano` <= 5242880))),
  CONSTRAINT `expediente_archivos_chk_2` CHECK ((`mime` in (_utf8mb4'application/pdf',_utf8mb4'image/png',_utf8mb4'image/jpeg')))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `expedientes` (
  `id` char(36) NOT NULL,
  `numero` varchar(60) NOT NULL,
  `tramite_id` char(36) NOT NULL,
  `usuario_id` char(36) DEFAULT NULL,
  `asunto` varchar(180) NOT NULL,
  `detalle` text NOT NULL,
  `estado` varchar(30) NOT NULL DEFAULT 'PRESENTADO',
  `contacto_cifrado` json DEFAULT NULL,
  `seguimiento_hash` char(64) DEFAULT NULL,
  `creado_en` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `numero` (`numero`),
  KEY `tramite_id` (`tramite_id`),
  KEY `usuario_id` (`usuario_id`),
  CONSTRAINT `expedientes_ibfk_1` FOREIGN KEY (`tramite_id`) REFERENCES `tramites` (`id`),
  CONSTRAINT `expedientes_ibfk_2` FOREIGN KEY (`usuario_id`) REFERENCES `usuarios` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `intentos_login` (
  `ip` varchar(64) NOT NULL,
  `cantidad` int NOT NULL,
  `expira` bigint NOT NULL,
  PRIMARY KEY (`ip`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `intentos_municipales` (
  `id` char(36) NOT NULL,
  `orden_id` char(36) NOT NULL,
  `resultado` varchar(20) NOT NULL,
  `referencia` varchar(100) NOT NULL,
  `creado_en` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `referencia` (`referencia`),
  KEY `orden_id` (`orden_id`),
  CONSTRAINT `intentos_municipales_ibfk_1` FOREIGN KEY (`orden_id`) REFERENCES `ordenes_municipales` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `metricas_publicas` (
  `dia` date NOT NULL,
  `seccion` varchar(40) NOT NULL,
  `evento` varchar(24) NOT NULL,
  `cantidad` bigint unsigned NOT NULL,
  PRIMARY KEY (`dia`,`seccion`,`evento`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `migraciones` (
  `version` varchar(60) NOT NULL,
  `aplicada_en` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`version`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `obligaciones` (
  `id` char(36) NOT NULL,
  `contribuyente_id` char(36) NOT NULL,
  `concepto_id` char(36) NOT NULL,
  `periodo` varchar(30) NOT NULL,
  `principal` bigint unsigned NOT NULL,
  `recargos` bigint unsigned NOT NULL DEFAULT '0',
  `descuentos` bigint unsigned NOT NULL DEFAULT '0',
  `total` bigint unsigned NOT NULL,
  `saldo` bigint unsigned NOT NULL,
  `vencimiento` date NOT NULL,
  `estado` varchar(20) NOT NULL DEFAULT 'PENDING',
  `referencia` varchar(80) NOT NULL,
  `creada_en` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `referencia` (`referencia`),
  KEY `concepto_id` (`concepto_id`),
  KEY `titular_estado` (`contribuyente_id`,`estado`),
  CONSTRAINT `obligaciones_ibfk_1` FOREIGN KEY (`contribuyente_id`) REFERENCES `contribuyentes` (`id`),
  CONSTRAINT `obligaciones_ibfk_2` FOREIGN KEY (`concepto_id`) REFERENCES `conceptos_cobro` (`id`),
  CONSTRAINT `obligaciones_chk_1` CHECK ((`saldo` <= `total`)),
  CONSTRAINT `obligaciones_chk_2` CHECK ((`total` = ((`principal` + `recargos`) - `descuentos`)))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `orden_detalles` (
  `orden_id` char(36) NOT NULL,
  `obligacion_id` char(36) NOT NULL,
  `descripcion` varchar(250) NOT NULL,
  `concepto_codigo` varchar(40) NOT NULL,
  `importe` bigint unsigned NOT NULL,
  `version_concepto` int NOT NULL,
  PRIMARY KEY (`orden_id`,`obligacion_id`),
  KEY `obligacion_id` (`obligacion_id`),
  CONSTRAINT `orden_detalles_ibfk_1` FOREIGN KEY (`orden_id`) REFERENCES `ordenes_municipales` (`id`),
  CONSTRAINT `orden_detalles_ibfk_2` FOREIGN KEY (`obligacion_id`) REFERENCES `obligaciones` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `ordenes_municipales` (
  `id` char(36) NOT NULL,
  `usuario_id` char(36) NOT NULL,
  `clave_idempotencia` char(36) NOT NULL,
  `huella` char(64) NOT NULL,
  `estado` varchar(20) NOT NULL DEFAULT 'PENDING',
  `total` bigint unsigned NOT NULL,
  `moneda` char(3) NOT NULL DEFAULT 'PEN',
  `ambiente` varchar(20) NOT NULL DEFAULT 'SIMULATION',
  `expira` bigint NOT NULL,
  `creada_en` varchar(30) NOT NULL,
  `metodo_pago` varchar(20) NOT NULL DEFAULT 'LOCAL',
  `origen_pago` varchar(30) NOT NULL DEFAULT 'SIMULATION',
  PRIMARY KEY (`id`),
  UNIQUE KEY `usuario_clave` (`usuario_id`,`clave_idempotencia`),
  KEY `estado` (`estado`,`expira`),
  CONSTRAINT `ordenes_municipales_ibfk_1` FOREIGN KEY (`usuario_id`) REFERENCES `usuarios` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `pagos_municipales` (
  `id` char(36) NOT NULL,
  `orden_id` char(36) NOT NULL,
  `intento_id` char(36) NOT NULL,
  `monto` bigint unsigned NOT NULL,
  `moneda` char(3) NOT NULL DEFAULT 'PEN',
  `estado` varchar(30) NOT NULL DEFAULT 'CONFIRMED',
  `confirmado_en` varchar(30) NOT NULL,
  `conciliado` tinyint(1) NOT NULL DEFAULT '0',
  PRIMARY KEY (`id`),
  UNIQUE KEY `orden_id` (`orden_id`),
  UNIQUE KEY `intento_id` (`intento_id`),
  CONSTRAINT `pagos_municipales_ibfk_1` FOREIGN KEY (`orden_id`) REFERENCES `ordenes_municipales` (`id`),
  CONSTRAINT `pagos_municipales_ibfk_2` FOREIGN KEY (`intento_id`) REFERENCES `intentos_municipales` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `pedido_items` (
  `pedido_id` char(36) NOT NULL,
  `producto_id` int unsigned NOT NULL,
  `cantidad` int unsigned NOT NULL,
  `precio_centimos` int unsigned NOT NULL,
  PRIMARY KEY (`pedido_id`,`producto_id`),
  KEY `producto_id` (`producto_id`),
  CONSTRAINT `pedido_items_ibfk_1` FOREIGN KEY (`pedido_id`) REFERENCES `pedidos` (`id`),
  CONSTRAINT `pedido_items_ibfk_2` FOREIGN KEY (`producto_id`) REFERENCES `productos` (`id`),
  CONSTRAINT `pedido_items_chk_1` CHECK ((`cantidad` > 0))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `pedidos` (
  `id` char(36) NOT NULL,
  `clave_idempotencia` char(36) NOT NULL,
  `huella` char(64) NOT NULL,
  `proveedor` enum('stripe','paypal') NOT NULL,
  `estado` enum('pendiente','pagado','cancelado','reembolsado') NOT NULL,
  `moneda` char(3) NOT NULL,
  `totales` json NOT NULL,
  `detalle_cifrado` json NOT NULL,
  `creado_en` varchar(30) NOT NULL,
  `pagado_en` varchar(30) DEFAULT NULL,
  `pasarela_id` varchar(255) DEFAULT NULL,
  `captura_id` varchar(255) DEFAULT NULL,
  `url_pago` text,
  `operacion` varchar(30) DEFAULT NULL,
  `lease_token` char(36) DEFAULT NULL,
  `lease_hasta` bigint DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `clave_idempotencia` (`clave_idempotencia`),
  UNIQUE KEY `referencia_pasarela` (`proveedor`,`pasarela_id`),
  KEY `estado_creacion` (`estado`,`creado_en`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `permisos` (
  `codigo` varchar(60) NOT NULL,
  PRIMARY KEY (`codigo`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `productos` (
  `id` int unsigned NOT NULL,
  `nombre` varchar(180) NOT NULL,
  `descripcion` varchar(500) NOT NULL,
  `precio_centimos` int unsigned NOT NULL,
  `stock` int unsigned NOT NULL,
  `reservado` int unsigned NOT NULL DEFAULT '0',
  PRIMARY KEY (`id`),
  CONSTRAINT `productos_chk_1` CHECK ((`reservado` <= `stock`))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `registros` (
  `tipo` enum('presupuestos','obras','contrataciones','documentos') NOT NULL,
  `id` varchar(36) NOT NULL,
  `datos` json NOT NULL,
  `publicado` tinyint(1) NOT NULL,
  `codigo` varchar(180) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci DEFAULT NULL,
  `actualizado_en` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`tipo`,`id`),
  UNIQUE KEY `codigo_contratacion` (`tipo`,`codigo`),
  KEY `consulta_publica` (`tipo`,`publicado`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `reservas_obligaciones` (
  `obligacion_id` char(36) NOT NULL,
  `orden_id` char(36) NOT NULL,
  PRIMARY KEY (`obligacion_id`),
  KEY `orden_id` (`orden_id`),
  CONSTRAINT `reservas_obligaciones_ibfk_1` FOREIGN KEY (`obligacion_id`) REFERENCES `obligaciones` (`id`),
  CONSTRAINT `reservas_obligaciones_ibfk_2` FOREIGN KEY (`orden_id`) REFERENCES `ordenes_municipales` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `revisiones_publicacion` (
  `tipo` varchar(30) NOT NULL,
  `registro_id` varchar(36) NOT NULL,
  `estado` varchar(30) NOT NULL DEFAULT 'BORRADOR',
  `creador_id` char(36) DEFAULT NULL,
  `revisor_id` char(36) DEFAULT NULL,
  `version` int NOT NULL DEFAULT '1',
  `observacion` varchar(1000) DEFAULT NULL,
  PRIMARY KEY (`tipo`,`registro_id`),
  KEY `creador_id` (`creador_id`),
  KEY `revisor_id` (`revisor_id`),
  CONSTRAINT `revisiones_publicacion_ibfk_1` FOREIGN KEY (`creador_id`) REFERENCES `usuarios` (`id`),
  CONSTRAINT `revisiones_publicacion_ibfk_2` FOREIGN KEY (`revisor_id`) REFERENCES `usuarios` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `rol_permisos` (
  `rol` varchar(40) NOT NULL,
  `permiso` varchar(60) NOT NULL,
  PRIMARY KEY (`rol`,`permiso`),
  KEY `permiso` (`permiso`),
  CONSTRAINT `rol_permisos_ibfk_1` FOREIGN KEY (`rol`) REFERENCES `roles` (`codigo`),
  CONSTRAINT `rol_permisos_ibfk_2` FOREIGN KEY (`permiso`) REFERENCES `permisos` (`codigo`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `roles` (
  `codigo` varchar(40) NOT NULL,
  `descripcion` varchar(180) NOT NULL,
  PRIMARY KEY (`codigo`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `sesiones` (
  `token_hash` char(64) NOT NULL,
  `usuario_id` char(36) NOT NULL,
  `expira` bigint NOT NULL,
  PRIMARY KEY (`token_hash`),
  KEY `usuario_id` (`usuario_id`),
  KEY `expira` (`expira`),
  CONSTRAINT `sesiones_ibfk_1` FOREIGN KEY (`usuario_id`) REFERENCES `usuarios` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `tramites` (
  `id` char(36) NOT NULL,
  `codigo` varchar(40) NOT NULL,
  `nombre` varchar(180) NOT NULL,
  `descripcion` varchar(1500) NOT NULL,
  `requisitos` json NOT NULL,
  `plazo` varchar(180) NOT NULL,
  `gratuito` tinyint(1) NOT NULL DEFAULT '1',
  `activo` tinyint(1) NOT NULL DEFAULT '1',
  `fundamento` varchar(1000) NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `codigo` (`codigo`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `usuario_roles` (
  `usuario_id` char(36) NOT NULL,
  `rol` varchar(40) NOT NULL,
  PRIMARY KEY (`usuario_id`,`rol`),
  KEY `rol` (`rol`),
  CONSTRAINT `usuario_roles_ibfk_1` FOREIGN KEY (`usuario_id`) REFERENCES `usuarios` (`id`),
  CONSTRAINT `usuario_roles_ibfk_2` FOREIGN KEY (`rol`) REFERENCES `roles` (`codigo`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `usuarios` (
  `id` char(36) NOT NULL,
  `nombre` varchar(60) NOT NULL,
  `password_hash` varchar(512) NOT NULL,
  `rol` varchar(40) NOT NULL DEFAULT 'administrador',
  `activo` tinyint(1) NOT NULL DEFAULT '1',
  `creado_en` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `nombre` (`nombre`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `versiones_concepto` (
  `id` char(36) NOT NULL,
  `concepto_id` char(36) NOT NULL,
  `version` int NOT NULL,
  `datos` json NOT NULL,
  `actor_id` char(36) NOT NULL,
  `creada_en` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `concepto_id` (`concepto_id`),
  KEY `actor_id` (`actor_id`),
  CONSTRAINT `versiones_concepto_ibfk_1` FOREIGN KEY (`concepto_id`) REFERENCES `conceptos_cobro` (`id`),
  CONSTRAINT `versiones_concepto_ibfk_2` FOREIGN KEY (`actor_id`) REFERENCES `usuarios` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `versiones_publicacion` (
  `id` char(36) NOT NULL,
  `tipo` varchar(30) NOT NULL,
  `registro_id` varchar(36) NOT NULL,
  `version` int NOT NULL,
  `datos` json NOT NULL,
  `actor_id` char(36) NOT NULL,
  `accion` varchar(40) NOT NULL,
  `creada_en` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `actor_id` (`actor_id`),
  CONSTRAINT `versiones_publicacion_ibfk_1` FOREIGN KEY (`actor_id`) REFERENCES `usuarios` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `vinculos_contribuyentes` (
  `usuario_id` char(36) NOT NULL,
  `contribuyente_id` char(36) NOT NULL,
  `verificado_por` char(36) NOT NULL,
  PRIMARY KEY (`usuario_id`,`contribuyente_id`),
  KEY `contribuyente_id` (`contribuyente_id`),
  KEY `verificado_por` (`verificado_por`),
  CONSTRAINT `vinculos_contribuyentes_ibfk_1` FOREIGN KEY (`usuario_id`) REFERENCES `usuarios` (`id`),
  CONSTRAINT `vinculos_contribuyentes_ibfk_2` FOREIGN KEY (`contribuyente_id`) REFERENCES `contribuyentes` (`id`),
  CONSTRAINT `vinculos_contribuyentes_ibfk_3` FOREIGN KEY (`verificado_por`) REFERENCES `usuarios` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

SET SESSION foreign_key_checks=@municipio_fk;
