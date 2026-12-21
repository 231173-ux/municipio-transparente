export const puede = (sesion, permiso) => Boolean(sesion && (!Array.isArray(sesion.permisos) || sesion.permisos.includes(permiso)));
export const esPersonal = sesion => Boolean(sesion && (!Array.isArray(sesion.roles) || sesion.roles.some(rol => rol !== 'ciudadano')));
export const destinoSesion = sesion => esPersonal(sesion) ? '/admin' : '/mi-cuenta';
