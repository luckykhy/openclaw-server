'use strict';
/*
 * botnode MITM capture server v2 — full frame capture.
 * Listens on ws://127.0.0.1:18099, forwards to the real router,
 * logs compact lines to /root/botnode-capture.log AND saves every full frame
 * to /root/botnode-frames/<seq>-<C|R>.bin for offline analysis.
 */
const fs = require('fs');
const WS = require('/usr/lib/node_modules/openclaw/node_modules/ws');

const LISTEN_PORT = 18099;
const REAL_ROUTER = process.env.REAL_ROUTER || 'wss://claw-node.stepos.com/v1/ws/botnode';
const LOG = '/root/botnode-capture.log';
const FRAMEDIR = '/root/botnode-frames';

fs.mkdirSync(FRAMEDIR, { recursive: true });
let seq = 0;

function ts() { return new Date().toISOString(); }
function log(line) {
  try { fs.appendFileSync(LOG, line + '\n'); } catch (e) {}
}

function saveFrame(dir, buf) {
  seq += 1;
  const name = `${String(seq).padStart(5, '0')}-${dir}.bin`;
  try { fs.writeFileSync(`${FRAMEDIR}/${name}`, buf); } catch (e) {}
  return name;
}

function tryHead(buf) {
  try {
    let p = 0; const fields = {};
    while (p < buf.length && p < 64) {
      let tag = 0, shift = 0, b;
      do { b = buf[p++]; tag |= (b & 0x7f) << shift; shift += 7; } while (b & 0x80);
      const f = tag >> 3, w = tag & 7;
      if (f === 0) break;
      if (w === 0) { let v = 0, s2 = 0; do { b = buf[p++]; v |= (b & 0x7f) << s2; s2 += 7; } while (b & 0x80); fields[f] = v; }
      else if (w === 2) { let l = 0, s2 = 0; do { b = buf[p++]; l |= (b & 0x7f) << s2; s2 += 7; } while (b & 0x80); fields[f] = `<bytes:${l}>`; p += l; if (p > buf.length) break; }
      else break;
    }
    return JSON.stringify(fields);
  } catch (e) { return 'headerr:' + e.message; }
}

const HOP = new Set(['host', 'connection', 'upgrade', 'sec-websocket-key', 'sec-websocket-version', 'sec-websocket-extensions', 'sec-websocket-protocol', 'sec-websocket-accept']);
let pairCount = 0;
const wss = new WS.Server({ port: LISTEN_PORT }, () => {
  log(`#${ts()} capture v2 listening on ${LISTEN_PORT}, frames to ${FRAMEDIR}`);
});

wss.on('connection', (client, req) => {
  const id = ++pairCount;
  log(`#${ts()} [${id}] botagent connected`);
  const fwdHeaders = {};
  for (const [k, v] of Object.entries(req.headers || {})) {
    if (!HOP.has(k.toLowerCase())) fwdHeaders[k] = v;
  }
  const remote = new WS(REAL_ROUTER, { headers: fwdHeaders });

  let opened = false;
  const pending = [];
  remote.on('open', () => {
    opened = true;
    while (pending.length) {
      const { data, isBinary } = pending.shift();
      if (remote.readyState === WS.OPEN) remote.send(data, { binary: isBinary });
    }
  });
  remote.on('error', (e) => log(`#${ts()} [${id}] router error: ${e.message}`));
  client.on('error', (e) => log(`#${ts()} [${id}] client error: ${e.message}`));

  client.on('message', (data, isBinary) => {
    const name = saveFrame('C', data);
    log(`#${ts()} [${id}] C->R ${isBinary ? 'bin' : 'txt'} ${name} len=${data.length} head=${tryHead(data)}`);
    if (opened && remote.readyState === WS.OPEN) remote.send(data, { binary: isBinary });
    else pending.push({ data, isBinary });
  });
  remote.on('message', (data, isBinary) => {
    const name = saveFrame('R', data);
    log(`#${ts()} [${id}] R->C ${isBinary ? 'bin' : 'txt'} ${name} len=${data.length} head=${tryHead(data)}`);
    if (client.readyState === WS.OPEN) client.send(data, { binary: isBinary });
  });
  const closeBoth = (who, code, reason) => {
    log(`#${ts()} [${id}] close ${who} code=${code} reason=${reason}`);
    try { client.close(); } catch (e) {}
    try { remote.close(); } catch (e) {}
  };
  client.on('close', (c, r) => closeBoth('client', c, r));
  remote.on('close', (c, r) => closeBoth('router', c, r));
});

process.on('uncaughtException', (e) => log(`#${ts()} uncaught: ${e.message}`));
