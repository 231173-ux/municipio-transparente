import { presupuestos, obras, documentos } from "./dashboard.js";
export function crearDatosIniciales() {
  return {
    presupuestos: presupuestos.map(item => ({
      ...item,
      descripcion: `Asignación de recursos para ${item.categoria.toLowerCase()}.`
    })),
    obras: obras.map((item, indice) => ({
      ...item,
      presupuesto: [2400000, 980000, 2020000, 500000, 1800000][indice],
      categoria: ["Infraestructura vial", "Espacios públicos", "Saneamiento", "Infraestructura vial", "Equipamiento urbano"][indice],
      descripcion: "Consulta la inversión, la ubicación y el avance físico de esta obra, junto con su estado de ejecución.",
      visual: ["road", "park", "water", "road", "building"][indice]
    })),
    contrataciones: [{
      id: 1,
      anio: 2026,
      nombre: "Suministro de materiales para vías",
      codigo: "PROC-2026-001",
      categoria: "Bienes",
      proveedor: "Proveedor A",
      monto: 420000,
      estado: "Adjudicada",
      fecha: "2026-09-01",
      descripcion: "Proceso de adquisición de materiales para mantenimiento vial.",
      publicado: true
    }, {
      id: 2,
      anio: 2026,
      nombre: "Mantenimiento de espacios públicos",
      codigo: "PROC-2026-002",
      categoria: "Servicios",
      proveedor: "Por definir",
      monto: 180000,
      estado: "En convocatoria",
      fecha: "2026-09-12",
      descripcion: "Convocatoria para el cuidado de parques y áreas comunes.",
      publicado: true
    }, {
      id: 3,
      anio: 2026,
      nombre: "Supervisión de infraestructura de agua",
      codigo: "PROC-2026-003",
      categoria: "Consultoría",
      proveedor: "Proveedor B",
      monto: 95000,
      estado: "Finalizada",
      fecha: "2026-08-20",
      descripcion: "Servicio de supervisión de un proyecto de saneamiento.",
      publicado: true
    }, {
      id: 4,
      anio: 2025,
      nombre: "Equipamiento del mercado municipal",
      codigo: "PROC-2025-001",
      categoria: "Bienes",
      proveedor: "Proveedor C",
      monto: 260000,
      estado: "Finalizada",
      fecha: "2025-11-20",
      descripcion: "Adquisición de equipamiento para espacios comerciales.",
      publicado: true
    }, {
      id: 5,
      anio: 2026,
      nombre: "Contratación pendiente de revisión",
      codigo: "PROC-2026-004",
      categoria: "Servicios",
      proveedor: "Por definir",
      monto: 70000,
      estado: "En convocatoria",
      fecha: "2026-09-22",
      descripcion: "Registro en revisión, pendiente de publicación.",
      publicado: false
    }],
    documentos: documentos.map(item => ({
      ...item,
      descripcion: "Documento disponible para consulta y descarga. Revisa su categoría, fecha de publicación y formato.",
      archivoNombre: `documento-${item.id}.${item.formato.toLowerCase()}`
    }))
  };
}
