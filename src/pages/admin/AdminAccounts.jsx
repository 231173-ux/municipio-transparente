import { useEffect, useRef, useState } from 'react';
import { MunicipalPage, Resource, Feedback } from '../../components/MunicipalUI';
import { municipalRequest, useMunicipalResource, date } from '../../services/municipal';
import { accountRoleLabels } from '../../../shared/accounts';

const factorLabels={PENDING:'Pendiente',CONFIGURED:'Configurado',INVALID:'Revisar configuración',SHARED:'Requiere clave individual'};

function RoleFields({ roles, selected = [], prefix }) {
  return <fieldset><legend>Roles de la cuenta</legend>{roles.map(role => <label className="municipal-check" htmlFor={`${prefix}-${role.code}`} key={role.code}>
    <input id={`${prefix}-${role.code}`} name="roles" type="checkbox" value={role.code} defaultChecked={selected.includes(role.code)} />
    {role.name}
  </label>)}</fieldset>;
}

export default function AdminAccounts() {
  const [query, setQuery] = useState('');
  const [offset, setOffset] = useState(0);
  const [selected, setSelected] = useState(null);
  const [taxOffset, setTaxOffset] = useState(0);
  const accounts = useMunicipalResource(`/admin/accounts?limit=25&offset=${offset}&q=${encodeURIComponent(query)}`);
  const roles = useMunicipalResource('/admin/roles');
  const taxpayers = useMunicipalResource(selected ? `/admin/account-taxpayers?limit=100&offset=${taxOffset}` : null);
  const linkPath = selected ? `/admin/accounts/${encodeURIComponent(selected.id)}/taxpayer-links` : null;
  const links = useMunicipalResource(linkPath);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  const [issued,setIssued] = useState(null);
  const notice = useRef(null);
  useEffect(()=>{
    if (!issued) return;
    notice.current?.focus();
    const timeout=setTimeout(()=>setIssued(null),Math.max(0,issued.expires-Date.now()));
    const hide=()=>{if(document.hidden)setIssued(null);};
    document.addEventListener('visibilitychange',hide);
    return ()=>{clearTimeout(timeout);document.removeEventListener('visibilitychange',hide);};
  },[issued]);
  async function revoke(event) {
    event.preventDefault();
    const form=event.currentTarget;
    const result=await mutate('/admin/accounts/'+selected.id+'/recovery/revoke',{reason:form.elements.reason.value});
    if(result){form.reset();setMessage('Código de acceso revocado.');}
  }
  async function recover(event) {
    event.preventDefault();
    const form=event.currentTarget;
    const result=await mutate('/admin/accounts/'+selected.id+'/recovery',{
      channel:'IN_PERSON',verified:form.elements.verified.checked,reason:form.elements.reason.value,
    });
    if(result){form.reset();setIssued({...result.data,username:selected.username});}
  }
  async function mutate(path, body, method = 'POST') {
    if (busy) return null;
    setIssued(null); setBusy(true); setError(''); setMessage('');
    try {
      const result = await municipalRequest(path, { method, body });
      setMessage('Operación registrada.');
      return result;
    } catch (problem) { setError(accounts.handleError(problem)); return null; }
    finally { setBusy(false); }
  }
  async function create(event) {
    event.preventDefault();
    const form = event.currentTarget, data = new FormData(form);
    const body = { username: data.get('username'), roles: data.getAll('roles'), reason: data.get('reason') };
    const result = await mutate('/admin/accounts',body);
    if(result) {
      setIssued({...result.data.invitation,username:body.username});
      form.reset();
      accounts.refresh();
    }
  }
  async function update(event) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const nextRoles = data.getAll('roles'), body = { active: data.get('active') === 'true', reason: data.get('reason') };
    if (JSON.stringify([...nextRoles].sort()) !== JSON.stringify([...selected.roles].sort())) body.roles = nextRoles;
    const result = await mutate(`/admin/accounts/${encodeURIComponent(selected.id)}`, body, 'PATCH');
    if (result) { setSelected(result.data); accounts.refresh(); }
  }
  return <MunicipalPage title="Administración de cuentas">
    <Feedback error={error} message={message} busy={busy} />
    <form className="municipal-form" onSubmit={event => {
      event.preventDefault(); setOffset(0); setQuery(new FormData(event.currentTarget).get('q').trim());
    }}><label htmlFor="account-search">Buscar por usuario</label>
      <input id="account-search" name="q" maxLength={60} />
      <button className="button button-outline" disabled={busy || accounts.loading}>Buscar</button>
    </form>
    <Resource resource={accounts}>
      <div className="municipal-table" role="region" aria-label="Cuentas municipales" tabIndex={0}>
        <table><caption>Personal y ciudadanos</caption><thead><tr><th>Usuario</th><th>Roles</th><th>Estado</th><th>Creación</th><th>Acción</th></tr></thead>
          <tbody>{accounts.data?.map(row => <tr key={row.id}>
            <td>{row.username}{row.reviewName && <small> · Revisar nombre de clase</small>}</td><td>{row.roles.map(role => accountRoleLabels[role] || role).join(', ')}</td>
            <td>{row.active ? 'Activo' : 'Inhabilitado'}{row.staffFactor && <p>Autenticador · {factorLabels[row.staffFactor]}</p>}</td><td>{date(row.createdAt)}</td><td>
              <button className="button button-outline" disabled={busy} onClick={() => { setIssued(null); setSelected(row); setTaxOffset(0); setError(''); setMessage(''); }}>Gestionar {row.username}</button>
            </td></tr>)}</tbody>
        </table>
      </div>
      {!accounts.data?.length && <p>No hay cuentas para esta búsqueda.</p>}
    </Resource>
    <div className="municipal-actions">
      <button className="button button-outline" disabled={busy || accounts.loading || offset === 0} onClick={() => setOffset(value => Math.max(0, value - 25))}>Anterior</button>
      <span>Página {Math.floor(offset / 25) + 1}</span>
      <button className="button button-outline" disabled={busy || accounts.loading || accounts.data?.length !== 25} onClick={() => setOffset(value => value + 25)}>Siguiente</button>
    </div>
    <Resource resource={roles}>
      <form className="municipal-form" onSubmit={create}>
        <fieldset disabled={busy || !roles.data?.length}><legend>Crear cuenta</legend>
          <label htmlFor="create-username">Nombre de usuario</label>
          <input id="create-username" name="username" required minLength={3} maxLength={60} pattern="[a-zA-Z0-9_.\-]+" autoComplete="off" />
          <p>Entrega el código de activación únicamente al titular verificado. Dispondrá de 15 minutos para elegir su contraseña.</p>
          <RoleFields prefix="create" roles={roles.data || []} selected={['ciudadano']} />
          <label htmlFor="create-reason">Motivo de creación</label>
          <textarea id="create-reason" name="reason" required minLength={3} maxLength={1000} />
          <button className="button button-primary" disabled={busy || !roles.data?.length}>Crear cuenta</button>
        </fieldset>
      </form>
      {issued && <section className="municipal-notice" tabIndex={-1} ref={notice} role="status">
        <h2>Código personal de {issued.username}</h2>
        <p>Válido hasta las {new Date(issued.expires).toLocaleTimeString('es-PE')}. Entrégalo en privado. Se oculta al salir de esta pestaña. Ocultarlo no lo revoca.</p>
        <code style={{overflowWrap:'anywhere'}}>{issued.code}</code>
        <p>El titular debe ir a Acceso ciudadano y abrir «Activar cuenta o recuperar acceso».</p>
        <button className="button button-outline" onClick={()=>setIssued(null)}>Ocultar código</button>
      </section>}
      {selected?.active && <details className="access-help" key={selected.id}>
        <summary>Restablecer el acceso de {selected.username}</summary>
        <form className="municipal-form" onSubmit={recover}>
          <p>Comprueba presencialmente la identidad y el nombre de usuario. Si no coinciden, interrumpe la entrega. Un código nuevo invalida el anterior.</p>
          <label htmlFor="recovery-reason">Referencia de atención, sin nombres ni documento de identidad</label>
          <input id="recovery-reason" name="reason" placeholder="AT-2481" required minLength={5} maxLength={60}/>
          <label className="municipal-check"><input type="checkbox" name="verified" required/> Verifiqué la identidad del titular según el protocolo de atención.</label>
          <button className="button button-outline" disabled={busy}>Emitir código personal</button>
        </form>
      </details>}
      {selected?.active && <details key={'revoke-'+selected.id} className="access-help">
        <summary>Revocar el código vigente de {selected.username}</summary>
        <form className="municipal-form" onSubmit={revoke}>
          <label htmlFor="revoke-reason">Motivo de la revocación</label>
          <input id="revoke-reason" name="reason" required minLength={5} maxLength={500}/>
          <button className="button button-outline" disabled={busy}>Revocar código sin cambiar la contraseña</button>
        </form>
      </details>}
      {selected && <form className="municipal-form" onSubmit={update} key={JSON.stringify(selected)}>
        <fieldset disabled={busy || !roles.data?.length}><legend>Gestionar {selected.username}</legend>
          <RoleFields prefix="edit" roles={roles.data || []} selected={selected.roles} />
          <label htmlFor="account-active">Estado</label>
          <select id="account-active" name="active" defaultValue={String(selected.active)}><option value="true">Activo</option><option value="false">Inhabilitado</option></select>
          <label htmlFor="account-reason">Motivo del cambio</label>
          <textarea id="account-reason" name="reason" required minLength={3} maxLength={1000} />
          <p>Los cambios de roles y la inhabilitación revocan las sesiones. No puedes cambiar tus propios roles ni inhabilitarte.</p>
          <button className="button button-primary" disabled={busy || !roles.data?.length}>Guardar cambios</button>
        </fieldset>
      </form>}
    </Resource>
    {selected && <section aria-label={`Vínculos de ${selected.username}`}>
      <h2>Vínculos verificados de {selected.username}</h2>
      <p>Confirma la autorización antes de registrar un vínculo. Otro gestor debe verificar los vínculos de tu propia cuenta.</p>
      <Resource resource={taxpayers}><form className="municipal-form" key={linkPath} onSubmit={async event => {
        event.preventDefault(); const form = event.currentTarget;
        if (await mutate(linkPath, Object.fromEntries(new FormData(form)))) { form.reset(); links.refresh(); }
      }}><fieldset disabled={busy || !selected.active || !taxpayers.data?.length}><legend>Verificar y vincular contribuyente</legend>
          <label htmlFor="link-taxpayer">Referencia del contribuyente</label>
          <select id="link-taxpayer" name="taxpayerId" defaultValue="" required><option value="" disabled>Seleccionar</option>
            {taxpayers.data?.map(row => <option key={row.id} value={row.id}>{row.reference}</option>)}
          </select>
          <label htmlFor="link-reason">Motivo y respaldo de verificación</label>
          <textarea id="link-reason" name="reason" required minLength={3} maxLength={1000} />
          <button className="button button-primary" disabled={busy || !selected.active || !taxpayers.data?.length}>Verificar vínculo</button>
        </fieldset></form>
      </Resource>
      <div className="municipal-actions">
        <button className="button button-outline" disabled={busy || taxpayers.loading || taxOffset === 0} onClick={() => setTaxOffset(value => Math.max(0, value - 100))}>Referencias anteriores</button>
        <button className="button button-outline" disabled={busy || taxpayers.loading || taxpayers.data?.length !== 100} onClick={() => setTaxOffset(value => value + 100)}>Más referencias</button>
      </div>
      <Resource resource={links}>{links.data?.length ? <div className="municipal-table" role="region" aria-label="Vínculos verificados" tabIndex={0}>
        <table><caption>Contribuyentes autorizados</caption><thead><tr><th>Referencia</th><th>Revocación</th></tr></thead>
          <tbody>{links.data.map(link => <tr key={link.taxpayerId}><td>{link.reference}</td><td>
            <form className="municipal-form" onSubmit={async event => {
              event.preventDefault(); const form = event.currentTarget;
              if (await mutate(`${linkPath}/${encodeURIComponent(link.taxpayerId)}/revoke`, Object.fromEntries(new FormData(form)))) { form.reset(); links.refresh(); }
            }}><label htmlFor={`revoke-${link.taxpayerId}`}>Motivo de revocación de {link.reference}</label>
              <textarea id={`revoke-${link.taxpayerId}`} name="reason" required minLength={3} maxLength={1000} disabled={busy} />
              <button className="button button-outline" disabled={busy || links.loading}>Revocar vínculo</button>
            </form>
          </td></tr>)}</tbody>
        </table>
      </div> : <p>No hay vínculos verificados.</p>}</Resource>
    </section>}
  </MunicipalPage>;
}
