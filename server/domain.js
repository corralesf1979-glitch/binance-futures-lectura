'use strict';
// Dominio: funciones puras. JSON crudo de Binance -> formas (ver README §1) -> texto corto en español.

const NEUTRO_PCT = 0.5;          // |Δ%| < 0.5 => neutro
const FUNDING_NEUTRO_PCT = 0.005; // |funding %| < 0.005 => neutro
const MURO_X_MEDIANA = 3;
const RANGO_MAX_PCT = 1;
const MUROS_POR_LADO = 3;

const num = (x) => Number(x);
const redondear = (x, d) => Math.round(x * 10 ** d) / 10 ** d;

function lectura(cambioPct, umbral = NEUTRO_PCT) {
  if (cambioPct >= umbral) return 'sube';
  if (cambioPct <= -umbral) return 'baja';
  return 'neutro';
}
const cambio = (a, b) => (a === 0 ? 0 : redondear(((b - a) / a) * 100, 2));
const signo = (x) => (x > 0 ? '+' : '') + x;

// UTC-3 fijo (Argentina no usa horario de verano)
function horaART(ms) {
  return new Date(ms - 3 * 3600e3).toISOString().slice(0, 16).replace('T', ' ') + ' ART';
}

function mediana(xs) {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

// ---- Snapshot -------------------------------------------------------------
function snapshot(simbolo, prem, oiRaw, ahoraMs = Date.now()) {
  const mark = redondear(num(prem.markPrice), 4);
  const funding = redondear(num(prem.lastFundingRate) * 100, 4);
  const oi = num(oiRaw.openInterest);
  return {
    simbolo,
    mark,
    funding,
    lecturaFunding: lectura(funding, FUNDING_NEUTRO_PCT),
    proximoFundingART: horaART(prem.nextFundingTime),
    minutosAFunding: Math.max(0, Math.round((prem.nextFundingTime - ahoraMs) / 60000)),
    oi,
    oiUsd: Math.round(oi * mark),
  };
}
function textoSnapshot(s) {
  const quien = s.funding > 0 ? 'longs pagan' : s.funding < 0 ? 'shorts pagan' : 'sin pago';
  const h = Math.floor(s.minutosAFunding / 60), m = s.minutosAFunding % 60;
  const coin = s.simbolo.replace('USDT', '');
  return [
    `${s.simbolo} mark ${s.mark}`,
    `Funding ${signo(s.funding)}% ${s.lecturaFunding} (${quien}); próximo ${s.proximoFundingART} (en ${h}h ${m}m)`,
    `OI ${s.oi} ${coin} (≈ ${(s.oiUsd / 1e9).toFixed(2)}B USD)`,
  ].join('\n');
}

// ---- OI historia ----------------------------------------------------------
function oiHistoria(simbolo, periodo, filas) {
  if (filas.length < 2) throw new Error('Binance devolvió menos de 2 puntos de OI.');
  const a = filas[0], b = filas[filas.length - 1];
  const oiInicial = num(a.sumOpenInterest), oiFinal = num(b.sumOpenInterest);
  const cambioPct = cambio(oiInicial, oiFinal);
  return {
    simbolo, periodo, puntos: filas.length,
    desde: horaART(a.timestamp), hasta: horaART(b.timestamp),
    oiInicial, oiFinal, cambioPct, lectura: lectura(cambioPct),
  };
}
function textoOiHistoria(h) {
  return `${h.simbolo} OI ${h.oiInicial} → ${h.oiFinal} (${signo(h.cambioPct)}%) ${h.lectura} | ${h.puntos}×${h.periodo}, ${h.desde} a ${h.hasta}`;
}

// ---- Posicionamiento ------------------------------------------------------
function ratio(filas) {
  const a = filas[0], b = filas[filas.length - 1];
  const ratioInicial = num(a.longShortRatio), ratioFinal = num(b.longShortRatio);
  const cambioPct = cambio(ratioInicial, ratioFinal);
  return {
    longPctInicial: redondear(num(a.longAccount) * 100, 2),
    longPctFinal: redondear(num(b.longAccount) * 100, 2),
    ratioInicial, ratioFinal, cambioPct, lectura: lectura(cambioPct),
  };
}
function posicionamiento(simbolo, periodo, filasCuentas, filasTop) {
  if (filasCuentas.length < 1 || filasTop.length < 1) throw new Error('Binance devolvió series vacías de long/short.');
  const a = filasCuentas[0], b = filasCuentas[filasCuentas.length - 1];
  return {
    simbolo, periodo, puntos: filasCuentas.length,
    desde: horaART(a.timestamp), hasta: horaART(b.timestamp),
    cuentas: ratio(filasCuentas), top: ratio(filasTop),
  };
}
function textoPosicionamiento(p) {
  const l = (n, r) => `${n} long ${r.longPctFinal}% ratio ${r.ratioFinal} (${signo(r.cambioPct)}%) ${r.lectura}`;
  const div = p.cuentas.longPctFinal > 50 !== p.top.longPctFinal > 50 ? ' | divergen: cuentas y top del lado opuesto' : '';
  return `${p.simbolo} ${p.periodo} (${p.puntos} pts)\n${l('Cuentas', p.cuentas)}\n${l('Top traders', p.top)}${div}`;
}

// ---- Flujo agresor --------------------------------------------------------
function flujoAgresor(simbolo, periodo, filas) {
  if (filas.length < 1) throw new Error('Binance devolvió una serie vacía de flujo agresor.');
  const compras = filas.reduce((s, f) => s + num(f.buyVol), 0);
  const ventas = filas.reduce((s, f) => s + num(f.sellVol), 0);
  const r = ventas === 0 ? 0 : compras / ventas;
  const cambioPct = ventas === 0 ? 0 : redondear((r - 1) * 100, 2);
  const a = filas[0], b = filas[filas.length - 1];
  return {
    simbolo, periodo, puntos: filas.length,
    desde: horaART(a.timestamp), hasta: horaART(b.timestamp),
    compras: redondear(compras, 2), ventas: redondear(ventas, 2), ratio: redondear(r, 4),
    ratioInicial: num(a.buySellRatio), ratioFinal: num(b.buySellRatio),
    cambioPct, lectura: lectura(cambioPct),
  };
}
function textoFlujo(f) {
  return `${f.simbolo} flujo agresor ${f.periodo}×${f.puntos}: compras ${f.compras} vs ventas ${f.ventas} (ratio ${f.ratio}, ${signo(f.cambioPct)}%) ${f.lectura} | último punto ${f.ratioFinal}`;
}

// ---- Libro ----------------------------------------------------------------
function libro(simbolo, depth) {
  const bids = depth.bids.map(([p, q]) => ({ p: num(p), q: num(q) }));
  const asks = depth.asks.map(([p, q]) => ({ p: num(p), q: num(q) }));
  if (!bids.length || !asks.length) throw new Error('Libro vacío.');
  const mid = (bids[0].p + asks[0].p) / 2;
  // el rango efectivo no puede exceder lo que cubren los niveles recibidos (simétrico)
  const cubreBid = ((mid - bids[bids.length - 1].p) / mid) * 100;
  const cubreAsk = ((asks[asks.length - 1].p - mid) / mid) * 100;
  const rangoPct = redondear(Math.min(RANGO_MAX_PCT, cubreBid, cubreAsk), 3);
  const lo = mid * (1 - rangoPct / 100), hi = mid * (1 + rangoPct / 100);
  const b = bids.filter((x) => x.p >= lo), a = asks.filter((x) => x.p <= hi);
  const med = mediana([...b, ...a].map((x) => x.q));
  const umbral = med * MURO_X_MEDIANA;
  const muros = (lado) => lado
    .filter((x) => x.q >= umbral)
    .sort((x, y) => y.q - x.q)
    .slice(0, MUROS_POR_LADO)
    .map((x) => ({
      precio: x.p, cantidad: redondear(x.q, 3), notionalUsd: Math.round(x.p * x.q),
      distanciaPct: redondear(((x.p - mid) / mid) * 100, 3),
    }));
  const bidTotal = b.reduce((s, x) => s + x.q, 0), askTotal = a.reduce((s, x) => s + x.q, 0);
  const desbalancePct = askTotal === 0 ? 0 : redondear((bidTotal / askTotal - 1) * 100, 2);
  return {
    simbolo, mid: redondear(mid, 4), rangoPct,
    bidTotal: redondear(bidTotal, 2), askTotal: redondear(askTotal, 2),
    desbalancePct, lectura: lectura(desbalancePct),
    medianaNivel: redondear(med, 4), umbralMuro: redondear(umbral, 4),
    bids: muros(b), asks: muros(a),
  };
}
function textoLibro(l) {
  const fmt = (m) => m.length ? m.map((x) => `${x.precio} (${x.cantidad}, ${signo(x.distanciaPct)}%)`).join(', ') : 'sin muros';
  return [
    `${l.simbolo} mid ${l.mid} | rango ±${l.rangoPct}% | bids ${l.bidTotal} vs asks ${l.askTotal} (${signo(l.desbalancePct)}%) ${l.lectura}`,
    `Muros bid: ${fmt(l.bids)}`,
    `Muros ask: ${fmt(l.asks)}`,
  ].join('\n');
}

module.exports = {
  NEUTRO_PCT, lectura, horaART, mediana,
  snapshot, textoSnapshot, oiHistoria, textoOiHistoria,
  posicionamiento, textoPosicionamiento, flujoAgresor, textoFlujo, libro, textoLibro,
};
