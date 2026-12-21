// Solo adapta los textos de la carga inicial. Conserva los documentos y versiones en MySQL.
const originalBasis = 'SIMULACIÓN ACADÉMICA. Sin ordenanza, tarifa ni valor oficial. Importes ficticios precalculados; no se habilitan cobros reales.';

export function legalReference(value) {
  return !value || value === originalBasis ? 'Sin norma oficial asociada. Información referencial.' : value;
}

export function serviceInfo(service) {
  if (service.legalBasis !== originalBasis) return service;
  const defaults = {
    ACCESO_INFORMACION: {
      description: 'Pide documentos o información sobre la gestión municipal sin crear una cuenta.',
      requirements: ['Indica el tema y el periodo que te interesa.', 'Guarda el identificador y la clave de seguimiento.'],
    },
    SOLICITUD_GENERAL: {
      description: 'Presenta una solicitud y consulta las observaciones desde tu cuenta ciudadana.',
      requirements: ['Escribe un asunto y describe lo que solicitas.', 'Revisa el expediente en Mis trámites.'],
    },
  };
  return { ...service, ...defaults[service.code], timeframe: null };
}
