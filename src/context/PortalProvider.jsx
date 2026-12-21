import { startTransition, useCallback, useEffect, useState } from "react";
import { useLocation } from "react-router-dom";
import { PortalContext } from "./PortalContext";
import { portalRoute, usesPublicationData } from "../../shared/portalPages";
import { puede } from '../utils/access';
import {
  cargarDatos, guardarRegistro, publicarRegistro, eliminarRegistro,
  consultarSesion, iniciarSesion as acceder, cerrarSesion as salir,
  enviarRevision,
} from "../services/api";

const datosVacios = { presupuestos: [], obras: [], contrataciones: [], documentos: [] };

export default function PortalProvider({ children }) {
  const [sesion, setSesion] = useState(null);
  const [verificandoSesion, setVerificandoSesion] = useState(true);
  const [avisoSesion, setAvisoSesion] = useState("");
  const { pathname } = useLocation();
  const admin = puede(sesion, 'transparencia.leer') && (pathname === "/admin" || pathname.startsWith("/admin/"));
  const independent = !usesPublicationData(pathname);
  const slug = portalRoute(pathname).path.split('/')[1];
  const clavePublica = slug === 'presupuesto' ? 'presupuestos' : slug;
  const recurso = !admin && Object.hasOwn(datosVacios,clavePublica) ? clavePublica : null;
  const ambito = admin ? sesion.expira : recurso || "publico";
  const [intento, setIntento] = useState(0);
  const [estado, setEstado] = useState(null);
  const cargando = !estado || estado.ambito !== ambito || estado.intento !== intento;
  const datos = cargando ? datosVacios : estado.datos;
  const errorCarga = cargando ? "" : estado.error;
  const faltantes = cargando ? [] : estado.errores || [];

  useEffect(() => {
    const controller = new AbortController();
    consultarSesion(controller.signal).then(actual => {
      if (!controller.signal.aborted) setSesion(actual);
    }).catch(error => {
      if (!controller.signal.aborted) setAvisoSesion(error.message);
    }).finally(() => {
      if (!controller.signal.aborted) setVerificandoSesion(false);
    });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (!sesion) return;
    const timer = setTimeout(() => {
      setSesion(null);
      setEstado(null);
      setIntento(actual => actual + 1);
      setAvisoSesion("Tu sesión ha finalizado. Inicia sesión para continuar.");
    }, Math.max(0, sesion.expira - Date.now()));
    return () => clearTimeout(timer);
  }, [sesion]);

  useEffect(() => {
    if (independent) return;
    const controller = new AbortController();
    cargarDatos(admin, controller.signal, recurso ? [recurso] : undefined).then(({datos:nuevos, errores}) => {
      // Mantiene la navegación y la escritura por delante del renderizado de las listas.
      if (!controller.signal.aborted) {
        const error = errores.length && !Object.keys(nuevos).length ? 'Se interrumpió la consulta. Intenta de nuevo en unos instantes.' : '';
        startTransition(() => setEstado({ ambito, intento, datos: {...datosVacios,...nuevos}, errores, error }));
      }
    }).catch(error => {
      if (controller.signal.aborted) return;
      if (error.status === 401) {
        setSesion(null);
        setAvisoSesion(error.message);
      }
      setEstado({ ambito, intento, datos: datosVacios, error: error.message });
    });
    return () => controller.abort();
  }, [admin, ambito, intento, independent, recurso]);

  async function reintentar() {
    if (admin || !faltantes.length || errorCarga) {
      setIntento(actual => actual + 1);
      return;
    }
    setEstado({...estado, reintentando: true});
    try {
      const { datos: recuperados, errores } = await cargarDatos(false, undefined, faltantes);
      setEstado(actual => actual?.datos !== datos ? actual : {
        ...actual, datos: {...datos, ...recuperados}, errores, reintentando: false,
      });
    } catch {
      setEstado(actual => actual?.datos !== datos ? actual : {...actual, reintentando: false});
    }
  }

  async function iniciarSesion(usuario, clave, portal, otp) {
    const actual = await acceder(usuario, clave, portal, otp);
    setSesion(actual);
    setAvisoSesion("");
    return actual;
  }
  const invalidarSesion = useCallback((mensaje='Tu sesión ha finalizado. Inicia sesión para continuar.') => {
    setSesion(null);
    setEstado(null);
    setIntento(actual => actual + 1);
    setAvisoSesion(mensaje);
  }, []);
  async function cerrarSesion() {
    await salir();
    setSesion(null);
    setEstado(null);
    setIntento(actual => actual + 1);
    setAvisoSesion("");
  }
  async function conSesion(operacion) {
    try {
      return await operacion();
    } catch (error) {
      if (error.status === 401) {
        setSesion(null);
        setEstado(null);
        setIntento(actual => actual + 1);
        setAvisoSesion(error.message);
      }
      throw error;
    }
  }
  function actualizar(clave, guardado) {
    setEstado(actual => {
      if (!actual || actual.ambito !== ambito) return actual;
      const existe = actual.datos[clave].some(item => item.id === guardado.id);
      return { ...actual, datos: { ...actual.datos, [clave]: existe
        ? actual.datos[clave].map(item => item.id === guardado.id ? guardado : item)
        : [...actual.datos[clave], guardado] } };
    });
  }
  async function guardar(clave, registro) {
    actualizar(clave, await conSesion(() => guardarRegistro(clave, registro)));
  }
  async function cambiarPublicacion(clave, id) {
    const registro = datos[clave].find(item => item.id === id);
    actualizar(clave, await conSesion(() => publicarRegistro(clave, id, !registro.publicado)));
  }
  async function eliminar(clave, id) {
    await conSesion(() => eliminarRegistro(clave, id));
    setEstado(actual => actual && actual.ambito === ambito ? {
      ...actual, datos: { ...actual.datos, [clave]: actual.datos[clave].filter(item => item.id !== id) },
    } : actual);
  }
  async function solicitarRevision(clave, id) { actualizar(clave, await conSesion(() => enviarRevision(clave, id))); }
  return <PortalContext.Provider value={{
    datos, sesion, verificandoSesion, avisoSesion, iniciarSesion, cerrarSesion, invalidarSesion,
    guardar, cambiarPublicacion, eliminar, solicitarRevision,
    cargando, errorCarga, faltantes, reintentar, reintentando: estado?.reintentando,
  }}>{children}</PortalContext.Provider>;
}
