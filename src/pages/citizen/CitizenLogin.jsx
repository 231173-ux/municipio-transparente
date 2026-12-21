import { useState } from 'react';
import { Link,Navigate,useNavigate,useLocation } from 'react-router-dom';
import { usePortal } from '../../context/PortalContext';
import { municipalRequest } from '../../services/municipal';
import { MunicipalPage,Feedback } from '../../components/MunicipalUI';
import { citizenDestination } from '../../data/citizenServices';
import { esCuentaCiudadana } from '../../../shared/citizens';

function ActivateAccount() {
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const [done,setDone]=useState(false);
  async function submit(event) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const form=new FormData(event.currentTarget);
      await municipalRequest('/access/activate',{method:'POST',body:{
        code:form.get('code').trim(),newPassword:form.get('newPassword'),
      }});
      setDone(true);
    } catch(problem) {setError(problem.message);}
    finally {setBusy(false);}
  }
  if(done) return <p role="status">Contraseña guardada. Ingresa con tus nuevas credenciales. Si eres parte del personal, usa el <Link to="/admin/login">acceso administrativo</Link>.</p>;
  return <form aria-label="Activar cuenta" className="municipal-form" onSubmit={submit}>
    <label htmlFor="access-code">Código personal de activación o recuperación</label>
    <input id="access-code" name="code" type="password" autoComplete="off" required minLength={48} maxLength={48} />
    <label htmlFor="activation-password">Nueva contraseña</label>
    <input id="activation-password" type="password" name="newPassword" autoComplete="new-password" required minLength={12} maxLength={128} aria-describedby="activation-help"/>
    <p id="activation-help">Incluye mayúscula, minúscula, número y símbolo. Usa al menos 12 caracteres. Se cerrarán tus sesiones anteriores.</p>
    <Feedback error={error} busy={busy}/>
    <button className="button button-primary" disabled={busy}>Guardar nueva contraseña</button>
  </form>;
}

export default function CitizenLogin() {
  const {sesion,avisoSesion,verificandoSesion,iniciarSesion}=usePortal();
  const navigate=useNavigate(),location=useLocation();
  const [register,setRegister]=useState(false),[show,setShow]=useState(false),[busy,setBusy]=useState(false);
  const [username,setUsername]=useState(''),[error,setError]=useState(''),[message,setMessage]=useState('');
  const destination = citizenDestination(location.state?.destination);
  if(esCuentaCiudadana(sesion))return <Navigate to={destination} replace/>;
  async function submit(event) {
    event.preventDefault();if(busy||verificandoSesion)return;
    const {usuario,clave}=Object.fromEntries(new FormData(event.currentTarget));
    setBusy(true);setError('');setMessage('');
    try {
      if(register){
        await municipalRequest('/auth/register',{method:'POST',body:{usuario:usuario.trim(),clave}});
        setRegister(false);setMessage('Cuenta creada. Inicia sesión con tus credenciales.');
      }else{
        await iniciarSesion(usuario.trim(),clave,'ciudadano');navigate(destination,{replace:true});
      }
    }catch(problem){setError(problem.message);}finally{setBusy(false);}
  }
  return <MunicipalPage title={register?'Crear cuenta ciudadana':'Acceso ciudadano'}>
    <p>Ingresa con tu cuenta para consultar tus obligaciones, pagos y solicitudes.</p>
    {sesion&&<div className="municipal-notice"><p>Tu sesión actual es administrativa. Ingresa con una cuenta ciudadana para cambiar de espacio.</p><Link to="/admin">Volver al panel administrativo</Link></div>}
    <details className="access-help" open={new URLSearchParams(location.search).get('ayuda')==='acceso'}>
      <summary>Activar cuenta o recuperar acceso</summary>
      <p>Solicita la verificación presencial de tu identidad para recuperar el acceso o vincular tu cuenta. Tu código de recuperación dura 15 minutos y solo se puede usar una vez. No envíes contraseñas ni documentos personales por el formulario público.</p>
      <p>Si todavía puedes entrar, cambia tu contraseña desde Mi perfil y seguridad.</p>
      <ActivateAccount />
    </details>
    <form className="municipal-form" key={String(register)} onSubmit={submit}>
      <fieldset disabled={busy||verificandoSesion}><legend>{register?'Datos de la nueva cuenta':'Credenciales de acceso'}</legend>
        <label htmlFor="citizen-username">Usuario</label><input id="citizen-username" name="usuario" value={username} onChange={event=>setUsername(event.target.value)} autoComplete="username" autoCapitalize="none" spellCheck={false} required maxLength={60} pattern=".*\S.*"/>
        <label htmlFor="citizen-password">Contraseña</label><input id="citizen-password" name="clave" type={show?'text':'password'} autoComplete={register?'new-password':'current-password'} minLength={register?8:1} maxLength={128} required/>
        <button type="button" className="button button-outline" aria-pressed={show} onClick={()=>setShow(value=>!value)}>{show?'Ocultar contraseña':'Mostrar contraseña'}</button>
        {register&&<p>Mínimo 8 caracteres. La cuenta se crea con el rol ciudadano.</p>}
        <div className="municipal-actions"><button className="button button-primary">{register?'Crear cuenta':'Iniciar sesión'}</button></div>
      </fieldset>
    </form>
    <Feedback error={error} message={message||avisoSesion||location.state?.notice} busy={busy||verificandoSesion}/>
    <button className="button button-outline" disabled={busy} onClick={()=>{setRegister(value=>!value);setUsername('');setShow(false);setError('');setMessage('');}}>{register?'Ya tengo una cuenta':'Crear una cuenta'}</button>
  </MunicipalPage>;
}
