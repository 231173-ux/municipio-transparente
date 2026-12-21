-- Consultas de lectura para la conexión Local instance MySQL80.
-- Las claves de conexión se conservan en .env; no se incluyen en este archivo.
USE transparencia_municipal;
SHOW TABLES;

SELECT tipo, COUNT(*) AS registros, SUM(publicado) AS publicados
FROM registros GROUP BY tipo;

-- MVP municipal: no seleccionar hashes de contraseñas, tokens ni contactos cifrados.
SELECT codigo, nombre, tipo, estado, version, vigente_desde, vigente_hasta, fundamento
FROM conceptos_cobro ORDER BY codigo;

SELECT o.id, t.referencia, c.codigo, o.periodo, o.principal, o.recargos,
       o.descuentos, o.total, o.saldo, o.estado, o.vencimiento
FROM obligaciones o JOIN contribuyentes t ON t.id=o.contribuyente_id
JOIN conceptos_cobro c ON c.id=o.concepto_id ORDER BY t.referencia,o.periodo;

SELECT id, estado, total, moneda, ambiente, creada_en, expira
FROM ordenes_municipales ORDER BY creada_en DESC;

SELECT id, orden_id, monto, moneda, estado, confirmado_en, conciliado
FROM pagos_municipales ORDER BY confirmado_en DESC;

SELECT id, ambiente, monto, motivo, creada_en
FROM conciliaciones ORDER BY creada_en DESC;

SELECT e.numero, t.codigo, e.estado, e.creado_en
FROM expedientes e JOIN tramites t ON t.id=e.tramite_id ORDER BY e.creado_en DESC;

SELECT tipo,registro_id,estado,version FROM revisiones_publicacion;
SELECT accion,recurso,recurso_id,motivo,request_id,creada_en
FROM auditoria ORDER BY creada_en DESC LIMIT 100;

-- Legado de los labs: se conserva para consulta; la tienda ya no está activa.

SELECT id, nombre, precio_centimos, stock, reservado,
       stock-reservado AS disponible
FROM productos ORDER BY id;

SELECT id, proveedor, estado, moneda,
       JSON_EXTRACT(totales, '$.total') AS total_centimos,
       creado_en, pagado_en
FROM pedidos ORDER BY creado_en DESC;

SELECT pedido_id, producto_id, cantidad, precio_centimos
FROM pedido_items ORDER BY pedido_id, producto_id;

SELECT id, pedido_id, tipo, recibido_en
FROM eventos_pago ORDER BY recibido_en DESC;

SELECT id, nombre, rol, activo FROM usuarios;
SELECT u.nombre, s.expira FROM sesiones s
JOIN usuarios u ON u.id=s.usuario_id;

SELECT registro_id, nombre, mime, OCTET_LENGTH(contenido) AS bytes
FROM archivos;
