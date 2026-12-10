'use strict';
// Prueba stdio real contra fapi.binance.com (o BINANCE_FAPI_BASE si está definido).
const path = require('node:path');
const { spawn } = require('node:child_process');
const { rpc } = require('./rpc');
(async () => {
  const child = spawn('node', [path.join(__dirname, '..', 'server', 'index.js')], { stdio: ['pipe', 'pipe', 'inherit'] });
  const call = rpc(child);
  await call('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'live', version: '0' } });
  child.stdin.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) + '\n');
  let fallas = 0;
  for (const s of ['BTCUSDT', 'ETHUSDT']) {
    for (const [name, args] of [['snapshot', { simbolo: s }], ['oi_historia', { simbolo: s, periodo: '5m' }], ['oi_historia', { simbolo: s, periodo: '1h', cantidad: 24 }],
      ['posicionamiento', { simbolo: s, periodo: '15m' }], ['flujo_agresor', { simbolo: s, periodo: '5m' }], ['libro', { simbolo: s }]]) {
      const r = (await call('tools/call', { name, arguments: args })).result;
      if (r.isError) fallas++;
      console.log(`### ${name} ${JSON.stringify(args)}${r.isError ? '  [ERROR]' : ''}\n${r.content[0].text}`);
      if (process.env.JSON) console.log(JSON.stringify(r.structuredContent));
      console.log();
    }
  }
  child.stdin.end();
  console.log(fallas ? `${fallas} llamadas con error` : 'todas las llamadas en vivo ok');
  process.exitCode = fallas ? 1 : 0;
})();
