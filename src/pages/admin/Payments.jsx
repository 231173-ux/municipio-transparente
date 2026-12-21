import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import EncabezadoPagina from "../../components/EncabezadoPagina";
import { usePortal } from '../../context/PortalContext';
import { agregar, quitar, cambiarCantidad, contarUnidades, calcularTotales, formatearDinero, ENVIO_GRATIS_DESDE } from "../../../shared/cart.js";
import { obtenerConfiguracion, obtenerCatalogo, obtenerPedidos, obtenerPedido, iniciarCheckout, capturarPedido, cancelarPedido, reembolsarPedido, urlComprobante, validarUrlProveedor } from "../../services/payments.js";
import "../../styles/Payments.css";

const STORAGE_KEY = "municipio:pagos:carrito:v1";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const normalizarCupon = valor => String(valor).replace(/\s/g, "").toUpperCase();
const inicial = { items: [], cupon: "", listo: false };
const estados = { pendiente: "Pendiente", pagado: "Pagado", cancelado: "Cancelado", reembolsado: "Reembolsado" };

function restaurar(catalogo) {
  let guardado;
  try { guardado = JSON.parse(localStorage.getItem(STORAGE_KEY) || "null"); } catch { /* Una cesta dañada no impide usar el módulo. */ }
  let items = [];
  if (Array.isArray(guardado?.items)) {
    const vistos = new Set();
    for (const item of guardado.items) {
      if (!item || !Number.isSafeInteger(item.id) || item.id <= 0 || !Number.isSafeInteger(item.cantidad) || item.cantidad <= 0 || vistos.has(item.id)) continue;
      vistos.add(item.id);
      const producto = catalogo.find(producto => producto.id === item.id);
      if (producto) items = agregar(items, producto, item.cantidad);
    }
  }
  return { items, cupon: typeof guardado?.cupon === "string" ? normalizarCupon(guardado.cupon).slice(0, 40) : "", listo: true };
}

function coincidePedido(carrito, pedido) {
  if (pedido.estado !== "pagado" || !carrito.items.length || carrito.items.length !== pedido.items.length) return false;
  if (!carrito.items.every(item => pedido.items.some(linea => linea.id === item.id && linea.cantidad === item.cantidad && linea.precioCentimos === item.precioCentimos))) return false;
  const coincideTotales = cupon => {
    const totales = calcularTotales(carrito.items, cupon);
    return ["subtotal", "descuento", "envio", "total", "igv", "base", "cuponValido"].every(clave => totales[clave] === pedido.totales[clave]);
  };
  if (typeof pedido.cupon === 'string') return carrito.cupon === pedido.cupon && coincideTotales(carrito.cupon);
  // Compatibilidad conservadora con órdenes antiguas que no incluyen cupón.
  if (!carrito.cupon) return coincideTotales("");
  const candidatos = ["AIS10", "BIENVENIDA5"].filter(coincideTotales);
  return candidatos.length === 1 && candidatos[0] === carrito.cupon;
}

function reducer(state, action) {
  switch (action.tipo) {
    case "restaurar": return state.listo ? state : action.carrito;
    case "agregar": return { ...state, items: agregar(state.items, action.producto) };
    case "cantidad": return { ...state, items: cambiarCantidad(state.items, action.id, action.cantidad) };
    case "quitar": return { ...state, items: quitar(state.items, action.id) };
    case "cupon": return { ...state, cupon: normalizarCupon(action.valor).slice(0, 40) };
    case "verificado": return coincidePedido(state, action.pedido) ? { ...state, items: [], cupon: "" } : state;
    default: return state;
  }
}

function Totales({ totales, moneda }) {
  return <dl className="payments-totals">
    {[["Subtotal", totales.subtotal], ["Descuento", -totales.descuento], ["Envío", totales.envio], ["Base imponible", totales.base], ["IGV incluido (18 %)", totales.igv], ["Total", totales.total]].map(([nombre, valor]) => <div key={nombre}><dt>{nombre}</dt><dd>{formatearDinero(valor, moneda)}</dd></div>)}
  </dl>;
}

