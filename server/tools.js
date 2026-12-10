'use strict';
const { get, ErrorUsuario } = require('./binance');
const d = require('./domain');

const SIMBOLOS = ['BTCUSDT', 'ETHUSDT'];
const PERIODOS = ['5m', '15m', '1h'];
const VENTANA = 12; // puntos para posicionamiento y flujo_agresor

function simbolo(v) {
  const s = String(v ?? '').toUpperCase().replace('/', '').trim();
  if (!SIMBOLOS.includes(s)) throw new ErrorUsuario(`Símbolo no permitido: ${v ?? '(vacío)'}. Usá BTCUSDT o ETHUSDT.`);
  return s;
}
function periodo(v) {
  const p = String(v ?? '').trim();
  if (!PERIODOS.includes(p)) throw new ErrorUsuario(`Período inválido: ${v ?? '(vacío)'}. Usá 5m, 15m o 1h.`);
  return p;
}
function cantidad(v) {
  if (v === undefined || v === null) return 12;
  if (!Number.isInteger(v) || v < 1) throw new ErrorUsuario(`Cantidad inválida: ${v}. Debe ser un entero entre 1 y 500.`);
  return Math.min(v, 500);
}

const propSimbolo = { type: 'string', enum: SIMBOLOS, description: 'BTCUSDT o ETHUSDT' };
const propPeriodo = { type: 'string', enum: PERIODOS, description: 'Período de las velas: 5m, 15m o 1h' };

const tools = [
  {
    name: 'snapshot',
    description: 'Precio mark, funding actual, próximo funding (ART) y open interest actual de BTCUSDT/ETHUSDT en Binance Futures.',
    inputSchema: { type: 'object', properties: { simbolo: propSimbolo }, required: ['simbolo'], additionalProperties: false },
    async run(a) {
      const s = simbolo(a.simbolo);
      const [prem, oi] = await Promise.all([
        get('/fapi/v1/premiumIndex', { symbol: s }),
        get('/fapi/v1/openInterest', { symbol: s }),
      ]);
      const data = d.snapshot(s, prem, oi);
      return { text: d.textoSnapshot(data), data };
    },
  },
  {
    name: 'oi_historia',
    description: 'Variación del open interest en una ventana (cantidad puntos del período). Neutro si |Δ| < 0.5%.',
    inputSchema: {
      type: 'object',
      properties: {
        simbolo: propSimbolo, periodo: propPeriodo,
        cantidad: { type: 'integer', minimum: 1, maximum: 500, default: 12, description: 'Cantidad de puntos (default 12, máx 500)' },
      },
      required: ['simbolo', 'periodo'], additionalProperties: false,
    },
    async run(a) {
      const s = simbolo(a.simbolo), p = periodo(a.periodo), n = cantidad(a.cantidad);
      const filas = await get('/futures/data/openInterestHist', { symbol: s, period: p, limit: String(n) });
      const data = d.oiHistoria(s, p, filas);
      return { text: d.textoOiHistoria(data), data };
    },
  },
  {
    name: 'posicionamiento',
    description: 'Ratio long/short de cuentas y de top traders (por posición) sobre los últimos 12 puntos; cambio primer vs último punto.',
    inputSchema: { type: 'object', properties: { simbolo: propSimbolo, periodo: propPeriodo }, required: ['simbolo', 'periodo'], additionalProperties: false },
    async run(a) {
      const s = simbolo(a.simbolo), p = periodo(a.periodo);
      const q = { symbol: s, period: p, limit: String(VENTANA) };
      const [cuentas, top] = await Promise.all([
        get('/futures/data/globalLongShortAccountRatio', q),
        get('/futures/data/topLongShortPositionRatio', q),
      ]);
      const data = d.posicionamiento(s, p, cuentas, top);
      return { text: d.textoPosicionamiento(data), data };
    },
  },
  {
    name: 'flujo_agresor',
    description: 'Compras vs ventas a mercado (taker) agregadas sobre los últimos 12 puntos del período.',
    inputSchema: { type: 'object', properties: { simbolo: propSimbolo, periodo: propPeriodo }, required: ['simbolo', 'periodo'], additionalProperties: false },
    async run(a) {
      const s = simbolo(a.simbolo), p = periodo(a.periodo);
      const filas = await get('/futures/data/takerlongshortRatio', { symbol: s, period: p, limit: String(VENTANA) });
      const data = d.flujoAgresor(s, p, filas);
      return { text: d.textoFlujo(data), data };
    },
  },
  {
    name: 'libro',
    description: 'Muros grandes de bid/ask cerca del precio (nivel ≥ 3× la mediana, dentro de ±1% del mid o lo que cubran los 1000 niveles; top 3 por lado).',
    inputSchema: { type: 'object', properties: { simbolo: propSimbolo }, required: ['simbolo'], additionalProperties: false },
    async run(a) {
      const s = simbolo(a.simbolo);
      const depth = await get('/fapi/v1/depth', { symbol: s, limit: '1000' });
      const data = d.libro(s, depth);
      return { text: d.textoLibro(data), data };
    },
  },
];

module.exports = { tools, SIMBOLOS, PERIODOS };
