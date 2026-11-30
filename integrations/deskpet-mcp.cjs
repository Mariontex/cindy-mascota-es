#!/usr/bin/env node
'use strict';
/**
 * Cindy 桌宠 · MCP 服务器（stdio，零依赖）
 * 让任何支持 MCP 的 AI（Claude Code / Codex / Cursor / Cline / Windsurf …）都能操控桌宠。
 * 环境变量：DESKPET_URL（默认 http://127.0.0.1:47831）、DESKPET_TOKEN（桌宠设置里配置了令牌时填写）
 */
const http = require('http');
const readline = require('readline');

const BASE = new URL(process.env.DESKPET_URL || 'http://127.0.0.1:47831');
const TOKEN = process.env.DESKPET_TOKEN || '';
const VERSION = '0.6.7';

function call(method, path, body) {
  return new Promise((resolve) => {
    const data = body ? JSON.stringify(body) : null;
    const headers = { ...(data ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) } : {}), ...(TOKEN ? { 'X-Token': TOKEN } : {}) };
    const req = http.request({ host: BASE.hostname, port: BASE.port || 80, path, method, headers, timeout: 5000 }, (res) => {
      let buf = ''; res.on('data', (c) => { buf += c; });
      res.on('end', () => { let j = {}; try { j = JSON.parse(buf); } catch {} resolve({ ok: res.statusCode === 200 && j.ok !== false, status: res.statusCode, ...j }); });
    });
    req.on('timeout', () => { req.destroy(); resolve({ ok: false, error: 'La mascota no responde' }); });
    req.on('error', () => resolve({ ok: false, error: 'No se detecta la mascota (abrí primero Cindy Mascota o revisá DESKPET_URL)' }));
    if (data) req.write(data); req.end();
  });
}

const MOODS = ['talk', 'happy', 'shy', 'comfort', 'cheer'];
const ACTIONS = ['sit', 'stretch', 'hug', 'lie', 'cheer', 'drink', 'music', 'video'];
const OUTFITS = ['default', 'hoodie', 'gothic', 'pajama'];
const SIDES = ['top', 'bottom', 'left', 'right', 'none'];

const TOOLS = [
  { name: 'pet_say', description: 'Hace que la mascota de escritorio diga una frase (anunciar tareas terminadas, dar ánimo, recordar descansos, etc.). Coloquial y corta: unas 30 palabras como mucho.',
    inputSchema: { type: 'object', properties: { text: { type: 'string', description: 'Lo que va a decir' }, mood: { type: 'string', enum: MOODS, description: 'Emoción/acción; por defecto talk' } }, required: ['text'] },
    run: (a) => call('POST', '/say', { text: a.text, mood: a.mood || 'talk' }) },
  { name: 'pet_task_done', description: 'Cuando una tarea termina o falla, la mascota lo anuncia y festeja o consuela.',
    inputSchema: { type: 'object', properties: { title: { type: 'string', description: 'Nombre de la tarea' }, failed: { type: 'boolean', description: 'true si falló' }, source: { type: 'string', description: 'Origen, por ejemplo Claude Code' } }, required: ['title'] },
    run: (a) => call('POST', '/event', { type: a.failed ? 'task_failed' : 'task_done', title: a.title, source: a.source }) },
  { name: 'pet_action', description: 'Hace que la mascota haga una acción: sit sentarse / stretch estirarse / hug abrazar al gato negro / lie dormir echada / cheer festejar / drink tomar algo calentito / music escuchar música / video ver videos.',
    inputSchema: { type: 'object', properties: { name: { type: 'string', enum: ACTIONS } }, required: ['name'] },
    run: (a) => call('POST', '/action', { name: a.name }) },
  { name: 'pet_outfit', description: 'Cambia la ropa de la mascota: default suéter / hoodie buzo con orejitas de gato / gothic lolita gótica / pajama pijama de estrellas.',
    inputSchema: { type: 'object', properties: { id: { type: 'string', enum: OUTFITS } }, required: ['id'] },
    run: (a) => call('POST', '/outfit', { id: a.id }) },
  { name: 'pet_dock', description: 'Hace que la mascota se asome por un borde de la pantalla (top/bottom/left/right); none la devuelve al escritorio.',
    inputSchema: { type: 'object', properties: { side: { type: 'string', enum: SIDES } }, required: ['side'] },
    run: (a) => call('POST', '/dock', { side: a.side }) },
  { name: 'pet_show', description: 'Muestra u oculta la mascota.',
    inputSchema: { type: 'object', properties: { visible: { type: 'boolean', description: 'Por defecto true' } } },
    run: (a) => call('POST', a.visible === false ? '/hide' : '/show', {}) },
  { name: 'pet_agent_state', description: 'Le dice a la mascota qué está haciendo la IA ahora, y la mascota cambia a la pose de trabajo que corresponde: working trabajando / thinking pensando / waiting-approval esperando confirmación del usuario / waiting-input esperando respuesta del usuario / error error / done recién terminó / idle sin actividad. Al empezar una tarea larga poné working y al terminar, done.',
    inputSchema: { type: 'object', properties: { state: { type: 'string', enum: ['working', 'thinking', 'waiting-approval', 'waiting-input', 'done', 'error', 'idle'] }, source: { type: 'string', description: 'Origen, por ejemplo Claude Code' } }, required: ['state'] },
    run: (a) => call('POST', '/agent', { state: a.state, source: a.source || 'MCP' }) },
  { name: 'pet_status', description: 'Muestra si la mascota está en línea y su ánimo, energía y ropa actuales.',
    inputSchema: { type: 'object', properties: {} }, run: () => call('GET', '/ping') }
];

function send(msg) { process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...msg }) + '\n'); }

async function handle(req) {
  const { id, method, params } = req;
  const isNote = id === undefined || id === null;
  try {
    if (method === 'initialize') {
      return send({ id, result: { protocolVersion: (params && params.protocolVersion) || '2024-11-05', capabilities: { tools: {} }, serverInfo: { name: 'cindy-desk-pet', version: VERSION } } });
    }
    if (method === 'ping') return send({ id, result: {} });
    if (method === 'tools/list') return send({ id, result: { tools: TOOLS.map(({ name, description, inputSchema }) => ({ name, description, inputSchema })) } });
    if (method === 'tools/call') {
      const tool = TOOLS.find((t) => t.name === params.name);
      if (!tool) return send({ id, error: { code: -32602, message: 'Unknown tool: ' + params.name } });
      const r = await tool.run(params.arguments || {});
      return send({ id, result: { content: [{ type: 'text', text: JSON.stringify(r) }], isError: !r.ok } });
    }
    if (isNote) return;                      // notifications/initialized 等通知无需回复
    send({ id, error: { code: -32601, message: 'Method not found: ' + method } });
  } catch (e) {
    if (!isNote) send({ id, error: { code: -32000, message: String((e && e.message) || e) } });
  }
}

readline.createInterface({ input: process.stdin }).on('line', (line) => {
  if (!line.trim()) return;
  let req; try { req = JSON.parse(line); } catch { return send({ id: null, error: { code: -32700, message: 'Parse error' } }); }
  handle(req);
});
process.stderr.write('cindy-desk-pet MCP ready -> ' + BASE.origin + '\n');
