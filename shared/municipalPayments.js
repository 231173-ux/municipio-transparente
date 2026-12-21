export const paymentMethods={LOCAL:'Registro local',STRIPE:'Tarjeta · Stripe',PAYPAL:'PayPal'};
export function exchangeRate(value) {
  if(typeof value!=='string'||!/^\d{1,4}(?:\.\d{1,6})?$/.test(value))throw new Error('Configura PAYPAL_PEN_PER_USD como tasa decimal positiva.');
  const [whole,decimal='']=value.split('.'),denominator=10**decimal.length,numerator=Number(whole)*denominator+Number(decimal);
  if(!numerator)throw new Error('La tasa de conversión debe ser mayor que cero.');
  return {numerator,denominator,label:value};
}
export function paypalPreview(total, rate) {
  if (!total || !rate) return '';
  try {
    return 'USD ' + (convertPenToUsd(total, exchangeRate(rate)) / 100).toFixed(2);
  } catch {
    return '';
  }
}

export function convertPenToUsd(cents,rate) {
  if(!Number.isSafeInteger(cents)||cents<=0)throw new Error('Importe no válido.');
  const numerator=BigInt(cents)*BigInt(rate.denominator),denominator=BigInt(rate.numerator);
  const result=Number((numerator+denominator/2n)/denominator);
  if(!Number.isSafeInteger(result)||result<1)throw new Error('El importe convertido no es válido.');
  return result;
}
