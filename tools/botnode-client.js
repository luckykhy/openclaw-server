'use strict';
/*
 * claw-node client prototype — impersonate a phone-side AgentBus operator session.
 *
 * Usage:
 *   node botnode-client.js <mode> [options]
 *   mode: "probe"  — try connect variants (token-only, token+device, token+device+sig)
 *
 * Protocol (reverse-engineered from botagent 0.2.50 live capture):
 *   WS binary frame = protobuf StreamMsg { head{frame_type, conn_session_id, meta map}, body, textBody }
 *   client sends JSON in textBody: {"type":"req","id":"conn-<ms>","method":"connect","params":{...}}
 *   agent (botagent) auths with protobuf AuthBindReq{apiKey} in body.
 */
const crypto = require('node:crypto');
const WS = require(require('node:path').join(__dirname, 'node_modules', 'ws'));

const ROUTER = process.env.ROUTER || 'wss://claw-node.stepos.com/v1/ws/botnode';
// Captured from live phone session (user 10003151, long-lived deviceToken)
const AUTH_TOKEN = process.env.AUTH_TOKEN || 'eyJhIjoiMzk5RTIwQUU0Q0E3MEQ2NjIzQzYzNkJCRUFDNkU2QTMiLCJyIjoiMHhmNnpLRE85dFFhTkhkQ1dQVmMiLCJzIjoid2ciLCJjIjoiMzMxIiwidCI6MTc5Mzk2MTI3ODMwMCwidSI6IjEwMDAzMTUxIiwidiI6MywiZyI6ZmFsc2UsImwiOiJGQjg3NDNGRjc5ODRDNDY0NDcyQ0QwMDg0RDk0QzhGNyJ9';
const PHONE_DEVICE_ID = 'deb1eab8a121e065dd8995ef3809dc7aeac21ccd839d89bb7f7c08b129727bfc';

// --- protobuf StreamMsg encode (minimal) ---
function pbTag(f, w) { return (f << 3) | w; }
function pbVarint(v) { const out = []; let x = v; do { let b = x & 127; x >>>= 7; if (x) b |= 128; out.push(b); } while (x); return out; }
function pbLenDelim(f, buf) { return Buffer.concat([Buffer.from([pbTag(f, 2)]), Buffer.from(pbVarint(buf.length)), buf]); }
function pbMeta(k, v) {
  const key = Buffer.from(k, 'utf8'), val = Buffer.from(v, 'utf8');
  return pbLenDelim(3, pbLenDelim(1, key).length + pbLenDelim(2, val).length > 0
    ? Buffer.concat([pbLenDelim(1, key), pbLenDelim(2, val)]) : Buffer.alloc(0));
}
function encodeStreamMsg({ meta = {}, textBody = null, body = null }) {
  // Head: field1 frame_type(uint32), field2 conn_session_id(string), field3 meta(entries)
  const headParts = [];
  // frame_type 1 for text payloads
  headParts.push(Buffer.concat([Buffer.from([pbTag(1, 0)]), Buffer.from(pbVarint(1))]));
  for (const [k, v] of Object.entries(meta)) headParts.push(pbMeta(k, v));
  const head = Buffer.concat(headParts);
  const parts = [pbLenDelim(1, head)];
  if (body) parts.push(pbLenDelim(2, body));
  if (textBody) parts.push(pbLenDelim(3, Buffer.from(textBody, 'utf8')));
  return Buffer.concat(parts);
}

function b64url(buf) { return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); }

function buildConnectParams({ role = 'operator', mode = 'ui', device = null }) {
  const p = {
    minProtocol: 3, maxProtocol: 3,
    client: {
      id: 'openclaw-android',
      displayName: `AgentBus Operator (STEPX Neo) (11f67bccb873468ea9b7bbf0520d4668)`,
      version: '1.0.1', platform: 'linux', mode,
    },
    caps: ['tool-events'],
    role,
    scopes: ['operator.read', 'operator.write', 'operator.admin'],
    auth: { token: AUTH_TOKEN },
  };
  if (device) p.device = device;
  return p;
}

