// Historial inicial académico. No llama a Stripe ni PayPal ni fabrica capturas externas.
import {createHash,randomUUID} from 'node:crypto';
import {crearPool,transaccion} from '../backend/database/connection.js';
import {crearServicioMunicipal} from '../backend/services/municipalService.js';
import {accesoUsuario} from '../backend/middleware/authorization.js';
const pool=crearPool();let lock;
if(process.env.NODE_ENV==='production'||process.env.PAYMENT_MODE!=='SIMULATION')throw new Error('El historial académico solo se carga en SIMULATION fuera de producción.');
function keyFor(value){const h=createHash('sha256').update(`municipio:historial:${value}`).digest('hex');return `${h.slice(0,8)}-${h.slice(8,12)}-4${h.slice(13,16)}-8${h.slice(17,20)}-${h.slice(20,32)}`;}
try{
  lock=await pool.getConnection();const[[mutex]]=await lock.execute('SELECT GET_LOCK(?,30) AS ok',['municipio:historial:vecinos']);if(mutex.ok!==1)throw new Error('Otra carga de historial está en curso.');
  for(const [index,username]of['vecino1','vecino2'].entries()){
    const [[user]]=await pool.execute('SELECT id,nombre,rol FROM usuarios WHERE nombre=? AND activo=TRUE',[username]);if(!user)throw new Error(`No existe la cuenta ${username}.`);
    const actor={id:user.id,usuario:user.nombre,...await accesoUsuario(pool,user.id,user.rol)};
    if(actor.roles.some(role=>role!=='ciudadano'))throw new Error('El historial requiere cuentas exclusivamente ciudadanas.');
    const[[taxpayer]]=await pool.execute('SELECT c.id FROM contribuyentes c JOIN vinculos_contribuyentes v ON v.contribuyente_id=c.id WHERE v.usuario_id=? AND c.referencia=?',[user.id,`FICTICIO-${index?'B':'A'}`]);if(!taxpayer)throw new Error(`Verifica el contribuyente de ${username}.`);
    for(const plan of[
      {code:'PREDIAL',method:'STRIPE',period:'2026-III',amount:index?26500:24000,date:'2026-10-05T15:00:00.000Z'},
      {code:'ARBITRIOS',method:'PAYPAL',period:'2026-09',amount:index?11500:10500,date:'2026-10-10T16:30:00.000Z'}
    ]){
      const reference=`HIST-${username.toUpperCase()}-${plan.code}-${plan.period}`;
      const[[concept]]=await pool.execute("SELECT id FROM conceptos_cobro WHERE codigo=? AND ambiente='SIMULATION'",[plan.code]);if(!concept)throw new Error('Falta el concepto del historial.');
      const debt=await transaccion(pool,async db=>{
        const[[old]]=await db.execute('SELECT * FROM obligaciones WHERE referencia=? FOR UPDATE',[reference]);
        if(old){if(old.contribuyente_id!==taxpayer.id||old.concepto_id!==concept.id||Number(old.total)!==plan.amount)throw new Error('El historial existente fue modificado: se conserva y requiere revisión.');return old.id;}
        const id=randomUUID();await db.execute('INSERT INTO obligaciones(id,contribuyente_id,concepto_id,periodo,principal,total,saldo,vencimiento,referencia,creada_en)VALUES(?,?,?,?,?,?,?,?,?,?)',[id,taxpayer.id,concept.id,plan.period,plan.amount,plan.amount,plan.amount,plan.date.slice(0,10),reference,plan.date.slice(0,19).replace('T',' ')]);return id;
      });
      const service=crearServicioMunicipal(pool,{modo:'SIMULATION',reloj:()=>Date.parse(plan.date)});
      const order=await service.crearOrden(actor,keyFor(reference),{obligationIds:[debt],paymentChannel:'DEMO',paymentMethod:plan.method},{source:'ACADEMIC_SEED'});
      if(order.status==='PAID')continue;
      await service.simular(actor,order.id,{outcome:'SUCCESS'});
    }
  }
  console.log('Historial inicial conservado/cargado: Vecino 1 y Vecino 2, predial y arbitrios, con tarjeta/Stripe y PayPal. Origen ACADEMIC_SEED; sin cobros externos.');
}finally{
  if(lock){await lock.execute('SELECT RELEASE_LOCK(?)',['municipio:historial:vecinos']);lock.release();}await pool.end();
}
