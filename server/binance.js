'use strict';
// Capa HTTP mínima: solo GET, solo rutas en lista blanca, timeout 8 s, errores en español.

const TIMEOUT_MS = 8000;
const RUTAS = new Set([
  '/fapi/v1/premiumIndex',
  '/fapi/v1/openInterest',
  '/fapi/v1/depth',
  '/futures/data/openInterestHist',
  '/futures/data/globalLongShortAccountRatio',
  '/futures/data/topLongShortPositionRatio',
  '/futures/data/takerlongshortRatio',
]);

class ErrorUsuario extends Error {}

function base() {
  return (process.env.BINANCE_FAPI_BASE || 'https://fapi.binance.com').replace(/\/+$/, '');
}

async function get(ruta, params) {
  if (!RUTAS.has(ruta)) throw new ErrorUsuario(`Ruta no permitida: ${ruta}`);
  const url = `${base()}${ruta}?${new URLSearchParams(params)}`;
  let res;
  try {
    res = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS), headers: { accept: 'application/json' } });
  } catch (e) {
    if (e && (e.name === 'TimeoutError' || e.name === 'AbortError')) {
      throw new ErrorUsuario(`Binance no respondió en ${TIMEOUT_MS / 1000} s (timeout). Reintentá en unos segundos.`);
    }
    throw new ErrorUsuario(`No se pudo conectar con Binance (${(e.cause && e.cause.code) || e.message}).`);
  }
  if (res.status === 451 || res.status === 403) {
    throw new ErrorUsuario(
      `Binance bloqueó la consulta (HTTP ${res.status}): probable restricción geográfica o de IP del servidor. ` +
      'Probá desde otra red/VPN o definí BINANCE_FAPI_BASE con un espejo permitido.');
  }
  if (res.status === 429 || res.status === 418) {
    throw new ErrorUsuario(`Binance limitó las peticiones (HTTP ${res.status}). Esperá un momento y reintentá.`);
  }
  if (!res.ok) throw new ErrorUsuario(`Binance respondió HTTP ${res.status}.`);
  try {
    return await res.json();
  } catch {
    throw new ErrorUsuario('Binance devolvió una respuesta que no es JSON.');
  }
}

module.exports = { get, ErrorUsuario, TIMEOUT_MS };
