export const accountRoleLabels = {
  administrador: 'Administrador', ciudadano: 'Ciudadano', gestor_transparencia: 'Gestor de transparencia',
  publicador: 'Publicador', operador_rentas: 'Operador de rentas', tesoreria: 'Tesorería', operador_tramites: 'Operador de trámites',
};

export function validPassword(value) {
  return typeof value === 'string' && value.length >= 12 && value.length <= 128 &&
    /[a-z]/.test(value) && /[A-Z]/.test(value) && /[0-9]/.test(value) && /[^a-zA-Z0-9\s]/.test(value);
}

export function validContact(key, value) {
  if (typeof value !== 'string') return false;
  if (key === 'displayName') return value.length <= 120 && !hasControlCharacters(value);
  if (key === 'email') return value === '' || (value.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value));
  if (key === 'phone') return value === '' || /^\+?[0-9 ()-]{6,30}$/.test(value);
  return false;
}

export function hasControlCharacters(value) {
  return Array.from(value).some(char => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127);
}
