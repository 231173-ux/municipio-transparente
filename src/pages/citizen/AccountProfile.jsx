import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { MunicipalPage, Resource, Feedback } from '../../components/MunicipalUI';
import { municipalRequest, useMunicipalResource, date } from '../../services/municipal';
import { usePortal } from '../../context/PortalContext';
import { accountRoleLabels } from '../../../shared/accounts';

export default function AccountProfile() {
  const profile = useMunicipalResource('/me/profile');
  const sessions = useMunicipalResource('/me/security/sessions');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const { invalidarSesion } = usePortal();
  const navigate = useNavigate();

  async function mutate(path, body, method = 'POST') {
    if (busy) return false;
    setBusy(true); setError(''); setMessage('');
    try {
      await municipalRequest(path, { method, body });
      return true;
    } catch (problem) {
      setError(profile.handleError(problem));
      return false;
    } finally { setBusy(false); }
  }
  async function saveProfile(event) {
    event.preventDefault();
    const body = Object.fromEntries(new FormData(event.currentTarget));
    if (await mutate('/me/profile', body, 'PATCH')) {
      profile.refresh(); setMessage('Perfil actualizado.');
    }
  }
  async function changePassword(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const { confirmation, ...body } = Object.fromEntries(new FormData(form));
    if (confirmation !== body.newPassword) { setError('Las contraseñas nuevas no coinciden.'); return; }
    if (await mutate('/me/security/password', body)) {
      form.reset(); invalidarSesion('Contraseña actualizada. Inicia sesión nuevamente.'); navigate('/login', { replace:true });
    }
  }
  return <MunicipalPage title="Mi perfil y seguridad">
    <Feedback busy={busy} error={error} message={message} />
    <Resource resource={profile}>{profile.data && <>
      <p>Usuario: <strong>{profile.data.username}</strong></p>
      <p>Roles: {profile.data.roles.map(role => accountRoleLabels[role] || role).join(', ')}</p>
      <form className="municipal-form" onSubmit={saveProfile} key={JSON.stringify(profile.data)}>
        <fieldset disabled={busy}><legend>Datos del perfil</legend>
          <label htmlFor="profile-name">Nombre mostrado (opcional)</label>
          <input id="profile-name" name="displayName" maxLength={120} autoComplete="nickname" defaultValue={profile.data.displayName} />
          <label htmlFor="profile-email">Correo electrónico (opcional)</label>
          <input id="profile-email" name="email" type="email" maxLength={254} autoComplete="email" defaultValue={profile.data.email} />
          <label htmlFor="profile-phone">Teléfono (opcional)</label>
          <input id="profile-phone" name="phone" type="tel" maxLength={30} autoComplete="tel" defaultValue={profile.data.phone} />
          <p>El contacto se guarda cifrado. No se utiliza para recuperación de contraseña ni autenticación adicional.</p>
          <button className="button button-primary" disabled={busy}>Guardar perfil</button>
        </fieldset>
      </form>
    </>}</Resource>
    <form className="municipal-form" onSubmit={changePassword}>
      <fieldset disabled={busy || profile.loading || !profile.data}><legend>Cambiar contraseña</legend>
        <label htmlFor="current-password">Contraseña actual</label>
        <input id="current-password" name="currentPassword" type="password" required maxLength={128} autoComplete="current-password" />
        <label htmlFor="new-password">Contraseña nueva</label>
        <input id="new-password" name="newPassword" type="password" required minLength={12} maxLength={128} autoComplete="new-password" aria-describedby="password-policy" />
        <label htmlFor="confirm-password">Confirmar contraseña nueva</label>
        <input id="confirm-password" name="confirmation" type="password" required minLength={12} maxLength={128} autoComplete="new-password" />
        <p id="password-policy">Utiliza 12 a 128 caracteres, mayúscula, minúscula, número y símbolo. El cambio cerrará todas tus sesiones.</p>
        <button className="button button-primary" disabled={busy || !profile.data}>Cambiar contraseña y cerrar sesiones</button>
      </fieldset>
    </form>
    <h2>Sesiones activas</h2>
    <p>Puedes revocar cualquiera de tus sesiones, incluida la que estás utilizando.</p>
    <Resource resource={sessions}>{sessions.data?.length ? <div className="municipal-table" role="region" aria-label="Sesiones activas" tabIndex={0}>
      <table><caption>Sesiones de tu cuenta</caption><thead><tr><th>Sesión</th><th>Expiración</th><th>Acción</th></tr></thead>
        <tbody>{sessions.data.map((session, index) => <tr key={session.id}>
          <td>Sesión {index + 1}</td><td>{date(session.expiresAt)}</td><td>
            <button className="button button-outline" disabled={busy || sessions.loading} onClick={async () => {
              if (await mutate(`/me/security/sessions/${encodeURIComponent(session.id)}/revoke`, {})) {
                sessions.refresh(); setMessage('Sesión revocada.');
              }
            }}>Revocar sesión {index + 1}</button>
          </td></tr>)}</tbody>
      </table>
    </div> : <p>No hay sesiones activas.</p>}</Resource>
  </MunicipalPage>;
}
