export async function migrarMetodosPago(cx) {
  const [[done]]=await cx.execute('SELECT version FROM migraciones WHERE version=?',['005_pasarelas']);if(done)return false;
  for(const [name,sql]of[
    ['metodo_pago',"ALTER TABLE ordenes_municipales ADD COLUMN metodo_pago VARCHAR(20) NOT NULL DEFAULT 'LOCAL'"],
    ['origen_pago',"ALTER TABLE ordenes_municipales ADD COLUMN origen_pago VARCHAR(30) NOT NULL DEFAULT 'SIMULATION'"]
  ]){
    const [[column]]=await cx.execute('SELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME=? AND COLUMN_NAME=?',['ordenes_municipales',name]);if(!column)await cx.query(sql);
  }
  await cx.query(`CREATE TABLE IF NOT EXISTS checkout_municipal (
    orden_id CHAR(36) PRIMARY KEY, proveedor VARCHAR(20) NOT NULL, estado VARCHAR(20) NOT NULL DEFAULT 'CREATING',
    monto BIGINT UNSIGNED NOT NULL, moneda CHAR(3) NOT NULL, cambio_numerador BIGINT UNSIGNED NULL, cambio_denominador BIGINT UNSIGNED NULL,
    proveedor_id VARCHAR(255) NULL, transaccion_id VARCHAR(255) NULL, url_pago TEXT NULL,
    operacion VARCHAR(20) NULL, lease_token CHAR(36) NULL, lease_hasta BIGINT NULL,
    creado_en TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP, actualizado_en TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    FOREIGN KEY (orden_id) REFERENCES ordenes_municipales(id),
    UNIQUE KEY sesion_proveedor(proveedor,proveedor_id), UNIQUE KEY transaccion_proveedor(proveedor,transaccion_id),
    CHECK (proveedor IN ('STRIPE','PAYPAL')), CHECK (monto>0)
  ) ENGINE=InnoDB`);
  await cx.execute('INSERT INTO migraciones(version) VALUES(?)',['005_pasarelas']);return true;
}
