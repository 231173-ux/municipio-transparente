import { createContext, useContext } from "react";
export const PortalContext = createContext(null);
export function usePortal() {
  const contexto = useContext(PortalContext);
  if (!contexto) throw new Error("usePortal requiere PortalProvider");
  return contexto;
}
