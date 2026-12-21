import { ApiError } from '../middleware/errors.js';
import { texto } from './municipalMappers.js';

// Formato normalizado sin decimales ni conversiones dependientes del navegador.
export function parseStatement(input) {
  const lines = texto(input, 32000).trim().split(/\r?\n/);
  const header = lines.shift().toLowerCase();
  const base = 'pasarela;referencia;moneda;centimos';
  const extended = header === base + ';comision;devolucion;neto';
  if ((!extended && header !== base) || !lines.length || lines.length>100)
    throw new ApiError(400,'Se necesita la cabecera indicada y entre 1 y 100 operaciones.');
  const seen=new Set();
  return lines.map((line,index)=>{
    const parts=line.split(';').map(value=>value.trim());
    const [provider,reference,currency,amount,fee,refund,net]=parts;
    if(parts.length!==(extended ? 7 : 4) || !['STRIPE','PAYPAL'].includes(provider) || !/^[a-zA-Z0-9_-]{1,255}$/.test(reference)
        || !['PEN','USD'].includes(currency) || !/^[1-9]\d{0,7}$/.test(amount))
      throw new ApiError(400,'Revisa la fila '+(index+2)+' del extracto.');
    const key=provider+':'+reference;
    if(seen.has(key)) throw new ApiError(400,'Referencia duplicada en la fila '+(index+2)+'.');
    seen.add(key);
    const entry = {provider,reference,currency,amount:Number(amount),line:index+2};
    if (!extended) return entry;
    if (![fee,refund].every(value=>/^(0|[1-9]\d{0,7})$/.test(value)) ||
        !/^(0|-?[1-9]\d{0,7})$/.test(net) || Number(refund)>entry.amount || Number(fee)>entry.amount)
      throw new ApiError(400,'Importes de liquidación no válidos en la fila '+entry.line+'.');
    return {...entry,fee:Number(fee),refund:Number(refund),net:Number(net)};
  });
}

export function compareStatement(entries, payments) {
  const index=new Map(payments.map(p=>[p.proveedor+':'+p.transaccion_id,p]));
  return entries.map(entry=>{
    const p=index.get(entry.provider+':'+entry.reference);
    let result='Coincide';
    if(!p) result='Sin pago asociado';
    else if(entry.net!==undefined && entry.amount-entry.fee-entry.refund!==entry.net) result='El neto no cuadra';
    else if(entry.refund>0) result='Devolución pendiente de validación externa';
    else if(p.estado!=='CONFIRMED') result='Pago sin vigencia';
    else if(p.moneda!==entry.currency || Number(p.monto)!==entry.amount) result='Importe o moneda diferente';
    else if(p.conciliado) result='Ya conciliado';
    return {line:entry.line,result,paymentId:p?.id,pen:result==='Coincide'?Number(p.pen):0};
  });
}

// La moneda de la liquidación puede diferir del saldo tributario en soles.
export function statementTotals(entries) {
  const totals=new Map();
  for (const {provider,currency,amount,fee,refund,net} of entries) {
    const key=provider+':'+currency;
    const row=totals.get(key) || {provider,currency,gross:0,fee:null,refund:null,net:null};
    row.gross+=amount;
    if(net!==undefined) {
      row.fee=(row.fee ?? 0)+fee;
      row.refund=(row.refund ?? 0)+refund;
      row.net=(row.net ?? 0)+net;
    }
    totals.set(key,row);
  }
  return [...totals.values()];
}
