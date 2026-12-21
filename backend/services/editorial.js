import { randomUUID } from 'node:crypto';
import { transaccion, leerJson } from '../database/connection.js';
import { ApiError } from '../middleware/errors.js';

export async function registrarEditorial(cx, { tipo, id, datos, actor, accion, estado = 'BORRADOR' }) {
  const [[anterior]] = await cx.execute('SELECT * FROM revisiones_publicacion WHERE tipo=? AND registro_id=? FOR UPDATE', [tipo, String(id)]);
  const version = (anterior?.version || 0) + 1;
  await cx.execute('INSERT INTO revisiones_publicacion (tipo,registro_id,estado,creador_id,version) VALUES (?,?,?,?,?) ON DUPLICATE KEY UPDATE estado=?,creador_id=?,revisor_id=NULL,version=?,observacion=NULL', [tipo, String(id), estado, actor.id, version, estado, actor.id, version]);
  await cx.execute('INSERT INTO versiones_publicacion (id,tipo,registro_id,version,datos,actor_id,accion) VALUES (?,?,?,?,?,?,?)', [randomUUID(), tipo, String(id), version, JSON.stringify(datos), actor.id, accion]);
  await cx.execute('INSERT INTO auditoria (id,actor_id,accion,recurso,recurso_id,resumen,request_id) VALUES (?,?,?,?,?,?,?)', [randomUUID(), actor.id, accion, tipo, String(id), JSON.stringify({ estado, version }), actor.requestId || null]);
}
export function crearEditorial(pool) {
  return {
    async solicitar(tipo, id, actor) {
      return transaccion(pool, async cx => {
        const [[registro]] = await cx.execute('SELECT r.id,r.datos,v.estado,v.creador_id,v.version FROM registros r JOIN revisiones_publicacion v ON v.tipo=r.tipo AND v.registro_id=r.id WHERE r.tipo=? AND r.id=? FOR UPDATE', [tipo, String(id)]);
        if (!registro) throw new ApiError(404, 'Registro no encontrado.');
        if (registro.estado !== 'BORRADOR') throw new ApiError(409, 'Solo un borrador puede enviarse a revisión.');
        await cx.execute('UPDATE revisiones_publicacion SET estado=? WHERE tipo=? AND registro_id=?', ['EN_REVISION', tipo, String(id)]);
        await cx.execute('INSERT INTO auditoria (id,actor_id,accion,recurso,recurso_id,resumen,request_id) VALUES (?,?,?,?,?,?,?)', [randomUUID(), actor.id, 'PUBLICACION_ENVIADA', tipo, String(id), JSON.stringify({ estado: 'EN_REVISION' }), actor.requestId || null]);
        return { ...leerJson(registro.datos), publicado: false, estadoEditorial: 'EN_REVISION', creadorId: registro.creador_id, version: registro.version };
      });
    },
    async publicar(tipo, id, publicado, actor) {
      return transaccion(pool, async cx => {
        const [[r]] = await cx.execute('SELECT r.datos,v.estado,v.creador_id FROM registros r JOIN revisiones_publicacion v ON v.tipo=r.tipo AND v.registro_id=r.id WHERE r.tipo=? AND r.id=? FOR UPDATE', [tipo, String(id)]);
        if (!r) throw new ApiError(404, 'Registro no encontrado.');
        if (publicado && (r.estado !== 'EN_REVISION' || r.creador_id === actor.id)) throw new ApiError(409, 'Se requiere una versión en revisión y un aprobador distinto del creador.');
        const datos = { ...leerJson(r.datos), publicado };
        await cx.execute('UPDATE registros SET datos=?,publicado=? WHERE tipo=? AND id=?', [JSON.stringify(datos), publicado, tipo, String(id)]);
        const estado = publicado ? 'PUBLICADO' : 'BORRADOR';
        await cx.execute('UPDATE revisiones_publicacion SET estado=?,revisor_id=?,creador_id=IF(?,creador_id,?) WHERE tipo=? AND registro_id=?', [estado, publicado ? actor.id : null, publicado, actor.id, tipo, String(id)]);
        await cx.execute('INSERT INTO auditoria (id,actor_id,accion,recurso,recurso_id,resumen,request_id) VALUES (?,?,?,?,?,?,?)', [randomUUID(), actor.id, publicado ? 'PUBLICACION_APROBADA' : 'PUBLICACION_RETIRADA', tipo, String(id), JSON.stringify({ estado }), actor.requestId || null]);
        return { ...datos, estadoEditorial: estado, creadorId: publicado ? r.creador_id : actor.id };
      });
    },
  };
}
