export const canPayObligation = item => Boolean(item && Number.isSafeInteger(item.balance) && item.balance > 0 && ['PENDING','OVERDUE','PARTIAL'].includes(item.status));
export function addObligation(items, item) {
  if (!canPayObligation(item)) throw new Error('Esta obligación no tiene saldo disponible para pagar.');
  if (items.some(value => value.id === item.id)) return items;
  if (items.length >= 50) throw new Error('Puedes incluir hasta 50 obligaciones en un pago.');
  if (items.some(value => value.taxpayerId !== item.taxpayerId)) throw new Error('La cesta debe corresponder a un solo contribuyente. Vacíala antes de cambiar de titular.');
  return [...items, item];
}
export const basketTotal = items => items.reduce((total, item) => total + item.balance, 0);
export const sameObligations = (items, order) => items.length === order.items?.length && items.every(item => order.items.some(value => value.obligationId === item.id));
