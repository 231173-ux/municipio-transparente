export const permisos = ['transparencia.leer','transparencia.editar','transparencia.publicar','conceptos.leer','conceptos.editar','conceptos.aprobar','obligaciones.leer','obligaciones.cargar','pagos.leer','pagos.devolver','pagos.conciliar','reportes.leer','auditoria.leer','cuentas.gestionar','tramites.gestionar','configuracion.gestionar'];
export const permisosPorRol = {
  administrador: permisos,
  ciudadano: [],
  gestor_transparencia: ['transparencia.leer','transparencia.editar'],
  publicador: ['transparencia.leer','transparencia.publicar','conceptos.leer','conceptos.aprobar'],
  operador_rentas: ['conceptos.leer','conceptos.editar','obligaciones.leer','obligaciones.cargar','reportes.leer'],
  tesoreria: ['pagos.leer','pagos.devolver','pagos.conciliar','reportes.leer'],
  operador_tramites: ['tramites.gestionar'],
};
