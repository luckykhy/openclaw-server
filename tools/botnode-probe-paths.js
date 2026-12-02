'use strict';
// Probe candidate claw-node client endpoints with the captured deviceToken.
const WS = require(require('node:path').join(__dirname, 'node_modules', 'ws'));
const TOKEN = 'eyJhIjoiMzk5RTIwQUU0Q0E3MEQ2NjIzQzYzNkJCRUFDNkU2QTMiLCJyIjoiMHhmNnpLRE85dFFhTkhkQ1dQVmMiLCJzIjoid2ciLCJjIjoiMzMxIiwidCI6MTc5Mzk2MTI3ODMwMCwidSI6IjEwMDAzMTUxIiwidiI6MywiZyI6ZmFsc2UsImwiOiJGQjg3NDNGRjc5ODRDNDY0NDcyQ0QwMDg0RDk0QzhGNyJ9';
const BASE = 'wss://claw-node.stepos.com';
const PATHS = [
  '/v1/ws/botnode',
  '/v1/ws/agentbus',
  '/v1/ws/client',
  '/v1/ws/botclient',
  '/v1/ws/device',
  '/v1/ws/ui',
  '/v1/ws/session',
  '/v1/ws/connect',
  '/v1/ws/phone',
  '/client',
  '/agentbus',
];

function pbLenDelim(f, buf) { const out = [((f << 3) | 2)]; let x = buf.length; do { let b = x & 127; x >>>= 7; if (x) b |= 128; out.push(b); } while (x); return Buffer.concat([Buffer.from(out), buf]); }
function encodeStreamMsg(textBody) {
  // head: frame_type=1
  const head = Buffer.concat([Buffer.from([0x08, 0x01])]);
  return Buffer.concat([pbLenDelim(1, head), pbLenDelim(3, Buffer.from(textBody, 'utf8'))]);
}

function probe(path) {
  return new Promise((resolve) => {
    const url = BASE + path + '?token=' + encodeURIComponent(TOKEN);
    const ws = new WS(url);
    let done = false;
    const finish = (r) => { if (!done) { done = true; try { ws.terminate(); } catch (e) {} resolve(r); } };
    const t = setTimeout(() => finish(`${path}: TIMEOUT(open,kept-alive?)`), 6000);
    ws.on('open', () => {
      const req = { type: 'req', id: `conn-${Date.now()}`, method: 'connect', params: { minProtocol: 3, maxProtocol: 3, role: 'operator', auth: { token: TOKEN } } };
      ws.send(encodeStreamMsg(JSON.stringify(req)), { binary: true });
    });
    ws.on('message', (d) => {
      clearTimeout(t);
      const s = d.toString('utf8').replace(/[^\x20-\x7e]/g, '.');
      finish(`${path}: MSG len=${d.length} "${s.slice(0, 140)}"`);
    });
    ws.on('close', (c, r) => { clearTimeout(t); finish(`${path}: CLOSE code=${c} reason="${r.toString()}"`); });
    ws.on('error', (e) => { clearTimeout(t); finish(`${path}: ERROR ${e.message.slice(0, 100)}`); });
  });
}

(async () => {
  for (const p of PATHS) console.log(await probe(p));
})();
