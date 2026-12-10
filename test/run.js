'use strict';
// Pruebas offline: servidor HTTP falso que sirve fixtures reales grabados + casos de error.
// Lanza el servidor MCP real por stdio con BINANCE_FAPI_BASE apuntando al falso.
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { rpc } = require('./rpc');

const FX = path.join(__dirname, 'fixtures');
const mapa = {
  '/fapi/v1/premiumIndex': 'premiumIndex', '/fapi/v1/openInterest': 'openInterest',
  '/futures/data/openInterestHist': 'openInterestHist',
  '/futures/data/globalLongShortAccountRatio': 'globalLongShortAccountRatio',
  '/futures/data/topLongShortPositionRatio': 'topLongShortPositionRatio',
  '/futures/data/takerlongshortRatio': 'takerlongshortRatio', '/fapi/v1/depth': 'depth',
};
let modo = 'ok';
const pedidos = [];
const srv = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  pedidos.push(req.url);
  if (modo === '451') { res.statusCode = 451; return res.end('{"msg":"geo"}'); }
  if (modo === '429') { res.statusCode = 429; return res.end('{}'); }
  if (modo === '500') { res.statusCode = 500; return res.end('x'); }
  if (modo === 'colgado') return; // nunca responde -> timeout 8 s
  const f = path.join(FX, `${u.searchParams.get('symbol')}.${mapa[u.pathname]}.json`);
  if (!mapa[u.pathname] || !fs.existsSync(f)) { res.statusCode = 404; return res.end('{}'); }
  res.setHeader('content-type', 'application/json'); res.end(fs.readFileSync(f));
});

(async () => {
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${srv.address().port}`;
  const child = spawn('node', [path.join(__dirname, '..', 'server', 'index.js')], {
    env: { ...process.env, BINANCE_FAPI_BASE: base }, stdio: ['pipe', 'pipe', 'inherit'],
  });
  const call = rpc(child);
  const tool = async (name, args) => (await call('tools/call', { name, arguments: args })).result;
  let n = 0; const t = (nombre, fn) => fn().then(() => console.log('ok  ', nombre), (e) => { console.log('FAIL', nombre, '\n    ', e.message); process.exitCode = 1; }).finally(() => n++);

  const init = await call('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '0' } });
  child.stdin.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) + '\n');
  await t('initialize', async () => { assert.equal(init.result.serverInfo.name, 'binance-futures-lectura'); assert.ok(init.result.capabilities.tools); });
  await t('tools/list = 5 tools', async () => {
    const l = (await call('tools/list', {})).result.tools.map((x) => x.name);
    assert.deepEqual(l, ['snapshot', 'oi_historia', 'posicionamiento', 'flujo_agresor', 'libro']);
  });
  await t('método desconocido -> -32601', async () => assert.equal((await call('foo/bar', {})).error.code, -32601));

  for (const s of ['BTCUSDT', 'ETHUSDT']) {
    for (const [name, args] of [['snapshot', { simbolo: s }], ['oi_historia', { simbolo: s, periodo: '5m' }],
      ['posicionamiento', { simbolo: s, periodo: '5m' }], ['flujo_agresor', { simbolo: s, periodo: '5m' }], ['libro', { simbolo: s }]]) {
      await t(`${name} ${s} (fixture)`, async () => {
        const r = await tool(name, args);
        assert.ok(!r.isError, r.content[0].text);
        assert.equal(r.structuredContent.simbolo, s);
        const sc = r.structuredContent; const ls = [sc.lectura, sc.lecturaFunding, sc.cuentas?.lectura, sc.top?.lectura].filter(Boolean);
        assert.ok(ls.length && ls.every((x) => ['sube', 'baja', 'neutro'].includes(x)));
        console.log('     ' + r.content[0].text.replace(/\n/g, '\n     '));
      });
    }
  }
  await t('símbolo rechazado', async () => { const r = await tool('snapshot', { simbolo: 'XRPUSDT' }); assert.ok(r.isError); assert.match(r.content[0].text, /no permitido/); });
  await t('minúscula y BTC/USDT aceptados', async () => { assert.ok(!(await tool('snapshot', { simbolo: 'btc/usdt' })).isError); });
  await t('período inválido', async () => { const r = await tool('oi_historia', { simbolo: 'BTCUSDT', periodo: '4h' }); assert.ok(r.isError); assert.match(r.content[0].text, /Período inválido/); });
  await t('cantidad inválida (0, 2.5, "x")', async () => {
    for (const c of [0, 2.5, 'x', -3]) assert.ok((await tool('oi_historia', { simbolo: 'BTCUSDT', periodo: '5m', cantidad: c })).isError);
  });
  await t('cantidad por defecto 12 y tope 500', async () => {
    pedidos.length = 0; await tool('oi_historia', { simbolo: 'BTCUSDT', periodo: '1h' });
    assert.match(pedidos[0], /limit=12\b/);
    pedidos.length = 0; await tool('oi_historia', { simbolo: 'BTCUSDT', periodo: '1h', cantidad: 9999 });
    assert.match(pedidos[0], /limit=500\b/);
  });
  await t('solo GET a rutas permitidas, depth limit=1000', async () => {
    pedidos.length = 0; await tool('libro', { simbolo: 'BTCUSDT' }); assert.match(pedidos[0], /^\/fapi\/v1\/depth\?symbol=BTCUSDT&limit=1000$/);
  });
  for (const [m, re] of [['451', /bloque.*451|geogr/i], ['429', /limit.*429/i], ['500', /HTTP 500/]]) {
    await t(`HTTP ${m} -> error en español`, async () => {
      modo = m; const r = await tool('snapshot', { simbolo: 'BTCUSDT' }); assert.ok(r.isError); assert.match(r.content[0].text, re);
      console.log('     ' + r.content[0].text);
    });
  }
  modo = 'colgado';
  await t('timeout ~8 s', async () => {
    const t0 = Date.now(); const r = await tool('libro', { simbolo: 'BTCUSDT' }); const dt = Date.now() - t0;
    assert.ok(r.isError); assert.match(r.content[0].text, /timeout/); assert.ok(dt > 7500 && dt < 9500, `dt=${dt}`);
    console.log(`     ${r.content[0].text} (${dt} ms)`);
  });
  modo = 'ok';
  child.stdin.end(); srv.closeAllConnections?.(); srv.close();
  console.log(`\n${n} pruebas, ${process.exitCode ? 'CON FALLAS' : 'todas ok'}`);
})();