export default function Payments() {
  const { invalidarSesion } = usePortal();
  const navigate = useNavigate();
  const { search } = useLocation();
  const [carrito, dispatch] = useReducer(reducer, inicial);
  const [config, setConfig] = useState(null);
  const [catalogo, setCatalogo] = useState([]);
  const [pedidos, setPedidos] = useState([]);
  const [seleccionado, setSeleccionado] = useState(null);
  const [proveedor, setProveedor] = useState("stripe");
  const [cargando, setCargando] = useState(true);
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState("");
  const [aviso, setAviso] = useState("");
  const [persistencia, setPersistencia] = useState("");
  const [recarga, setRecarga] = useState(0);
  const [confirmarReembolso, setConfirmarReembolso] = useState(null);
  const controllers = useRef(new Set());
  const automaticos = useRef(new Set());
  const bloqueo = useRef(false);
  const idempotencia = useRef(null);
  const moneda = config?.moneda || "USD";
  const totales = calcularTotales(carrito.items, carrito.cupon);
  const firma = JSON.stringify({ proveedor, items: carrito.items.map(({ id, cantidad }) => ({ id, cantidad })).sort((a, b) => a.id - b.id), cupon: carrito.cupon });

  const informarError = useCallback(problema => {
    if (problema.status === 401) { invalidarSesion(); navigate("/admin/login", { replace: true }); }
    else setError(problema.message || "No se pudo conectar con el servidor.");
  }, [navigate, invalidarSesion]);

  const aceptarPedido = useCallback(pedido => {
    setSeleccionado(pedido);
    setPedidos(actuales => [pedido, ...actuales.filter(actual => actual.id !== pedido.id)].sort((a, b) => b.creadoEn.localeCompare(a.creadoEn)));
    if (pedido.estado === "pagado") dispatch({ tipo: "verificado", pedido });
    if (['pagado', 'cancelado', 'reembolsado'].includes(pedido.estado)) {
      try {
        const guardada = JSON.parse(localStorage.getItem('municipio:pagos:checkout:v1') || 'null');
        const firmaPedido = JSON.stringify({ proveedor: pedido.proveedor, items: pedido.items.map(({ id, cantidad }) => ({ id, cantidad })).sort((a, b) => a.id - b.id), cupon: pedido.cupon || '' });
        if (guardada?.pedidoId === pedido.id || (!guardada?.pedidoId && guardada?.firma === firmaPedido)) {
          localStorage.removeItem('municipio:pagos:checkout:v1'); idempotencia.current = null;
        }
      } catch { /* El almacenamiento no impide consultar el estado confirmado. */ }
    }
  }, []);

  useEffect(() => {
    const activos = controllers.current;
    return () => { for (const controller of activos) controller.abort(); activos.clear(); };
  }, []);

  useEffect(() => {
    if (!carrito.listo) return;
    const timer = window.setTimeout(() => {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify({ items: carrito.items.map(({ id, cantidad }) => ({ id, cantidad })), cupon: carrito.cupon }));
        setPersistencia("");
      } catch { setPersistencia("El navegador no permite guardar la cesta. Se conservará solo mientras esta página siga abierta."); }
    }, 0);
    return () => window.clearTimeout(timer);
  }, [carrito]);

  useEffect(() => { idempotencia.current = null; }, [firma]);

  useEffect(() => {
    const controller = new AbortController();
    const signal = controller.signal;
    let timer;
    let plazo;
    let espera;
    const pausar = () => new Promise(resolve => { espera = resolve; timer = window.setTimeout(resolve, 3000); });
    async function cargar() {
      setCargando(true);
      setError("");
      setAviso("");
      try {
        const [ajustes, productos, lista] = await Promise.all([obtenerConfiguracion(signal), obtenerCatalogo(signal), obtenerPedidos(signal)]);
        if (signal.aborted) return;
        setConfig(ajustes);
        const seguros = productos.filter(item => Number.isSafeInteger(item.id) && item.id > 0 && Number.isSafeInteger(item.precioCentimos) && item.precioCentimos >= 0 && Number.isSafeInteger(item.stock) && item.stock >= 0);
        setCatalogo(seguros);
        dispatch({ tipo: "restaurar", carrito: restaurar(seguros) });
        setPedidos(lista);
        const params = new URLSearchParams(search);
        const id = params.get("pedido");
        const resultado = params.get("resultado");
        if (!id) return;
        if (!UUID.test(id)) throw new Error("El identificador del pedido de retorno no es válido.");
        let pedido = await obtenerPedido(id, signal);
        if (signal.aborted) return;
        aceptarPedido(pedido);
        const accion = `${id}:${resultado}`;
        if (resultado === "cancelado" && !automaticos.current.has(accion)) {
          automaticos.current.add(accion);
          pedido = await cancelarPedido(id, signal);
          if (!signal.aborted) aceptarPedido(pedido);
        } else if (resultado === "exito" && pedido.proveedor === "paypal" && pedido.estado === "pendiente" && !automaticos.current.has(accion)) {
          automaticos.current.add(accion);
          pedido = await capturarPedido(id, signal);
          if (!signal.aborted) aceptarPedido(pedido);
        }
        if (resultado === "exito" && pedido.proveedor === "stripe" && pedido.estado === "pendiente") {
          setAviso(ajustes.stripe.webhook ? "Esperando la confirmación del servidor. Consultamos el pedido cada 3 segundos, durante un máximo de 90 segundos." : "El webhook de Stripe no está configurado. El retorno no confirma el pago; el pedido seguirá pendiente hasta que el servidor lo verifique.");
          // Un límite independiente también aborta una consulta que cruce los 90 s.
          const fin = Date.now() + 90000;
          plazo = window.setTimeout(() => {
            setAviso("Terminó la comprobación automática. Si el pedido sigue pendiente, usa Actualizar estado; solo el servidor puede confirmar el pago.");
            controller.abort();
          }, 90000);
          while (!signal.aborted && pedido.estado === "pendiente" && Date.now() < fin) {
            await pausar();
            if (signal.aborted || Date.now() >= fin) break;
            pedido = await obtenerPedido(id, signal);
            if (!signal.aborted) aceptarPedido(pedido);
          }
        }
        if (!signal.aborted) setAviso(pedido.estado === "pagado" ? "Pago verificado por el servidor. Ya puedes descargar el comprobante." : pedido.estado === "pendiente" ? "El pedido sigue pendiente. Actualiza su estado antes de iniciar otro pago. Si falta el webhook de Stripe, debe configurarse para recibir la confirmación." : `Estado verificado: ${estados[pedido.estado] || pedido.estado}.`);
      } catch (problema) {
        if (!signal.aborted) informarError(problema);
      } finally {
        window.clearTimeout(plazo);
        // El límite de consulta puede abortar; el desmontaje no debe actualizar estado.
        if (!desmontado) setCargando(false);
      }
    }
    let desmontado = false;
    // Permite que la limpieza de StrictMode cancele el primer arranque antes de mutar.
    const arranque = window.setTimeout(cargar, 0);
    return () => {
      desmontado = true;
      controller.abort();
      window.clearTimeout(arranque);
      window.clearTimeout(timer);
      window.clearTimeout(plazo);
      espera?.();
    };
  }, [search, recarga, aceptarPedido, informarError]);

  async function ejecutar(operacion) {
    if (bloqueo.current || cargando) return;
    bloqueo.current = true;
    setOcupado(true);
    setError("");
    setAviso("");
    const controller = new AbortController();
    controllers.current.add(controller);
    try { await operacion(controller.signal); }
    catch (problema) { if (!controller.signal.aborted) informarError(problema); }
    finally {
      controllers.current.delete(controller);
      bloqueo.current = false;
      if (!controller.signal.aborted) setOcupado(false);
    }
  }

  const bloqueado = ocupado || cargando;
  const disponible = config?.entorno === "sandbox" && config?.[proveedor]?.disponible && (proveedor !== 'stripe' || config.stripe.webhook);
  async function pagar(event) {
    event.preventDefault();
    if (bloqueado || !disponible || !carrito.items.length || (carrito.cupon && !totales.cuponValido)) return;
    await ejecutar(async signal => {
      if (!idempotencia.current || idempotencia.current.firma !== firma) {
        let guardada;
        try { guardada = JSON.parse(localStorage.getItem('municipio:pagos:checkout:v1') || 'null'); } catch { /* Reintento sin almacenamiento disponible. */ }
        idempotencia.current = guardada?.firma === firma && UUID.test(guardada.clave) ? guardada : { firma, clave: crypto.randomUUID() };
        try { localStorage.setItem('municipio:pagos:checkout:v1', JSON.stringify(idempotencia.current)); } catch { /* La clave se conserva al menos en memoria. */ }
      }
      const resultado = await iniciarCheckout({ proveedor, items: carrito.items.map(({ id, cantidad }) => ({ id, cantidad })), cupon: carrito.cupon, claveIdempotencia: idempotencia.current.clave }, signal);
      if (signal.aborted) return;
      idempotencia.current = { ...idempotencia.current, pedidoId: resultado.pedido.id };
      try { localStorage.setItem('municipio:pagos:checkout:v1', JSON.stringify(idempotencia.current)); } catch { /* Se conserva en memoria. */ }
      aceptarPedido(resultado.pedido);
      const url = validarUrlProveedor(resultado.url, proveedor);
      window.location.assign(url);
    });
  }

  function actualizarPedido(id) {
    ejecutar(async signal => {
      const pedido = await obtenerPedido(id, signal);
      if (signal.aborted) return;
      aceptarPedido(pedido);
      setAviso(`Estado verificado: ${estados[pedido.estado] || pedido.estado}.`);
    });
  }

  return <div className="payments-page" aria-busy={bloqueado}>
    <EncabezadoPagina titulo="Práctica de pagos" descripcion="Explora un flujo de compra con kits académicos y pedidos de prueba." />
    <p className="payments-sandbox">Entorno de pruebas · No se mueve dinero real</p>
    <p className="payments-note">El portal público y sus documentos son gratuitos. Los importes de esta práctica se expresan en {moneda}; USD es la denominación del sandbox, sin conversión a PEN.</p>
    <div role="status" aria-live="polite">{aviso && <p className="payments-notice">{aviso}</p>}{cargando && <p>Consultando datos y verificando el pedido…</p>}</div>
    {error && <div className="error-message" role="alert"><p>{error}</p><button type="button" className="button button-outline" disabled={bloqueado} onClick={() => setRecarga(valor => valor + 1)}>Volver a consultar</button></div>}
    {persistencia && <p className="payments-note" role="status">{persistencia}</p>}
    {config && config.entorno !== "sandbox" && <p className="error-message" role="alert">La configuración no corresponde al sandbox. El pago está deshabilitado.</p>}
    {config && !config.stripe.webhook && <p className="payments-notice">Stripe no tiene webhook configurado. Un retorno exitoso del proveedor no acredita el pago.</p>}
    <div className="payments-grid">
      <section className="payments-panel" aria-labelledby="payments-catalog-title">
        <h2 id="payments-catalog-title">Kits académicos</h2>
        <p className="payments-note">Materiales genéricos para practicar compras; no incluyen documentos públicos.</p>
        {!cargando && !catalogo.length && <p>No hay kits disponibles en este momento.</p>}
        <div className="payments-catalog">{catalogo.map(producto => {
          const cantidad = carrito.items.find(item => item.id === producto.id)?.cantidad || 0;
          return <article className="payments-product" key={producto.id}>
            <h3>{producto.nombre}</h3><p>{producto.descripcion}</p>
            <strong>{formatearDinero(producto.precioCentimos, moneda)}</strong>
            <span className="payments-note">{producto.stock > 0 ? `${producto.stock} unidades disponibles` : "Sin existencias"}</span>
            <button type="button" className="button button-outline" disabled={bloqueado || !carrito.listo || producto.stock <= cantidad} onClick={() => dispatch({ tipo: "agregar", producto })} aria-label={`Añadir ${producto.nombre}`}>{producto.stock <= 0 ? "Agotado" : cantidad >= producto.stock ? "Máximo en cesta" : "Añadir a la cesta"}</button>
          </article>;
        })}</div>
      </section>
      <section className="payments-panel payments-basket" aria-labelledby="payments-basket-title">
        <h2 id="payments-basket-title">Tu cesta <span className="payments-count">{contarUnidades(carrito.items)}</span></h2>
        {!carrito.items.length && <p className="payments-note">Añade un kit para comenzar la práctica.</p>}
        <form onSubmit={pagar}>
          <fieldset disabled={bloqueado || !carrito.listo}>
            <legend className="solo-lectores">Artículos y opciones de pago</legend>
            <ul className="payments-cart">{carrito.items.map(item => <li key={item.id}>
              <div><strong>{item.nombre}</strong><p>{formatearDinero(item.precioCentimos, moneda)} por unidad</p></div>
              <div className="payments-quantity"><label htmlFor={`payments-qty-${item.id}`}>Cantidad de {item.nombre}</label><input id={`payments-qty-${item.id}`} type="number" inputMode="numeric" min="1" max={item.stock} step="1" required value={item.cantidad} onChange={event => {
                const cantidad = event.target.valueAsNumber;
                if (Number.isSafeInteger(cantidad) && cantidad >= 1) dispatch({ tipo: "cantidad", id: item.id, cantidad });
              }} /><button type="button" className="payments-remove" onClick={() => dispatch({ tipo: "quitar", id: item.id })} aria-label={`Quitar ${item.nombre}`}>Quitar</button></div>
            </li>)}</ul>
            <label htmlFor="payments-coupon">Cupón de práctica</label>
            <input id="payments-coupon" value={carrito.cupon} maxLength={40} autoComplete="off" spellCheck={false} aria-describedby="payments-coupon-help payments-coupon-status" onChange={event => dispatch({ tipo: "cupon", valor: event.target.value })} />
            <p id="payments-coupon-help" className="payments-note">AIS10: 10 % · BIENVENIDA5: 5 %. Se ignoran espacios y mayúsculas.</p>
            <p id="payments-coupon-status" className="payments-note" role="status">{carrito.cupon ? totales.cuponValido ? "Cupón válido aplicado." : "Cupón no válido. Corrígelo o bórralo para continuar." : "Sin cupón aplicado."}</p>
            <Totales totales={totales} moneda={moneda} />
            <p className="payments-note">Envío gratis desde {formatearDinero(ENVIO_GRATIS_DESDE, moneda)} después del descuento.{totales.faltaParaEnvioGratis > 0 && ` Te faltan ${formatearDinero(totales.faltaParaEnvioGratis, moneda)}.`} El total incluye IGV.</p>
            <label htmlFor="payments-provider">Proveedor de prueba</label>
            <select id="payments-provider" value={proveedor} onChange={event => setProveedor(event.target.value)}>
              <option value="stripe">Stripe{config?.stripe.disponible ? "" : " · no disponible"}</option>
              <option value="paypal">PayPal Sandbox{config?.paypal.disponible ? "" : " · no disponible"}</option>
            </select>
            {!disponible && config && <p className="payments-note">Este proveedor no está disponible. Selecciona otro o consulta con la administración.</p>}
            <button type="submit" className="button button-primary payments-checkout" disabled={bloqueado || !disponible || !carrito.items.length || Boolean(carrito.cupon && !totales.cuponValido)}>{ocupado ? "Procesando…" : `Continuar con ${proveedor === "stripe" ? "Stripe" : "PayPal"}`}</button>
          </fieldset>
        </form>
      </section>
    </div>
    <section className="payments-panel payments-orders" aria-labelledby="payments-orders-title">
      <div className="payments-heading"><h2 id="payments-orders-title">Pedidos de práctica</h2><button type="button" className="button button-outline" disabled={bloqueado} onClick={() => ejecutar(async signal => { const lista = await obtenerPedidos(signal); if (!signal.aborted) { setPedidos(lista); setAviso("Listado actualizado."); } })}>Actualizar listado</button></div>
      {!pedidos.length && !cargando && <p className="payments-note">Todavía no hay pedidos.</p>}
      <ul className="payments-order-list">{pedidos.map(pedido => <li key={pedido.id}>
        <div><span className={`payments-status payments-status-${pedido.estado}`}>{estados[pedido.estado] || pedido.estado}</span><h3>Pedido <span className="payments-order-id">{pedido.id}</span></h3><p>{pedido.proveedor === "paypal" ? "PayPal" : "Stripe"} · <time dateTime={pedido.creadoEn}>{new Date(pedido.creadoEn).toLocaleString("es-PE")}</time> · {formatearDinero(pedido.totales.total, pedido.moneda)}</p></div>
        <button type="button" className="button button-outline" disabled={bloqueado} onClick={() => actualizarPedido(pedido.id)} aria-label={`Ver y actualizar pedido ${pedido.id}`}>Ver / actualizar estado</button>
      </li>)}</ul>
    </section>
    {seleccionado && <section className="payments-panel payments-detail" aria-labelledby="payments-detail-title">
      <div className="payments-heading"><h2 id="payments-detail-title">Detalle del pedido</h2><span className={`payments-status payments-status-${seleccionado.estado}`}>{estados[seleccionado.estado] || seleccionado.estado}</span></div>
      <p className="payments-order-id">{seleccionado.id}</p>
      <ul>{seleccionado.items.map(item => <li key={item.id}>{item.nombre} × {item.cantidad} · {formatearDinero(item.precioCentimos * item.cantidad, seleccionado.moneda)}</li>)}</ul>
      <Totales totales={seleccionado.totales} moneda={seleccionado.moneda} />
      {seleccionado.pagadoEn && <p className="payments-note">Pago confirmado: <time dateTime={seleccionado.pagadoEn}>{new Date(seleccionado.pagadoEn).toLocaleString("es-PE")}</time>.</p>}
      {seleccionado.estado === "pendiente" && <p className="payments-notice">El pago todavía no está confirmado. Actualiza el estado antes de iniciar otro checkout.{seleccionado.proveedor === "paypal" && " Si la captura automática falló tras aprobar en PayPal, puedes reintentarla aquí; el servidor verificará la aprobación."}</p>}
      <div className="payments-actions">
        <button type="button" className="button button-outline" disabled={bloqueado} onClick={() => actualizarPedido(seleccionado.id)}>Actualizar estado</button>
        {seleccionado.estado === 'pendiente' && <button type="button" className="button button-outline" disabled={bloqueado} onClick={() => ejecutar(async signal => { const pedido = await cancelarPedido(seleccionado.id, signal); if (!signal.aborted) { aceptarPedido(pedido); setAviso('Pedido cancelado y reserva liberada.'); setRecarga(valor => valor + 1); } })}>Cancelar pedido pendiente</button>}
        {seleccionado.estado === "pendiente" && seleccionado.proveedor === "paypal" && <button type="button" className="button button-outline" disabled={bloqueado} onClick={() => ejecutar(async signal => { const pedido = await capturarPedido(seleccionado.id, signal); if (!signal.aborted) { aceptarPedido(pedido); setAviso(`Estado verificado: ${estados[pedido.estado]}.`); } })}>Verificar aprobación y capturar</button>}
        {["pagado", "reembolsado"].includes(seleccionado.estado) && <a className="button button-outline" href={urlComprobante(seleccionado.id)} download>Descargar comprobante JSON</a>}
        {seleccionado.estado === "pagado" && <button type="button" className="button button-danger" disabled={bloqueado} onClick={() => setConfirmarReembolso(seleccionado.id)}>Reembolsar prueba</button>}
      </div>
      {confirmarReembolso === seleccionado.id && seleccionado.estado === "pagado" && <div className="payments-confirm" role="group" aria-label="Confirmar reembolso de prueba"><p>¿Confirmas el reembolso completo de este pedido de prueba?</p><div className="payments-actions"><button type="button" className="button button-danger" disabled={bloqueado} onClick={() => ejecutar(async signal => { const pedido = await reembolsarPedido(seleccionado.id, signal); if (!signal.aborted) { aceptarPedido(pedido); setConfirmarReembolso(null); setAviso(`Estado verificado: ${estados[pedido.estado]}.`); } })}>Confirmar reembolso</button><button type="button" className="button button-outline" disabled={bloqueado} onClick={() => setConfirmarReembolso(null)}>Volver</button></div></div>}
    </section>}
  </div>;
}
