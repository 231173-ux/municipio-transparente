import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { usePortal } from '../context/PortalContext';
const base = (import.meta.env.VITE_API_URL || '/api').replace(/\/+$/, '');
export const API_ROOT = base.endsWith('/v1') ? base : `${base}/v1`;
export const municipalUrl = path => `${API_ROOT}${path}`;
export async function municipalRequest(path, {
  body,
  signal,
  headers,
  signedReceipt = false,
  ...options
} = {}) {
  const timeout = AbortSignal.timeout(20000);
  let response;
  try {
    response = await fetch(municipalUrl(path), {
      ...options,
      credentials: 'include',
      headers: {
        ...(body === undefined ? {} : {
          'Content-Type': 'application/json'
        }),
        ...headers
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout
    });
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new Error(timeout.aborted ? 'Tiempo de espera agotado. Puedes reintentar.' : 'No se pudo conectar con el servidor.', {
      cause: error
    });
  }
  const result = await response.json().catch(() => null);
  if (!response.ok) {
    const error = new Error(result?.error?.mensaje || (response.status === 401 ? 'La sesión ha caducado.' : response.status === 403 ? 'No tienes permiso para esta operación.' : 'No se pudo completar la operación.'));
    error.status = response.status;
    throw error;
  }
  if (signedReceipt && typeof result?.payload === 'string') return {
    data: result
  };
  if (!result || !Object.hasOwn(result, 'data')) throw new Error('Respuesta del servidor no válida.');
  return result;
}
export function useMunicipalResource(path) {
  const [state, setState] = useState(null);
  const [version, setVersion] = useState(0);
  const {
    invalidarSesion
  } = usePortal();
  const navigate = useNavigate();
  const handleError = useCallback(error => {
    if (error.status === 401) {
      invalidarSesion();
      navigate('/login', {
        replace: true
      });
    }
    return error.message;
  }, [invalidarSesion, navigate]);
  useEffect(() => {
    const controller = new AbortController();
    if (path) {
      municipalRequest(path, {
        signal: controller.signal
      }).then(({
        data, pagination
      }) => {
        if (!controller.signal.aborted) setState({
          data, pagination,
          path,
          version,
          error: ''
        });
      }).catch(error => {
        if (!controller.signal.aborted) setState({
          data: null,
          path,
          version,
          error: handleError(error)
        });
      });
    }
    return () => controller.abort();
  }, [path, version, handleError]);
  const loading = Boolean(path) && (!state || state.path !== path || state.version !== version);
  return {
    data: loading ? null : state?.data,
    pagination: loading ? null : state?.pagination,
    error: loading ? '' : state?.error,
    loading,
    refresh: () => setVersion(value => value + 1),
    handleError
  };
}
export function useMunicipalList(path, initialFilters = {}) {
  const [filters, setFilters] = useState(initialFilters);
  const [offset, setOffset] = useState(0);
  const limit = 20;
  const params = new URLSearchParams({ ...filters, limit: String(limit), offset: String(offset) });
  const resource = useMunicipalResource(`${path}?${params}`);
  return { ...resource, path, filters, offset, limit,
    apply(values) { setFilters(Object.fromEntries(Object.entries(values).map(([key,value]) => [key,value.trim()]).filter(([,value]) => value))); setOffset(0); },
    clear() { setFilters({}); setOffset(0); },
    previous() { setOffset(value => Math.max(0,value-limit)); },
    next() { if (resource.pagination?.hasMore) setOffset(value => value+limit); }
  };
}
export const money = cents => Number.isSafeInteger(cents) ? new Intl.NumberFormat('es-PE', {
  style: 'currency',
  currency: 'PEN'
}).format(cents / 100) : '—';
export const date = value => value && !Number.isNaN(new Date(value).getTime()) ? new Date(value).toLocaleString('es-PE') : '—';
export function solesToCents(value) {
  if (!/^\d+(\.\d{1,2})?$/.test(value)) throw new Error('Usa un importe positivo con un máximo de dos decimales.');
  const [whole, decimals = ''] = value.split('.');
  const cents = Number(whole) * 100 + Number(decimals.padEnd(2, '0'));
  if (!Number.isSafeInteger(cents) || cents <= 0 || cents > 1e9) throw new Error('El importe debe ser mayor que cero y como máximo S/ 10 000 000.');
  return cents;
}
