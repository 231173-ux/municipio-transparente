const API_ROOT = (import.meta.env.VITE_API_URL || "/api").replace(/\/+$/, "");
const PAYMENTS_ROOT = `${API_ROOT}/admin/pagos`;

async function solicitar(ruta, { signal, body } = {}) {
  const controller = new AbortController();
  const abortar = () => controller.abort();
  const timeout = window.setTimeout(abortar, 20000);
  signal?.addEventListener("abort", abortar, { once: true });
  if (signal?.aborted) controller.abort();
  try {
    const response = await fetch(`${PAYMENTS_ROOT}${ruta}`, {
      method: body === undefined ? "GET" : "POST",
      credentials: "include",
      signal: controller.signal,
      headers: body === undefined ? undefined : { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const resultado = await response.json().catch(() => null);
    if (!response.ok) {
      const error = new Error(resultado?.error?.mensaje || "No se pudo completar la operación.");
      error.status = response.status;
      throw error;
    }
    if (!resultado || !("data" in resultado)) throw new Error("Respuesta del servidor no válida.");
    return resultado.data;
  } catch (error) {
    if (signal?.aborted || error.status) throw error;
    if (controller.signal.aborted) throw new Error("La solicitud tardó demasiado. Actualiza el estado antes de reintentar.", { cause: error });
    if (error instanceof TypeError) throw new Error("No se pudo conectar con el servidor. Comprueba la conexión y vuelve a intentarlo.", { cause: error });
    throw error;
  } finally {
    window.clearTimeout(timeout);
    signal?.removeEventListener("abort", abortar);
  }
}

const rutaPedido = id => `/pedidos/${encodeURIComponent(id)}`;
export const obtenerConfiguracion = signal => solicitar("/config", { signal });
export const obtenerCatalogo = signal => solicitar("/catalogo", { signal });
export const obtenerPedidos = signal => solicitar("/pedidos", { signal });
export const obtenerPedido = (id, signal) => solicitar(rutaPedido(id), { signal });
export const iniciarCheckout = (body, signal) => solicitar("/checkout", { body, signal });
export const capturarPedido = (id, signal) => solicitar(`${rutaPedido(id)}/capturar`, { body: {}, signal });
export const cancelarPedido = (id, signal) => solicitar(`${rutaPedido(id)}/cancelar`, { body: {}, signal });
export const reembolsarPedido = (id, signal) => solicitar(`${rutaPedido(id)}/reembolsar`, { body: {}, signal });
export const urlComprobante = id => `${PAYMENTS_ROOT}${rutaPedido(id)}/comprobante`;

export function validarUrlProveedor(valor, proveedor) {
  try {
    const url = new URL(valor);
    const host = proveedor === "stripe" ? "checkout.stripe.com" : proveedor === "paypal" ? "www.sandbox.paypal.com" : null;
    if (!host || url.protocol !== "https:" || url.hostname !== host || url.username || url.password || (url.port && url.port !== "443")) {
      throw new Error();
    }
    return url.href;
  } catch {
    throw new Error("El servidor no devolvió una dirección de pago permitida. Revisa el pedido antes de reintentar.");
  }
}