function tryConnect(label, params, timeoutMs = 12000) {
  return new Promise((resolve) => {
    const ws = new WS(ROUTER);
    let done = false;
    const finish = (r) => { if (!done) { done = true; try { ws.close(); } catch (e) {} resolve(r); } };
    const timer = setTimeout(() => finish({ label, ok: false, err: 'timeout' }), timeoutMs);
    ws.on('open', () => {
      const req = { type: 'req', id: `conn-${Date.now()}`, method: 'connect', params };
      ws.send(encodeStreamMsg({ textBody: JSON.stringify(req) }), { binary: true });
    });
    ws.on('message', (data) => {
      // textBody = field 3
      try {
        let p = 0;
        const dv = (b) => { let v = 0, s = 0; do { const c = b[p++]; v += (c & 127) * Math.pow(2, s); s += 7; } while (b[p - 1] & 128); return v; };
        while (p < data.length) {
          const tag = dv(data); const f = tag >> 3, w = tag & 7;
          if (w === 2) { const l = dv(data); const chunk = data.subarray(p, p + l); p += l; if (f === 3) { const j = JSON.parse(chunk.toString('utf8')); clearTimeout(timer); finish({ label, ok: true, resp: j }); return; } }
          else if (w === 0) dv(data);
          else break;
        }
      } catch (e) { /* keep waiting */ }
    });
    ws.on('close', (code, reason) => { clearTimeout(timer); finish({ label, ok: false, err: `closed code=${code} reason=${reason.toString()}` }); });
    ws.on('error', (e) => { clearTimeout(timer); finish({ label, ok: false, err: e.message }); });
  });
}

function encodeAuthBindReq(apiKey) {
  // AuthBindReq { string apiKey = 2 }
  const key = Buffer.from(apiKey, 'utf8');
  const req = pbLenDelim(2, key);
  // wrap in StreamMsg { body = field2 }
  return Buffer.concat([pbLenDelim(1, Buffer.alloc(0)), pbLenDelim(2, req)]);
}

function tryConnectSeq(label, frames, timeoutMs = 12000) {
  return new Promise((resolve) => {
    const ws = new WS(ROUTER);
    let done = false;
    const finish = (r) => { if (!done) { done = true; try { ws.close(); } catch (e) {} resolve(r); } };
    const timer = setTimeout(() => finish({ label, ok: false, err: 'timeout' }), timeoutMs);
    const responses = [];
    ws.on('open', () => { for (const f of frames) ws.send(f, { binary: true }); });
    ws.on('message', (data) => {
      try {
        let p = 0;
        const dv = (b) => { let v = 0, s = 0; do { const c = b[p++]; v += (c & 127) * Math.pow(2, s); s += 7; } while (b[p - 1] & 128); return v; };
        while (p < data.length) {
          const tag = dv(data); const f = tag >> 3, w = tag & 7;
          if (w === 2) { const l = dv(data); const chunk = data.subarray(p, p + l); p += l; if (f === 3) { const j = JSON.parse(chunk.toString('utf8')); responses.push(j); if (j.type === 'res') { clearTimeout(timer); finish({ label, ok: !!j.ok, resp: j }); return; } } else if (f === 2) { responses.push({ body: chunk.toString('hex').slice(0, 80) }); } }
          else if (w === 0) dv(data);
          else break;
        }
      } catch (e) { /* keep waiting */ }
    });
    ws.on('close', (code, reason) => { clearTimeout(timer); finish({ label, ok: false, err: `closed code=${code} reason=${reason.toString()}`, responses }); });
    ws.on('error', (e) => { clearTimeout(timer); finish({ label, ok: false, err: e.message }); });
  });
}

async function main() {
  const deviceBad = { id: PHONE_DEVICE_ID, publicKey: 'diUDuUyTkCKYL9SZYyEnWAPhP_xAzckSRDSXDLlVMQM', signature: b64url(crypto.randomBytes(64)), signedAt: Date.now(), nonce: crypto.randomBytes(16).toString('hex') };
  const variants = [
    { label: 'authbind(devicetoken)+connect', frames: [encodeAuthBindReq(AUTH_TOKEN), encodeStreamMsg({ textBody: JSON.stringify({ type: 'req', id: `conn-${Date.now()}`, method: 'connect', params: buildConnectParams({ device: deviceBad }) }) })] },
    { label: 'authbind(sk)+connect', frames: [encodeAuthBindReq(process.env.AGENT_KEY || 'REDACTED_OPENAI_KEY'), encodeStreamMsg({ textBody: JSON.stringify({ type: 'req', id: `conn-${Date.now()}`, method: 'connect', params: buildConnectParams({ device: deviceBad }) }) })] },
  ];
  for (const v of variants) {
    const r = await tryConnectSeq(v.label, v.frames);
    console.log(JSON.stringify(r, null, 1).slice(0, 900));
    if (r.ok) break;
  }
}
main().catch(e => { console.error(e); process.exit(1); });
