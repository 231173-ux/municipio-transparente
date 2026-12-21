import { useState } from 'react';
import { legalReference } from '../../utils/catalog';
import { Link } from 'react-router-dom';
import { municipalRequest, useMunicipalResource } from '../../services/municipal';
import { MunicipalPage, Resource, Feedback, ServiceCatalog, Status, Timeline } from '../../components/MunicipalUI';
export default function MunicipalServices({
  information = false
}) {
  return <MunicipalPage title={information ? 'Acceso gratuito a la información' : 'Servicios y requisitos'}>{information ? <InformationRequests /> : <Catalog />}</MunicipalPage>;
}
function Catalog() {
  const resource = useMunicipalResource('/public/service-catalog');
  const fees = useMunicipalResource('/public/fee-catalog');
  return <>
    <p>Solicita información sin registrarte o ingresa a tu cuenta para gestionar pagos y expedientes.</p>
    <div className="municipal-actions">
      <Link className="button button-primary" to="/acceso-informacion">Solicitar información pública</Link>
      <Link className="button button-outline" to="/mi-cuenta/tramites">Iniciar o consultar un trámite</Link>
    </div>

    <h2>Obligaciones municipales</h2>
    <p>En Mis obligaciones puedes consultar el saldo y el vencimiento por periodo. Selecciona los conceptos que deseas pagar y revisa el total antes de continuar.</p>
    <div className="municipal-actions">
      <Link className="button button-primary" to="/mi-cuenta/obligaciones">Consultar obligaciones</Link>
      <Link className="button button-outline" to="/mi-cuenta/pagos">Obtener una constancia</Link>
    </div>
    <div className="service-catalog-slot"><Resource resource={resource}><ServiceCatalog services={resource.data || []} /></Resource></div>
    <Resource resource={fees}>
      <div className="municipal-grid">{fees.data?.length ? fees.data.map(item =>
        <article className="municipal-card" key={item.id}>
          <h3>{item.name}</h3>
          <p>{legalReference(item.legalBasis)}</p>
          <p>Código de concepto <strong>{item.code}</strong></p>
        </article>) : <p>No hay conceptos vigentes.</p>}</div>
    </Resource>
    <h2>Preguntas frecuentes</h2>
    <details className="service-answer"><summary>¿Cómo sé si mi pago fue confirmado?</summary>
      <p>Abre <Link to="/mi-cuenta/pagos">Mis pagos</Link> y revisa el estado de la orden. Si sigue pendiente después de autorizar el pago, abre la orden y elige Verificar pago antes de iniciar otra operación.</p>
    </details>
    <details className="service-answer"><summary>¿Dónde consulto una solicitud sin cuenta?</summary>
      <p>En <Link to="/acceso-informacion">Acceso a la información</Link>, busca la sección Consultar seguimiento e ingresa el identificador y la clave que recibiste al enviar la solicitud.</p>
    </details>
  </>;
}
function InformationRequests() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [created, setCreated] = useState(null);
  const [tracked, setTracked] = useState(null);
  async function submit(event, tracking) {
    event.preventDefault();
    if (busy) return;
    const form = event.currentTarget;
    const values = Object.fromEntries(new FormData(form));
    setBusy(true);
    setError('');
    if (tracking) setTracked(null);else setCreated(null);
    try {
      const {
        data
      } = await municipalRequest(tracking ? `/public/information-requests/${encodeURIComponent(values.id.trim())}/track` : '/public/information-requests', {
        method: 'POST',
        body: tracking ? {
          trackingToken: values.trackingToken.trim()
        } : {
          subject: values.subject.trim(),
          detail: values.detail.trim(),
          ...(values.contact?.trim() ? {
            contact: values.contact.trim()
          } : {})
        }
      });
      if (tracking) setTracked(data);else {
        setCreated(data);
        form.reset();
      }
    } catch (problem) {
      setError(problem.message);
    } finally {
      setBusy(false);
    }
  }
  return <><p>Presenta tu solicitud sin crear una cuenta. Conserva el identificador y la clave de seguimiento para consultar su estado. Evita incluir datos personales sensibles.</p><form className="municipal-form" onSubmit={event => submit(event, false)}><fieldset disabled={busy}><legend>Nueva solicitud gratuita</legend><label>Asunto<input name="subject" required maxLength={180} /></label><label>Información solicitada<textarea name="detail" required maxLength={5000} /></label><label>Contacto (opcional)<input name="contact" maxLength={200} /></label><button className="button button-primary">Enviar solicitud</button></fieldset></form>{created && <article className="municipal-notice" role="status"><h2>Solicitud {created.number}</h2><p>Guarda estos datos ahora. La clave de seguimiento se muestra una sola vez.</p><p>Identificador: <code>{created.id}</code></p><p>Clave de seguimiento: <code>{created.trackingToken}</code></p><button className="button button-outline" onClick={() => setCreated(null)}>Ocultar la clave</button></article>}<h2>Consultar seguimiento</h2><form className="municipal-form" onSubmit={event => submit(event, true)}><fieldset disabled={busy}><legend>Datos de la solicitud</legend><label>Identificador<input name="id" required maxLength={100} /></label><label>Clave de seguimiento<input name="trackingToken" autoComplete="off" required maxLength={300} /></label><button className="button button-outline">Consultar estado</button></fieldset></form><Feedback busy={busy} error={error} />{tracked && <article className="municipal-card"><Status value={tracked.status} /><Timeline events={tracked.events} /></article>}</>;
}
