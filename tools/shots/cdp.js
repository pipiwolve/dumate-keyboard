// Minimal CDP client over ws for driving headless Chrome.
const WebSocket = require('ws');
const http = require('http');

function httpJson(path, method = 'GET') {
  return new Promise((res, rej) => {
    const req = http.request({ host: 'localhost', port: 9222, path, method }, (r) => {
      let d = '';
      r.on('data', (c) => (d += c));
      r.on('end', () => { try { res(JSON.parse(d)); } catch (e) { rej(e); } });
    });
    req.on('error', rej);
    req.end();
  });
}

class CDP {
  constructor(ws) {
    this.ws = ws;
    this.id = 0;
    this.pending = new Map();
    this.handlers = new Map();
    ws.on('message', (raw) => {
      const m = JSON.parse(raw);
      if (m.id && this.pending.has(m.id)) {
        const { res, rej } = this.pending.get(m.id);
        this.pending.delete(m.id);
        m.error ? rej(new Error(JSON.stringify(m.error))) : res(m.result);
      } else if (m.method) {
        const h = this.handlers.get(m.method);
        if (h) h(m.params, m.sessionId);
      }
    });
  }
  on(method, fn) { this.handlers.set(method, fn); }
  send(method, params, sessionId) {
    const id = ++this.id;
    return new Promise((res, rej) => {
      this.pending.set(id, { res, rej });
      this.ws.send(JSON.stringify({ id, method, params: params || {}, sessionId }));
    });
  }
}

async function connect() {
  let targets = await httpJson('/json/list');
  let page = targets.find((t) => t.type === 'page');
  // A prior Page.close can leave the browser with zero page targets.
  for (let i = 0; !page && i < 3; i++) {
    await httpJson('/json/new?about:blank', 'PUT').catch(() => {});
    await new Promise((r) => setTimeout(r, 400));
    targets = await httpJson('/json/list');
    page = targets.find((t) => t.type === 'page');
  }
  if (!page) throw new Error('no page target available');
  const ws = new WebSocket(page.webSocketDebuggerUrl, { perMessageDeflate: false, maxPayload: 512 * 1024 * 1024 });
  await new Promise((r) => ws.on('open', r));
  return new CDP(ws);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

module.exports = { connect, sleep };
