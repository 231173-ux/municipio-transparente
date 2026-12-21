const texto = (nombre, etiqueta, extra = {}) => ({
  nombre,
  etiqueta,
  tipo: "text",
  ...extra
});
const numero = (nombre, etiqueta, max = 1000000000000) => ({
  nombre,
  etiqueta,
  tipo: "number",
  min: 0,
  max,
  step: "0.01"
});
const opciones = (nombre, etiqueta, valores) => ({
  nombre,
  etiqueta,
  tipo: "select",
  valores
});
export const camposModulo = {
  presupuestos: [texto("categoria", "Categoría"), numero("asignado", "Presupuesto asignado (S/)"), numero("ejecutado", "Presupuesto ejecutado (S/)")],
  obras: [texto("nombre", "Nombre de la obra"), texto("categoria", "Categoría"), texto("ubicacion", "Ubicación"), numero("presupuesto", "Presupuesto de la obra (S/)"), {
    ...numero("avance", "Avance físico (%)", 100),
    step: "1"
  }, opciones("estado", "Estado de la obra", ["Planificada", "En ejecución", "Finalizada"]), opciones("visual", "Ilustración", ["road", "park", "water", "building"])],
  contrataciones: [texto("nombre", "Nombre del proceso"), texto("codigo", "Código del proceso"), opciones("categoria", "Categoría", ["Bienes", "Servicios", "Consultoría"]), texto("proveedor", "Proveedor"), numero("monto", "Monto del proceso (S/)"), opciones("estado", "Estado del proceso", ["En convocatoria", "Adjudicada", "Finalizada"]), {
    nombre: "fecha",
    etiqueta: "Fecha de publicación",
    tipo: "date"
  }],
  documentos: [texto("titulo", "Título del documento"), texto("categoria", "Categoría"), {
    nombre: "fecha",
    etiqueta: "Fecha de publicación",
    tipo: "date"
  }]
};
export function valoresIniciales(clave, registro) {
  if (registro) return {
    ...registro
  };
  const hoy = new Date();
  const fecha = `${hoy.getFullYear()}-${String(hoy.getMonth() + 1).padStart(2, "0")}-${String(hoy.getDate()).padStart(2, "0")}`;
  return {
    anio: hoy.getFullYear(),
    publicado: false,
    descripcion: "",
    ...Object.fromEntries(camposModulo[clave].map(campo => [campo.nombre, campo.tipo === "select" ? campo.valores[0] : campo.tipo === "date" ? fecha : campo.tipo === "number" ? 0 : ""]))
  };
}
export function validarRegistro(clave, valores) {
  if ([...camposModulo[clave].filter(campo => campo.tipo === 'text').map(campo => valores[campo.nombre]), valores.descripcion].some(valor => typeof valor === 'string' && /[<>]/.test(valor))) return 'Utiliza texto sin etiquetas HTML.';
  if (camposModulo[clave].some(campo => campo.tipo === "text" && String(valores[campo.nombre] ?? "").length > 180)) return "Los campos de texto admiten como máximo 180 caracteres.";
  if ((valores.descripcion || "").length > 1200) return "La descripción admite como máximo 1200 caracteres.";
  if (camposModulo[clave].some(campo => campo.tipo === "select" && !campo.valores.includes(valores[campo.nombre]))) return "Selecciona una opción válida en los campos desplegables.";
  if (valores.fecha && (!/^\d{4}-\d{2}-\d{2}$/.test(valores.fecha) || !Number.isFinite(Date.parse(valores.fecha)) || new Date(valores.fecha).toISOString().slice(0, 10) !== valores.fecha)) return "La fecha de publicación no es válida.";
  if (clave === "obras" && !Number.isInteger(Number(valores.avance))) return "El avance físico debe ser un porcentaje entero.";
  if (camposModulo[clave].some(campo => campo.tipo !== "number" && !String(valores[campo.nombre] ?? "").trim())) return "Completa los campos obligatorios sin dejar solo espacios.";
  if (!Number.isInteger(Number(valores.anio)) || Number(valores.anio) < 2000 || Number(valores.anio) > 2100) return "El año debe estar entre 2000 y 2100.";
  if (camposModulo[clave].some(campo => campo.tipo === "number" && (!Number.isFinite(Number(valores[campo.nombre])) || Number(valores[campo.nombre]) < campo.min || Number(valores[campo.nombre]) > campo.max))) return "Revisa los montos y porcentajes. Deben estar dentro de los límites indicados.";
  if (clave === "presupuestos" && Number(valores.ejecutado) > Number(valores.asignado)) return "El monto ejecutado no puede superar al presupuesto asignado.";
  if (clave === "obras" && valores.estado === "Finalizada" && Number(valores.avance) !== 100) return "Una obra finalizada debe tener 100 % de avance.";
  if (valores.fecha && Number(valores.fecha.slice(0, 4)) !== Number(valores.anio)) return "El año de consulta debe coincidir con el año de la fecha de publicación.";
  if (clave === "documentos" && !valores.archivo && !valores.archivoUrl) return "Selecciona un archivo para el documento.";
  return "";
}
