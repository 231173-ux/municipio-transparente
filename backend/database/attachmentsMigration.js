export async function migrarAdjuntos(cx) {
  const [[hecha]] = await cx.execute('SELECT version FROM migraciones WHERE version=?', ['004_adjuntos']);
  if (hecha) return false;
  // MySQL confirma DDL implícitamente: el CREATE es repetible si falla el marcador.
  await cx.query(`CREATE TABLE IF NOT EXISTS expediente_archivos (
    id CHAR(36) PRIMARY KEY,
    expediente_id CHAR(36) NOT NULL,
    uploader_id CHAR(36) NOT NULL,
    nombre VARCHAR(180) NOT NULL,
    mime VARCHAR(30) NOT NULL,
    tamano INT UNSIGNED NOT NULL,
    sha256 CHAR(64) NOT NULL,
    storage_key CHAR(36) NOT NULL UNIQUE,
    creado_en DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    FOREIGN KEY (expediente_id) REFERENCES expedientes(id),
    FOREIGN KEY (uploader_id) REFERENCES usuarios(id),
    INDEX expediente_fecha (expediente_id, creado_en, id),
    CHECK (tamano > 0 AND tamano <= 5242880),
    CHECK (mime IN ('application/pdf', 'image/png', 'image/jpeg'))
  ) ENGINE=InnoDB`);
  await cx.execute('INSERT IGNORE INTO migraciones (version) VALUES (?)', ['004_adjuntos']);
  return true;
}
