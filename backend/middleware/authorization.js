import { ApiError } from './errors.js';

export async function accesoUsuario(cx, id, principal) {
  const [roles] = await cx.execute('SELECT DISTINCT r.codigo FROM roles r LEFT JOIN usuario_roles ur ON ur.rol=r.codigo AND ur.usuario_id=? WHERE ur.usuario_id=? OR r.codigo=?', [id, id, principal]);
  const [permisos] = await cx.execute('SELECT DISTINCT rp.permiso FROM rol_permisos rp LEFT JOIN usuario_roles ur ON ur.rol=rp.rol AND ur.usuario_id=? WHERE ur.usuario_id=? OR rp.rol=?', [id, id, principal]);
  return { roles: roles.map(r => r.codigo), permisos: permisos.map(p => p.permiso) };
}
export const exigirPermiso = permiso => (req, res, next) => {
  if (!req.admin?.permisos?.includes(permiso)) return next(new ApiError(403, 'Tu cuenta no tiene permiso para esta operación.'));
  next();
};
export function controlTransparencia(req, res, next) {
  const permiso = ['GET', 'HEAD'].includes(req.method) ? 'transparencia.leer'
    : req.method === 'PATCH' && req.path.endsWith('/publicacion') && req.body?.publicado === true ? 'transparencia.publicar' : 'transparencia.editar';
  return exigirPermiso(permiso)(req, res, next);
}
