const formatoMoneda = new Intl.NumberFormat("es-PE", {
  style: "currency",
  currency: "PEN",
  maximumFractionDigits: 0
});
const formatoPorcentaje = new Intl.NumberFormat("es-PE", {
  maximumFractionDigits: 1
});
const formatoFecha = new Intl.DateTimeFormat("es-PE", {
  day: "2-digit",
  month: "short",
  year: "numeric",
  timeZone: "UTC"
});

export const moneda = valor => formatoMoneda.format(valor);
export const porcentaje = valor => formatoPorcentaje.format(valor);
export const fechaCorta = fecha => formatoFecha.format(new Date(`${fecha}T00:00:00Z`));
export const normalizar = texto => String(texto ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
export const tituloRegistro = registro => registro.nombre || registro.titulo || registro.categoria;
export function coincideBusqueda(registro, consulta, modulo = '') {
  const pedido = normalizar(consulta);
  if (pedido.includes('en ejecucion') && normalizar(registro.estado)!=='en ejecucion') return false;
  const year=pedido.match(/\b(?:19|20)\d{2}\b/)?.[0];
  if (year && String(registro.anio)!==year) return false;
  const texto = normalizar([modulo, registro.anio, registro.estado, registro.nombre, registro.titulo,
    registro.categoria, registro.ubicacion, registro.proveedor, registro.codigo, registro.descripcion].filter(Boolean).join(' '));
  const terminos = normalizar(consulta).split(/[^a-z0-9]+/).filter(t=>t && !['en','del','las','el','de','la','los'].includes(t));
  return terminos.every(t=>texto.includes(t));
}
export const calcularEjecucion = (asignado, ejecutado) => asignado > 0 ? ejecutado / asignado * 100 : 0;
