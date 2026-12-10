#!/usr/bin/env node
'use strict';
// Servidor MCP stdio mínimo (JSON-RPC 2.0, un mensaje JSON por línea). Sin dependencias.
const readline = require('node:readline');
const { tools } = require('./tools');
const { ErrorUsuario } = require('./binance');

const VERSIONES = ['2025-06-18', '2025-03-26', '2024-11-05'];
const INFO = { name: 'binance-futures-lectura', version: '0.1.0' };

const send = (msg) => process.stdout.write(JSON.stringify(msg) + '\n');
const ok = (id, result) => send({ jsonrpc: '2.0', id, result });
const fail = (id, code, message) => send({ jsonrpc: '2.0', id, error: { code, message } });

async function callTool(params) {
  const tool = tools.find((t) => t.name === params?.name);
  if (!tool) return { code: -32602, message: `Tool desconocida: ${params?.name}` };
  try {
    const { text, data } = await tool.run(params.arguments || {});
    return { result: { content: [{ type: 'text', text }], structuredContent: data } };
  } catch (e) {
    const msg = e instanceof ErrorUsuario ? e.message : `Error interno: ${e.message}`;
    return { result: { content: [{ type: 'text', text: msg }], isError: true } };
  }
}

async function handle(req) {
  const { id, method, params } = req;
  const esNotificacion = id === undefined || id === null;
  switch (method) {
    case 'initialize': {
      const pedida = params?.protocolVersion;
      return ok(id, {
        protocolVersion: VERSIONES.includes(pedida) ? pedida : VERSIONES[0],
        capabilities: { tools: {} },
        serverInfo: INFO,
      });
    }
    case 'notifications/initialized':
    case 'notifications/cancelled':
      return;
    case 'ping':
      return ok(id, {});
    case 'tools/list':
      return ok(id, { tools: tools.map(({ name, description, inputSchema }) => ({ name, description, inputSchema })) });
    case 'tools/call': {
      const r = await callTool(params);
      return r.code ? fail(id, r.code, r.message) : ok(id, r.result);
    }
    default:
      if (!esNotificacion) fail(id, -32601, `Método no encontrado: ${method}`);
  }
}

const rl = readline.createInterface({ input: process.stdin });
let pendientes = 0, cerrado = false;
const terminar = () => { if (cerrado && pendientes === 0) process.exit(0); };
rl.on('line', (line) => {
  if (!line.trim()) return;
  let req;
  try { req = JSON.parse(line); } catch { return fail(null, -32700, 'JSON inválido'); }
  if (!req || req.jsonrpc !== '2.0' || typeof req.method !== 'string') return fail(req?.id ?? null, -32600, 'Petición inválida');
  pendientes++;
  handle(req)
    .catch((e) => { if (req.id != null) fail(req.id, -32603, e.message); })
    .finally(() => { pendientes--; terminar(); });
});
rl.on('close', () => { cerrado = true; terminar(); });
