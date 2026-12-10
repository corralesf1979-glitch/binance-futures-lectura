'use strict';
const assert = require('node:assert/strict');
const d = require('../server/domain');
// umbral neutro
assert.equal(d.lectura(0.49), 'neutro'); assert.equal(d.lectura(-0.49), 'neutro');
assert.equal(d.lectura(0.5), 'sube'); assert.equal(d.lectura(-0.5), 'baja');
// ART = UTC-3
assert.equal(d.horaART(Date.UTC(2026, 11, 10, 16, 0)), '2026-12-10 13:00 ART');
// muro: libro sintético, mid 100, niveles de 1 salvo bid 99.5 (10) y ask 100.6 (4, <3x10? no: mediana=1 => 3 umbral)
const bids = [], asks = [];
for (let i = 0; i < 300; i++) { bids.push([(99.9 - i * 0.01).toFixed(2), '1']); asks.push([(100.1 + i * 0.01).toFixed(2), '1']); }
bids[40][1] = '10'; asks[20][1] = '3'; asks[21][1] = '2.9';
const l = d.libro('BTCUSDT', { bids, asks });
assert.equal(l.medianaNivel, 1); assert.equal(l.umbralMuro, 3);
assert.deepEqual(l.bids.map((m) => m.cantidad), [10]);
assert.deepEqual(l.asks.map((m) => m.cantidad), [3]);   // 3 >= 3x1 entra, 2.9 no
assert.ok(l.rangoPct <= 1 && l.rangoPct > 0.9);          // 300 niveles ≈ ±3% > 1% => tope 1%
// flujo: ratio agregado
const f = d.flujoAgresor('BTCUSDT', '5m', [{ buyVol: '100', sellVol: '100', buySellRatio: '1', timestamp: 0 }, { buyVol: '102', sellVol: '100', buySellRatio: '1.02', timestamp: 300000 }]);
assert.equal(f.cambioPct, 1); assert.equal(f.lectura, 'sube');
console.log('domain.test.js ok');
