'use strict';
// Cliente JSON-RPC mínimo sobre stdio de un proceso hijo.
const readline = require('node:readline');
function rpc(child) {
  let id = 0; const esperando = new Map();
  readline.createInterface({ input: child.stdout }).on('line', (l) => {
    const m = JSON.parse(l); const r = esperando.get(m.id); if (r) { esperando.delete(m.id); r(m); }
  });
  return (method, params) => new Promise((resolve) => {
    const i = ++id; esperando.set(i, resolve);
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: i, method, params }) + '\n');
  });
}
module.exports = { rpc };
