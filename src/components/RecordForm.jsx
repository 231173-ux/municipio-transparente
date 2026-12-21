import { useState } from "react";
import { camposModulo, validarRegistro, valoresIniciales } from "../../shared/records.js";
import { tiposArchivo, MAX_FILE_BYTES } from "../../shared/files.js";
import useObjectUrl from "../hooks/useObjectUrl";
import FilePreview from "./FilePreview";
const nombresVisuales = {
  road: "Vías e infraestructura",
  park: "Parques y espacios públicos",
  water: "Agua y saneamiento",
  building: "Equipamiento urbano"
};
export default function RecordForm({
  modulo,
  registro,
  onSave,
  onCancel,
  ocupado = false,
  editorial = false
}) {
  const [valores, setValores] = useState(() => valoresIniciales(modulo.clave, registro));
  const [error, setError] = useState("");
  const [errorArchivo, setErrorArchivo] = useState("");
  const temporal = useObjectUrl(valores.archivo);
  function actualizar(nombre, valor) {
    setValores(actuales => ({
      ...actuales,
      [nombre]: valor
    }));
    setError("");
  }
  function seleccionarArchivo(event) {
    const archivo = event.target.files[0];
    if (!archivo) return;
    const extension = archivo.name.split(".").pop().toLowerCase();
    if (!tiposArchivo[extension] || archivo.type && archivo.type !== tiposArchivo[extension] && archivo.type !== "application/octet-stream") {
      setErrorArchivo("Formato no admitido. Selecciona PDF, PNG, JPG, Word o Excel.");
      event.target.value = "";
      return;
    }
    if (archivo.size === 0 || archivo.size > MAX_FILE_BYTES) {
      setErrorArchivo("El archivo debe tener contenido y pesar como máximo 10 MB.");
      event.target.value = "";
      return;
    }
    setErrorArchivo("");
    setValores(actuales => ({
      ...actuales,
      archivo,
      archivoUrl: undefined,
      archivoNombre: archivo.name,
      formato: extension.toUpperCase()
    }));
  }
  async function guardar(event) {
    event.preventDefault();
    if (ocupado) return;
    const problema = validarRegistro(modulo.clave, valores);
    if (problema || errorArchivo) {
      setError(problema || errorArchivo);
      return;
    }
    const limpio = Object.fromEntries(Object.entries(valores).map(([clave, valor]) => [clave, typeof valor === "string" ? valor.trim() : valor]));
    camposModulo[modulo.clave].filter(campo => campo.tipo === "number").forEach(campo => {
      limpio[campo.nombre] = Number(limpio[campo.nombre]);
    });
    try {
      await onSave({ ...limpio, anio: Number(limpio.anio), publicado: editorial ? false : limpio.publicado });
    } catch (error) {
      setError(error.message);
    }
  }
  return <form onSubmit={guardar} className="record-form">
    <fieldset disabled={ocupado} aria-busy={ocupado}>
    <p className="field-help">Completa los campos obligatorios. La descripción es opcional.</p>
    <div className="form-grid">
      <div>
        <label htmlFor="record-year">Año de consulta</label>
        <input id="record-year" type="number" min="2000" max="2100" step="1" value={valores.anio} onChange={event => actualizar("anio", event.target.value)} required />
      </div>
      {camposModulo[modulo.clave].map(campo => <div key={campo.nombre}>
        <label htmlFor={`record-${campo.nombre}`}>{campo.etiqueta}</label>
        {campo.tipo === "select" ? <select id={`record-${campo.nombre}`} value={valores[campo.nombre]} onChange={event => actualizar(campo.nombre, event.target.value)}>{campo.valores.map(valor => <option key={valor} value={valor}>{nombresVisuales[valor] || valor}</option>)}</select> : <input id={`record-${campo.nombre}`} type={campo.tipo} value={valores[campo.nombre]} onChange={event => actualizar(campo.nombre, event.target.value)} required min={campo.min} max={campo.max} step={campo.step} maxLength={180} />}
      </div>)}
    </div>
    <label htmlFor="record-description">Descripción (opcional)</label>
    <textarea id="record-description" rows="3" maxLength={1200} value={valores.descripcion} onChange={event => actualizar("descripcion", event.target.value)} />
    {modulo.clave === "documentos" && <div className="file-field">
      <label htmlFor="record-file">Archivo local</label>
      <input type="file" id="record-file" accept=".pdf,.png,.jpg,.jpeg,.doc,.docx,.xls,.xlsx" onChange={seleccionarArchivo} aria-describedby="file-help" />
      <p id="file-help" className="field-help">Formatos admitidos: PDF, JPG/PNG, Word y Excel. Tamaño máximo: 10 MB.</p>
      {errorArchivo && <p className="error-message" role="alert">{errorArchivo}</p>}
      {valores.archivoNombre && <>
        <p className="selected-file">Archivo seleccionado: <strong>{valores.archivoNombre}</strong></p>
        <FilePreview formato={valores.formato} url={valores.archivo ? temporal : valores.archivoUrl} titulo={valores.titulo || valores.archivoNombre} />
      </>}
    </div>}
    {!editorial && <label className="checkbox-field">
      <input type="checkbox" checked={valores.publicado} onChange={event => actualizar("publicado", event.target.checked)} />
      <span>Publicar en la vista ciudadana. Si no marcas esta opción, se guarda como borrador.</span>
    </label>}
    {editorial && <p className="field-help">Se guardará como borrador. Envíalo a revisión para que otra persona autorice su publicación.</p>}
    {error && <p className="error-message" role="alert">{error}</p>}
    <div className="form-actions">
      <button type="button" className="button button-outline" onClick={onCancel}>Cancelar</button>
      <button type="submit" className="button button-primary">{ocupado ? "Guardando…" : `Guardar ${!editorial && valores.publicado ? "y publicar" : "borrador"}`}</button>
    </div>
    </fieldset>
  </form>;
}
