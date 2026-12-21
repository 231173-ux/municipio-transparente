import { useEffect, useId, useRef } from "react";
import Icon from "./Icon";
export default function Modal({
  titulo,
  onClose,
  children,
  compact = false,
  ocupado = false
}) {
  const dialogo = useRef(null);
  const tituloId = useId();
  useEffect(() => {
    const elemento = dialogo.current;
    const focoAnterior = document.activeElement;
    elemento.showModal();
    const overflowAnterior = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      elemento.close();
      document.body.style.overflow = overflowAnterior;
      if (focoAnterior?.isConnected) focoAnterior.focus();
    };
  }, []);
  return <dialog className={`modal ${compact ? "modal-compact" : ""}`} ref={dialogo} aria-labelledby={tituloId} onCancel={event => {
    event.preventDefault();
    if (!ocupado) onClose();
  }}>
    <div className="modal-heading">
      <h2 id={tituloId}>{titulo}</h2>
      <button className="icon-button" disabled={ocupado} onClick={onClose} aria-label="Cerrar diálogo">
        <Icon name="close" />
      </button>
    </div>
    {children}
  </dialog>;
}
