// Ejecutar después de 002_municipal. El DDL se puede reintentar tras un fallo parcial.
export async function migrarCuentas(cx) {
  const [[aplicada]] = await cx.execute('SELECT version FROM migraciones WHERE version=?', ['003_cuentas']);
  if (aplicada) return false;
  await cx.query(`CREATE TABLE IF NOT EXISTS cuenta_perfiles (
    usuario_id CHAR(36) PRIMARY KEY, datos_cifrados JSON NOT NULL,
    actualizado_en TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    FOREIGN KEY (usuario_id) REFERENCES usuarios(id)
  ) ENGINE=InnoDB`);
  await cx.query(`CREATE TABLE IF NOT EXISTS cuenta_intentos_clave (
    usuario_id CHAR(36) PRIMARY KEY, cantidad INT UNSIGNED NOT NULL, expira BIGINT NOT NULL,
    FOREIGN KEY (usuario_id) REFERENCES usuarios(id)
  ) ENGINE=InnoDB`);
  // No se modifican cuentas, contraseñas, roles ni vínculos preexistentes.
  await cx.execute('INSERT IGNORE INTO migraciones (version) VALUES (?)', ['003_cuentas']);
  return true;
}
