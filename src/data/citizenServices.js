import { normalizar } from '../utils/formatters.js';

export const citizenServices = [
  {
    title: 'Consultar y pagar obligaciones', to: '/mi-cuenta/obligaciones', icon: 'card',
    detail: 'Impuesto predial y arbitrios municipales',
    keywords: 'consultar ver mis pagar pago deuda deudas impuestos tributos saldo vencimiento predial tarjeta paypal',
  },
  {
    title: 'Revisar pagos y constancias', to: '/mi-cuenta/pagos', icon: 'receipt',
    detail: 'Historial y comprobantes de pago',
    keywords: 'predial arbitrios descargar comprobante recibo recibos constancia ver consultar mis pagos',
  },
  {
    title: 'Gestionar mis trámites', to: '/mi-cuenta/tramites', icon: 'briefcase',
    detail: 'Presentación y seguimiento de expedientes',
    keywords: 'ver iniciar tramite solicitud administrativa consultar estado expediente subsanar',
  },
  {
    title: 'Solicitar información pública', to: '/acceso-informacion', icon: 'file',
    detail: 'Solicitud y seguimiento sin iniciar sesión',
    keywords: 'acceso saber pedir datos informacion publica seguimiento solicitud codigo clave gratuita',
  },
];

const destinations = [
  { title:'Recuperar el acceso a mi cuenta', detail:'Ayuda para restablecer la contraseña', icon:'user', to:'/login?ayuda=acceso', keywords:'perdi olvidé olvide contraseña clave recuperar acceso' },
  ...citizenServices,
  { title: 'Servicios y requisitos', detail: 'Catálogo de trámites y conceptos de cobro', icon: 'building', to: '/servicios', keywords: 'requisitos servicios tarifas' },
  { title: 'Ingresos municipales', detail: 'Recaudación y saldos pendientes', icon: 'chart', to: '/transparencia/ingresos', keywords: 'recaudacion ingresos cobros' },
];

export function findServices(query) {
  const words = normalizar(query).split(/[^a-z0-9]+/).filter(word =>
    word.length >= 3 && !/^\d{4}$/.test(word) && !['como','los','las','mis','del','para','una','que','puedo','quiero','por','con','donde'].includes(word));
  if (!words.length) return [];
  return destinations.filter(item => {
    const terms = normalizar([item.title, item.detail, item.keywords].join(' ')).split(' ');
    return words.every(word => terms.some(term => term.startsWith(word)));
  });
}

export function citizenDestination(path) {
  const known = citizenServices.some(item => item.to === path && path.startsWith('/mi-cuenta/')) ||
    path === '/mi-cuenta/perfil' || /^\/mi-cuenta\/pagos\/[a-f0-9-]{36}(?:\?resultado=(?:exito|cancelado))?$/i.test(path);
  return known ? path : '/mi-cuenta';
}
