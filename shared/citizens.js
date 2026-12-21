export const esCuentaCiudadana = account => Boolean(account && Array.isArray(account.roles) && account.roles.length && account.roles.every(role=>role==='ciudadano'));
export function nombreCiudadano(account) {
  if(account?.displayName?.trim())return account.displayName.trim();
  const username=account?.username||account?.usuario||'';
  const neighbor=/^vecino([12])$/i.exec(username);
  return neighbor?`Vecino ${neighbor[1]}`:username;
}
