import { useEffect, useState } from "react";

const API_URL = (import.meta.env.VITE_API_URL || "/api").replace(/\/+$/, "");
const INTERVALO_MS = 8000;

// Aviso global: sondea la salud de la API y avisa cuando el backend no responde.
export default function BackendStatus() {
  const [desconectado, setDesconectado] = useState(false);

  useEffect(() => {
    let activo = true;
    async function comprobar() {
      try {
        const respuesta = await fetch(`${API_URL}/salud`, {
          method: "HEAD",
          cache: "no-store",
          credentials: "include",
          signal: AbortSignal.timeout(5000),
        });
        if (activo) setDesconectado(!respuesta.ok);
      } catch {
        if (activo) setDesconectado(true);
      }
    }
    comprobar();
    const temporizador = setInterval(comprobar, INTERVALO_MS);
    return () => {
      activo = false;
      clearInterval(temporizador);
    };
  }, []);

  if (!desconectado) return null;
  return <div role="alert" aria-live="assertive" style={{
    position: "fixed", top: 0, left: 0, right: 0, zIndex: 9999,
    background: "#b3261e", color: "#ffffff", padding: "10px 16px",
    textAlign: "center", font: "600 14px/1.4 system-ui, -apple-system, 'Segoe UI', sans-serif",
    boxShadow: "0 2px 10px rgba(0, 0, 0, 0.25)",
  }}>
    Backend desactivado. No se puede conectar con el servidor; vuelve a iniciarlo para continuar.
  </div>;
}
