import { useEffect, useId, useRef, useState } from 'react';
import { date, municipalRequest, municipalUrl, useMunicipalResource } from '../services/municipal';
import { Feedback } from './MunicipalUI';

const limite = 5 * 1024 * 1024;
const tipos = { pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg' };
const tamano = size => `${(size / 1024).toLocaleString('es-PE', { maximumFractionDigits: 1 })} KB`;

function validarSeleccion(file) {
  const extension = file.name.split('.').at(-1).toLowerCase();
  if (!tipos[extension] || file.type !== tipos[extension] || file.name.length > 180 ||
      file.name !== file.name.trim() || /^[./\\]/.test(file.name) || /[\p{C}<>:"|?*/\\]/u.test(file.name)) {
    throw new Error('Selecciona un archivo PDF, PNG o JPEG con un nombre válido.');
  }
  if (!file.size || file.size > limite) throw new Error('El archivo debe tener contenido y un tamaño máximo de 5 MB.');
}

async function comprobarFirma(file) {
  const bytes = new Uint8Array(await file.slice(0, 16).arrayBuffer());
  const valid = file.type === 'application/pdf' ? new TextDecoder().decode(bytes).startsWith('%PDF-')
    : file.type === 'image/png' ? [137, 80, 78, 71, 13, 10, 26, 10].every((value, index) => bytes[index] === value)
      : bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255;
  if (!valid) throw new Error('El contenido no coincide con el tipo de archivo seleccionado.');
}

function leerBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1]);
    reader.onerror = () => reject(new Error('No se pudo leer el archivo seleccionado.'));
    reader.onabort = () => reject(new Error('Se canceló la lectura del archivo.'));
    reader.readAsDataURL(file);
  });
}

export default function CaseAttachments({ caseId, admin = false, canUpload = true }) {
  return <AttachmentList key={`${admin}-${caseId}`} caseId={caseId} admin={admin} canUpload={canUpload} />;
}

function AttachmentList({ caseId, admin, canUpload }) {
  const inputId = useId();
  const path = `/${admin ? 'admin' : 'me'}/cases/${encodeURIComponent(caseId)}/attachments`;
  const resource = useMunicipalResource(path);
  const input = useRef(null);
  const lock = useRef(false);
  const urls = useRef(new Set());
  const [selected, setSelected] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const files = resource.data || [];

  useEffect(() => {
    const activeUrls = urls.current;
    return () => { for (const url of activeUrls) URL.revokeObjectURL(url); activeUrls.clear(); };
  }, []);

  function seleccionar(event) {
    setError('');
    setMessage('');
    setSelected(null);
    const file = event.target.files?.[0];
    if (!file) return;
    try { validarSeleccion(file); setSelected(file); }
    catch (problem) { setError(problem.message); event.target.value = ''; }
  }

  async function cargar() {
    if (lock.current || !selected || admin || !canUpload) return;
    lock.current = true;
    setBusy(true);
    setError('');
    setMessage('');
    try {
      validarSeleccion(selected);
      await comprobarFirma(selected);
      const content = await leerBase64(selected);
      await municipalRequest(path, { method: 'POST', body: { name: selected.name, mime: selected.type, content } });
      setSelected(null);
      if (input.current) input.current.value = '';
      resource.refresh();
      setMessage('Adjunto registrado correctamente.');
    } catch (problem) { setError(resource.handleError(problem)); }
    finally { lock.current = false; setBusy(false); }
  }

  async function descargar(file) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const response = await fetch(municipalUrl(`${path}/${encodeURIComponent(file.id)}/download`), {
        credentials: 'include', signal: AbortSignal.timeout(20000),
      });
      if (!response.ok) {
        const result = await response.json().catch(() => null);
        const problem = new Error(result?.error?.mensaje || result?.error?.message || 'No se pudo descargar el adjunto.');
        problem.status = response.status;
        throw problem;
      }
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      urls.current.add(url);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = file.name;
      document.body.append(anchor);
      try { anchor.click(); }
      finally {
        anchor.remove();
        setTimeout(() => { URL.revokeObjectURL(url); urls.current.delete(url); }, 1000);
      }
    } catch (problem) {
      setError(resource.handleError(problem.name === 'TimeoutError' ? new Error('La descarga tardó demasiado. Puedes reintentar.')
        : problem instanceof TypeError ? new Error('No se pudo conectar con el servidor.') : problem));
    } finally { lock.current = false; setBusy(false); }
  }

  return <section aria-label="Adjuntos del expediente">
    <h3>Adjuntos del expediente</h3>
    <Feedback busy={busy || resource.loading} error={error || resource.error} message={message} />
    {resource.error && <button type="button" className="button button-outline" onClick={resource.refresh} disabled={busy}>Reintentar consulta</button>}
    {!resource.loading && !resource.error && (files.length ? <ul>{files.map(file => <li key={file.id}>
      <strong>{file.name}</strong> · {tamano(file.size)} · <time dateTime={file.createdAt}>{date(file.createdAt)}</time>{' '}
      <button type="button" className="button button-outline" onClick={() => descargar(file)} disabled={busy} aria-label={`Descargar ${file.name}`}>Descargar</button>
    </li>)}</ul> : <p>No hay adjuntos registrados.</p>)}
    {!admin && canUpload && <div className="municipal-form">
      <label htmlFor={inputId}>Seleccionar adjunto</label>
      <input id={inputId} ref={input} type="file" accept=".pdf,.png,.jpg,.jpeg,application/pdf,image/png,image/jpeg" onChange={seleccionar} disabled={busy || resource.loading || Boolean(resource.error) || files.length >= 10} aria-describedby={`${inputId}-help`} />
      <p id={`${inputId}-help`}>PDF, PNG o JPEG. Máximo 5 MB por archivo y 10 adjuntos por expediente.</p>
      <button type="button" className="button button-primary" onClick={cargar} disabled={busy || !selected || resource.loading || Boolean(resource.error) || files.length >= 10}>Cargar adjunto</button>
    </div>}
  </section>;
}
