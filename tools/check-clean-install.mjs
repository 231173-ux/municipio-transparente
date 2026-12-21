import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import mysql from 'mysql2/promise';
import { migrarBase } from '../backend/database/migrate.js';
import { crearServicioMunicipal } from '../backend/services/municipalService.js';

// Se invoca exclusivamente desde el servidor desechable del ensayo de recuperación.
export async function checkCleanInstall(port, password) {
  const pool = mysql.createPool({host:'127.0.0.1',port,user:'root',password,database:'fresh',connectionLimit:1});
  const previous = {...process.env};
  try {
    process.env.SEED_LAB = 'false';
    process.env.ADMIN_USER = 'responsable.inicial';
    process.env.ADMIN_PASSWORD = randomBytes(32).toString('hex')+'Aa!';
    await migrarBase(pool);
    await migrarBase(pool);
    const [[staff]] = await pool.query('SELECT COUNT(*) AS cantidad,MIN(id) AS id FROM usuarios');
    assert.equal(staff.cantidad,1);
    for (const table of ['registros','productos','conceptos_cobro','obligaciones','pagos_municipales','tramites']) {
      const [[row]] = await pool.query('SELECT COUNT(*) AS cantidad FROM '+table);
      assert.equal(row.cantidad,0,table);
    }
    console.log('Migración repetida sin datos de clase. Solo un responsable.');
    const entries = Array.from({length:100},()=>[randomUUID(),staff.id,randomUUID(),'0'.repeat(64),100,Date.now()+60000,new Date().toISOString()]);
    await pool.query('INSERT INTO ordenes_municipales (id,usuario_id,clave_idempotencia,huella,total,expira,creada_en) VALUES ?', [entries]);
    let reads = 0;
    const service = crearServicioMunicipal({async getConnection(){
      const db = await pool.getConnection();
      return {
        query: db.query.bind(db), beginTransaction: db.beginTransaction.bind(db),
        commit: db.commit.bind(db), rollback: db.rollback.bind(db), release: db.release.bind(db),
        execute(...args){reads++;return db.execute(...args);}
      };
    }});
    for (const size of [1,20,100]) {
      const samples = [];
      for (let i=0;i<21;i++) {
        reads = 0;
        const start = performance.now();
        const page = await service.ordenes({permisos:['pagos.leer']},{limit:String(size)},true);
        if (i) samples.push(performance.now()-start);
        assert.equal(page.items.length,size);
        assert.equal(reads,3);
      }
      console.log('Órdenes:',size,'consultas:',reads,'p95 ms:',samples.sort((a,b)=>a-b)[18].toFixed(2));
    }
  } finally {
    for (const key of ['SEED_LAB','ADMIN_USER','ADMIN_PASSWORD']) {
      if(previous[key]===undefined) delete process.env[key];
      else process.env[key]=previous[key];
    }
    await pool.end();
  }
}
