import { useState } from "react";
import { Link, Navigate, useNavigate } from "react-router-dom";
import { usePortal } from "../../context/PortalContext";
import EncabezadoPagina from "../../components/EncabezadoPagina";
import Icon from "../../components/Icon";
import { destinoSesion } from '../../utils/access';
const requiereCodigo = import.meta.env.STAFF_MFA_REQUIRED;
export default function Login() {
  const {
    sesion,
    verificandoSesion,
    avisoSesion,
    iniciarSesion
  } = usePortal();
  const [nombre, setNombre] = useState("");
  const [clave, setClave] = useState("");
  const [mostrarClave, setMostrarClave] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState("");
  const navigate = useNavigate();
  if (sesion) return <Navigate to={destinoSesion(sesion)} replace />;
  return <div className="container login-page">
    <div className="login-intro">
      <p className="eyebrow">ESPACIO DE ADMINISTRACIÓN</p>
      <p className="login-lead">Publicaciones y servicios municipales</p>
      <p>Gestiona los contenidos del portal y organiza la información disponible para la ciudadanía.</p>
      <Link className="text-link" to="/">← Volver al portal</Link>
    </div>
    <section className="login-card">
      <span className="quick-icon tone-blue">
        <Icon name="user" />
      </span>
      <EncabezadoPagina area="Administración" titulo="Acceso administrador" descripcion={requiereCodigo ? "Ingresa tu usuario, contraseña y código del autenticador." : "Ingresa con tu usuario y contraseña para gestionar registros y publicaciones."} />
      <form aria-busy={enviando || verificandoSesion} onSubmit={async event => {
        event.preventDefault();
        if (enviando || verificandoSesion || !nombre.trim() || !clave) return;
        const campoCodigo = event.currentTarget.elements.otp;
        setEnviando(true);
        setError("");
        try {
          const actual = await iniciarSesion(nombre.trim(), clave, 'administracion', campoCodigo.value);
          navigate(destinoSesion(actual), { replace: true });
        } catch (problema) {
          if (problema.status === 401 && (requiereCodigo || campoCodigo.value)) {
            campoCodigo.value = "";
            campoCodigo.focus();
            setError("Revisa el usuario y la contraseña e introduce un código nuevo del autenticador.");
          } else setError(problema.message);
        } finally {
          setEnviando(false);
        }
      }}>
        <label htmlFor="access-name">Nombre de usuario</label>
        <input id="access-name" name="username" value={nombre} onChange={event => setNombre(event.target.value)} placeholder="Ingresa tu nombre de usuario" required maxLength={60} pattern=".*\S.*" autoComplete="username" autoCapitalize="none" spellCheck={false} disabled={enviando} />
        <label className="password-label" htmlFor="access-password">Contraseña</label>
        <div className="password-input">
          <input id="access-password" name="password" type={mostrarClave ? "text" : "password"} value={clave} onChange={event => setClave(event.target.value)} placeholder="Ingresa tu contraseña" required maxLength={128} autoComplete="current-password" disabled={enviando} />
          <button type="button" aria-label={mostrarClave ? "Ocultar contraseña" : "Mostrar contraseña"} aria-pressed={mostrarClave} onClick={() => setMostrarClave(actual => !actual)} disabled={enviando}>{mostrarClave ? "Ocultar" : "Mostrar"}</button>
        </div>
        <label className="password-label" htmlFor="access-otp">Código del autenticador{!requiereCodigo && " (si está activado)"}</label>
        <input id="access-otp" name="otp" required={requiereCodigo} aria-describedby="otp-help" autoComplete="one-time-code" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} placeholder="6 dígitos" />
        <p id="otp-help" className="field-help">Usa el código de tu aplicación de autenticación. Cambia cada 30 segundos y solo se puede usar una vez.</p>
        {(error || avisoSesion) && <p className="error-message" role="alert">{error || avisoSesion}</p>}
        <button className="button button-primary full-width" type="submit" disabled={enviando || verificandoSesion}>{verificandoSesion ? "Verificando sesión…" : enviando ? "Ingresando…" : "Ingresar al panel"} <Icon name="arrow" /></button>
      </form>
      <Link to="/login?ayuda=acceso">Activar cuenta o recuperar acceso</Link>
      <p className="content-note">Desde el panel puedes registrar, revisar y publicar información.</p>
    </section>
  </div>;
}
