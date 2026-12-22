import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseEnv } from 'node:util';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { configureRailway } from '../railwayConfig.js';
import { mysqlOptions } from '../database/connection.js';

test('Conexión privada de Railway y compatibilidad con MySQL local',()=>{
  for (const key of ['MYSQL_URL','DATABASE_URL']) {
    const conf=mysqlOptions({[key]:'mysql://sample:a%40b%23c@mysql.railway.internal:3307/base',DB_HOST:'127.0.0.1'});
    assert.equal(conf.host,'mysql.railway.internal');
    assert.equal(conf.port,3307);
    assert.equal(conf.password,'a@b#c');
    assert.equal(conf.database,'base');
    assert.equal(conf.multipleStatements,false);
  }
  const options=mysqlOptions({MYSQLHOST:'db',MYSQLUSER:'app',MYSQLPASSWORD:'value',MYSQLDATABASE:'portal',DB_SSL:'true'});
  assert.equal(options.user,'app');
  assert.equal(options.ssl.rejectUnauthorized,true);
  assert.equal(mysqlOptions({DB_NAME:'portal',DB_USER:'local'}).host,'127.0.0.1');
  assert.throws(()=>mysqlOptions({MYSQL_URL:'postgres://host/db'}),/mysql:/);
});

test('El generador conserva secretos y Railway exige claves, HTTPS, volumen y segundo factor',()=>{
  const cwd=mkdtempSync(join(tmpdir(),'portal-config-'));
  try {
    const script=fileURLToPath(new URL('../../tools/generate-railway-env.mjs',import.meta.url));
    const run=()=>execFileSync(process.execPath,[script],{cwd,encoding:'utf8'});
    const initial=run();
    const read=()=>readFileSync(join(cwd,'.env.railway'),'utf8');
    const source=read();
    const env=parseEnv(source);
    assert.ok(!initial.includes(env.ADMIN_PASSWORD));
    run();
    assert.equal(read(),source);
    configureRailway(env,'migrate');
    env.RAILWAY_SERVICE_ID='service';
    env.FRONTEND_URL='https://app.example';
    env.STORAGE_PATH=join(cwd,'data','adjuntos');
    assert.throws(()=>configureRailway(env,'start'),/volumen/);
    env.RAILWAY_VOLUME_MOUNT_PATH=join(cwd,'data');
    for(const patch of [{ADMIN_PASSWORD:''},{ADMIN_TOTP_SECRET:'',STAFF_TOTP_SECRETS:'{}'},
      {RECEIPT_PRIVATE_KEY_BASE64:'invalid'},{DATA_ENCRYPTION_KEY:'invalid'},{PAYMENT_MODE:'LIVE'},
      {FRONTEND_URL:'http://app.example'},{STORAGE_PATH:cwd},{SEED_LAB:'true'}]){
      assert.throws(()=>configureRailway({...env,...patch},'start'));
    }
    configureRailway(env,'start');
    assert.equal(env.NODE_ENV,'production');
    assert.equal(env.SERVE_FRONTEND,'true');
    assert.equal(env.REQUIRE_STAFF_MFA,'true');
    assert.equal(env.PAYMENT_MODE,'SIMULATION');
    assert.equal(env.MUNICIPAL_SANDBOX_PAYMENTS,'false');
    const sandbox={...env,MUNICIPAL_SANDBOX_PAYMENTS:'true',STRIPE_SECRET_KEY:'sk_test_example',
      PAYPAL_CLIENT_ID:'example',PAYPAL_CLIENT_SECRET:'example',PAYPAL_BASE_URL:'https://api-m.sandbox.paypal.com'};
    configureRailway(sandbox,'start');
    assert.equal(sandbox.MUNICIPAL_SANDBOX_PAYMENTS,'true');
    assert.throws(()=>configureRailway({...sandbox,STRIPE_SECRET_KEY:'sk_live_invalid'},'start'));
    assert.throws(()=>configureRailway({...sandbox,PAYPAL_BASE_URL:'https://api-m.paypal.com'},'start'));
  } finally {rmSync(cwd,{recursive:true,force:true});}
});
