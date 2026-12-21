// Datos ficticios en memoria. Los borradores se excluyen de la vista pública.
export const presupuestos = [{
  id: 1,
  anio: 2026,
  categoria: "Infraestructura",
  asignado: 5400000,
  ejecutado: 3510000,
  publicado: true
}, {
  id: 2,
  anio: 2026,
  categoria: "Servicios públicos",
  asignado: 3200000,
  ejecutado: 2400000,
  publicado: true
}, {
  id: 3,
  anio: 2026,
  categoria: "Desarrollo social",
  asignado: 2100000,
  ejecutado: 1260000,
  publicado: true
}, {
  id: 4,
  anio: 2026,
  categoria: "Gestión municipal",
  asignado: 1800000,
  ejecutado: 1170000,
  publicado: true
}, {
  id: 5,
  anio: 2026,
  categoria: "Reserva en revisión",
  asignado: 900000,
  ejecutado: 0,
  publicado: false
}, {
  id: 6,
  anio: 2025,
  categoria: "Infraestructura",
  asignado: 4800000,
  ejecutado: 4320000,
  publicado: true
}, {
  id: 7,
  anio: 2025,
  categoria: "Servicios públicos",
  asignado: 2700000,
  ejecutado: 2565000,
  publicado: true
}, {
  id: 8,
  anio: 2025,
  categoria: "Desarrollo social",
  asignado: 1900000,
  ejecutado: 1615000,
  publicado: true
}];
export const obras = [{
  id: 1,
  anio: 2026,
  nombre: "Mejoramiento de vías del barrio Central",
  ubicacion: "Sector Centro",
  avance: 68,
  estado: "En ejecución",
  publicado: true
}, {
  id: 2,
  anio: 2026,
  nombre: "Renovación del parque Las Flores",
  ubicacion: "Sector Norte",
  avance: 42,
  estado: "En ejecución",
  publicado: true
}, {
  id: 3,
  anio: 2026,
  nombre: "Ampliación de la red de agua potable",
  ubicacion: "Sector Sur",
  avance: 100,
  estado: "Finalizada",
  publicado: true
}, {
  id: 4,
  anio: 2026,
  nombre: "Proyecto de obra en revisión",
  ubicacion: "Sector Este",
  avance: 0,
  estado: "Planificada",
  publicado: false
}, {
  id: 5,
  anio: 2025,
  nombre: "Rehabilitación del mercado municipal",
  ubicacion: "Sector Centro",
  avance: 100,
  estado: "Finalizada",
  publicado: true
}];

// Metadatos iniciales. El repositorio carga sus archivos desde backend/assets/.
export const documentos = [{
  id: 1,
  anio: 2026,
  titulo: "Reporte de ejecución presupuestal — agosto",
  categoria: "Presupuesto",
  fecha: "2026-09-15",
  formato: "PDF",
  publicado: true
}, {
  id: 2,
  anio: 2026,
  titulo: "Informe de seguimiento de obras",
  categoria: "Obras",
  fecha: "2026-09-10",
  formato: "PDF",
  publicado: true
}, {
  id: 3,
  anio: 2026,
  titulo: "Relación de contrataciones — agosto",
  categoria: "Contrataciones",
  fecha: "2026-09-05",
  formato: "XLSX",
  publicado: true
}, {
  id: 4,
  anio: 2026,
  titulo: "Informe pendiente de publicación",
  categoria: "Presupuesto",
  fecha: "2026-09-20",
  formato: "DOCX",
  publicado: false
}, {
  id: 5,
  anio: 2025,
  titulo: "Memoria anual de gestión 2025",
  categoria: "Gestión",
  fecha: "2025-12-30",
  formato: "PDF",
  publicado: true
}];
