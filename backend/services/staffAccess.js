// Solo para operaciones internas. El cliente de administración recibe estados, nunca claves.
export function factorSettings(name,env=process.env) {
  let map;
  try { map=JSON.parse(env.STAFF_TOTP_SECRETS || '{}'); }
  catch { throw Error('Formato no válido de STAFF_TOTP_SECRETS.'); }
  if(!map || Array.isArray(map) || typeof map!=='object') throw Error('Se requiere un mapa de usuarios para el autenticador.');
  const present=Object.hasOwn(map,name);
  const secret=present ? map[name] : null;
  const required=present || env.NODE_ENV==='production' || env.REQUIRE_STAFF_MFA==='true';
  if (!present) return {required,status:'PENDING'};
  if (typeof secret!=='string' || !/^[A-Z2-7]{32,}$/.test(secret) || ![0,2,4,5,7].includes(secret.length%8))
    return {required,status:'INVALID'};
  if (Object.values(map).filter(value=>value===secret).length!==1) return {required,status:'SHARED'};
  return {required,status:'CONFIGURED',secret};
}

export const trainingName=name=>/^(vecino[12]|publicador|gestor|rentas|tesoreria|tramites)$/i.test(name);
