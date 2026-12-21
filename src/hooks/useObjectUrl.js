import { useEffect, useState } from "react";

// Cada vista es dueña de su URL temporal; se libera al cambiar archivo o desmontarse.
export default function useObjectUrl(archivo) {
  const [recurso, setRecurso] = useState(null);
  useEffect(() => {
    if (!archivo) return;
    const url = URL.createObjectURL(archivo);
    // Sincroniza un recurso externo del navegador con la vista de React.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setRecurso({
      archivo,
      url
    });
    return () => URL.revokeObjectURL(url);
  }, [archivo]);
  return archivo && recurso?.archivo === archivo ? recurso.url : null;
}
