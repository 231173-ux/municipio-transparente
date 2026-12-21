import { useState } from "react";
import { usePortal } from "../../context/PortalContext";
import { coincideBusqueda, tituloRegistro } from "../../utils/formatters";
import EncabezadoPagina from "../../components/EncabezadoPagina";
import StatusBadge from "../../components/StatusBadge";
import EmptyState from "../../components/EmptyState";
import Modal from "../../components/Modal";
import RecordForm from "../../components/RecordForm";
import Icon from "../../components/Icon";
import { puede } from '../../utils/access';
export default function AdminModule({
  modulo
}) {
  const {
    datos,
    guardar,
    cambiarPublicacion,
    eliminar, sesion, solicitarRevision
  } = usePortal();
  const editorial = Array.isArray(sesion?.permisos);
  const editar = puede(sesion, 'transparencia.editar');
  const publicar = puede(sesion, 'transparencia.publicar');
  const [consulta, setConsulta] = useState("");
  const [estado, setEstado] = useState("");
  const [edicion, setEdicion] = useState(null);
  const [borrado, setBorrado] = useState(null);
  const [mensaje, setMensaje] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState("");
  async function ejecutar(operacion, alCompletar) {
    if (ocupado) return;
    setOcupado(true);
    setError("");
    setMensaje("");
    try {
      await operacion();
      alCompletar();
    } catch (problema) {
      setError(problema.message);
    } finally {
      setOcupado(false);
    }
  }
  const registros = datos[modulo.clave].filter(item => coincideBusqueda(item, consulta) && (!estado || String(item.publicado) === estado));
  return <>
    <EncabezadoPagina area="Administración" titulo={`Gestionar ${modulo.nombre.toLowerCase()}`} descripcion="Crea, edita y administra qué registros pueden consultar los ciudadanos.">
      {editar && <button className="button button-primary" disabled={ocupado} onClick={() => {
        setEdicion({
          nuevo: true
        });
        setMensaje("");
        setError("");
      }}><Icon name="plus" />Nuevo registro</button>}
    </EncabezadoPagina>
    <div className="search-filters global-filters">
      <div className="filter-query">
        <label htmlFor="admin-search">Buscar registro</label>
        <input id="admin-search" type="search" value={consulta} onChange={event => setConsulta(event.target.value)} placeholder="Título, categoría o descripción…" />
      </div>
      <div>
        <label htmlFor="admin-state">Publicación</label>
        <select id="admin-state" value={estado} onChange={event => setEstado(event.target.value)}>
          <option value="">Todos</option>
          <option value="true">Publicado</option>
          <option value="false">Borrador</option>
        </select>
      </div>
      <button className="button button-outline" onClick={() => {
        setConsulta("");
        setEstado("");
      }}>Limpiar filtros</button>
    </div>
    <div role="status" className={mensaje ? "success-message" : ""}>{mensaje}</div>
    {error && !borrado && <p className="error-message" role="alert">{error}</p>}
    <p className="result-count">{registros.length} registros</p>
    {!registros.length ? <EmptyState onReset={() => {
      setConsulta("");
      setEstado("");
    }} /> : <div className="admin-records">{registros.map(item => <article className="admin-record" key={item.id}>
        <div>
          <span className="muted">{item.anio} · {item.categoria}</span>
          <h2>{tituloRegistro(item)}</h2>
          <StatusBadge estado={item.estadoEditorial?.replaceAll('_', ' ') || (item.publicado ? "Publicado" : "Borrador")} />
        </div>
        <div className="record-actions">
          {editar && <button className="button button-outline" disabled={ocupado} onClick={() => {
            setEdicion({
              registro: item
            });
            setMensaje("");
            setError("");
          }} aria-label={`Editar ${tituloRegistro(item)}`}>Editar</button>}
          {editorial && editar && !item.publicado && item.estadoEditorial !== 'EN_REVISION' && <button className="button button-outline" disabled={ocupado} onClick={() => ejecutar(() => solicitarRevision(modulo.clave, item.id), () => setMensaje('Registro enviado a revisión. Debe aprobarlo otra persona.'))}>Enviar a revisión</button>}
          {((item.publicado && editar) || (!item.publicado && publicar && (!editorial || (item.estadoEditorial === 'EN_REVISION' && item.creadorId !== sesion.id)))) && <button className="button button-outline" disabled={ocupado} onClick={() => ejecutar(
            () => cambiarPublicacion(modulo.clave, item.id),
            () => setMensaje(item.publicado ? "Registro retirado de la vista pública. Ahora es un borrador." : "Registro publicado. Ya está visible en el portal ciudadano.")
          )}>{item.publicado ? "Retirar" : "Publicar"}</button>}
          {editar && <button className="button button-danger" disabled={ocupado} onClick={() => { setBorrado(item); setError(""); }} aria-label={`${editorial ? 'Archivar' : 'Eliminar'} ${tituloRegistro(item)}`}>{editorial ? 'Archivar' : 'Eliminar'}</button>}
        </div>
      </article>)}</div>}
    {edicion && <Modal titulo={`${edicion.nuevo ? "Nuevo registro" : "Editar registro"} · ${modulo.nombre}`} ocupado={ocupado} onClose={() => setEdicion(null)}>
      <RecordForm editorial={editorial} modulo={modulo} registro={edicion.registro} ocupado={ocupado} onCancel={() => setEdicion(null)} onSave={async registro => {
        setOcupado(true);
        try {
          await guardar(modulo.clave, registro);
          setEdicion(null);
          setMensaje(`Registro guardado como ${registro.publicado ? "publicado" : "borrador"}.`);
        } finally {
          setOcupado(false);
        }
      }} />
    </Modal>}
    {borrado && <Modal titulo={editorial ? 'Archivar registro' : 'Eliminar registro'} compact ocupado={ocupado} onClose={() => setBorrado(null)}>
      <p>Se retirará <strong>{tituloRegistro(borrado)}</strong> del listado y de la vista pública si estaba publicado.</p>
      <p className="muted">{editorial ? 'El archivo y el historial se conservarán para auditoría.' : 'Confirma que deseas eliminar este registro.'}</p>
      {error && <p className="error-message" role="alert">{error}</p>}
      <div className="form-actions">
        <button className="button button-outline" disabled={ocupado} onClick={() => setBorrado(null)}>Cancelar</button>
        <button className="button button-danger" disabled={ocupado} onClick={() => ejecutar(() => eliminar(modulo.clave, borrado.id), () => {
          setBorrado(null);
          setMensaje(editorial ? 'Registro archivado. Se conserva su historial.' : 'Registro eliminado correctamente.');
        })}>{ocupado ? "Procesando…" : editorial ? 'Confirmar archivo' : 'Confirmar eliminación'}</button>
      </div>
    </Modal>}
  </>;
}
