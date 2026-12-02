// khy-probe-ws.js — 只读探针：连 127.0.0.1:18789，完成 connect 握手并调用 health。
// 路径 A：auth.token = openclaw.json 里的 gateway token（本机自己的服务器）。
// 路径 B：devices.json 里 openclaw-android（手机）设备 keypair 的 ed25519 签名，不带 token。
// 不发送任何业务动作：只调用 health（只读）。
'use strict';
const crypto = require('crypto');
const net = require('net');

const HOST = '127.0.0.1';
const PORT = 18789;
const GATEWAY_TOKEN = '584a6d0631faee0d7ab6bfd83aac9a18418916a7ba864246';

function b64uDecode(s) {
  s = s.replace(/-/g, '+').replace(/_/g, '/');
  while (s.length % 4) s += '=';
  return Buffer.from(s, 'base64');
}
function b64u(buf) {
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function wsConnect(host, port) {
  return new Promise((resolve, reject) => {
    const key = crypto.randomBytes(16).toString('base64');
    const sock = net.connect(port, host, () => {
      sock.write(
        'GET / HTTP/1.1\r\n' +
        'Host: ' + host + ':' + port + '\r\n' +
        'Upgrade: websocket\r\nConnection: Upgrade\r\n' +
        'Sec-WebSocket-Key: ' + key + '\r\n' +
        'Sec-WebSocket-Version: 13\r\n' +
        'X-Khy-Probe: openclaw-probe\r\n\r\n'
      );
    });
    let buf = Buffer.alloc(0);
    let upgraded = false;
    const frames = [];
    const waiters = [];
    const api = {
      sock,
      onFrame: (fn) => waiters.push(fn),
      sendText: (str) => {
        const payload = Buffer.from(str, 'utf8');
        const mask = crypto.randomBytes(4);
        const len = payload.length;
        let header;
        if (len < 126) header = Buffer.from([0x81, 0x80 | len]);
        else if (len < 65536) { header = Buffer.alloc(4); header[0] = 0x81; header[1] = 0xfe; header.writeUInt16BE(len, 2); }
        else { header = Buffer.alloc(10); header[0] = 0x81; header[1] = 0xff; header.writeBigUInt64BE(BigInt(len), 2); }
        const masked = Buffer.alloc(len);
        for (let i = 0; i < len; i++) masked[i] = payload[i] ^ mask[i % 4];
        sock.write(Buffer.concat([header, mask, masked]));
      },
      close: () => { try { sock.destroy(); } catch {} },
    };
    sock.on('data', (chunk) => {
      buf = Buffer.concat([buf, chunk]);
      if (!upgraded) {
        const idx = buf.indexOf('\r\n\r\n');
        if (idx < 0) return;
        const head = buf.slice(0, idx).toString();
        if (!/101/.test(head)) { reject(new Error('upgrade failed: ' + head.split('\r\n')[0])); return; }
        upgraded = true;
        buf = buf.slice(idx + 4);
        resolve(api);
      }
      // parse frames
      for (;;) {
        if (buf.length < 2) break;
        const op = buf[0] & 0x0f;
        let len = buf[1] & 0x7f;
        let off = 2;
        if (len === 126) { if (buf.length < 4) break; len = buf.readUInt16BE(2); off = 4; }
        else if (len === 127) { if (buf.length < 10) break; len = Number(buf.readBigUInt64BE(2)); off = 10; }
        if (buf.length < off + len) break;
        const payload = buf.slice(off, off + len);
        buf = buf.slice(off + len);
        if (op === 0x1) { const txt = payload.toString('utf8'); for (const w of waiters) w(txt); }
        else if (op === 0x8) { for (const w of waiters) w('__CLOSE__'); }
        else if (op === 0x9) { // ping -> pong
          const mask = crypto.randomBytes(4);
          const out = Buffer.concat([Buffer.from([0x8a, 0x80 | payload.length]), mask, payload]);
          sock.write(out);
        }
      }
    });
    sock.on('error', reject);
  });
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function scenario(name, buildParams) {
  console.log('=== ' + name + ' ===');
  let ws;
  try { ws = await wsConnect(HOST, PORT); } catch (e) { console.log('connect failed: ' + e.message); return; }
  let nonce = null;
  const done = new Promise((resolve) => {
    ws.onFrame((txt) => {
      if (txt === '__CLOSE__') { console.log('[frame] CLOSE'); resolve(); return; }
      let f; try { f = JSON.parse(txt); } catch { console.log('[frame raw] ' + txt.slice(0, 200)); return; }
      if (f.type === 'event' && f.event === 'connect.challenge') {
        nonce = f.payload && f.payload.nonce;
        console.log('[frame] connect.challenge nonce=' + nonce);
        const params = buildParams(nonce);
        ws.sendText(JSON.stringify({ type: 'req', id: crypto.randomUUID(), method: 'connect', params }));
        return;
      }
      if (f.type === 'res') {
        console.log('[res] ok=' + f.ok + ' ' + JSON.stringify(f.ok ? f.payload : f.error).slice(0, 600));
        if (f.ok && nonce) {
          // 握手成功 → 只调 health（只读），然后主动断开
          ws.sendText(JSON.stringify({ type: 'req', id: crypto.randomUUID(), method: 'health', params: {} }));
          setTimeout(() => { ws.close(); resolve(); }, 1500);
        } else { setTimeout(() => { ws.close(); resolve(); }, 300); }
        return;
      }
      console.log('[frame] ' + JSON.stringify(f).slice(0, 300));
    });
  });
  await Promise.race([done, sleep(12000)]);
  try { ws.close(); } catch {}
  await sleep(200);
}

function tokenParams(nonce) {
  return {
    minProtocol: 3, maxProtocol: 3,
    client: { id: 'openclaw-probe', displayName: 'khy probe C (token)', version: '2026.5.3', platform: 'win32', mode: 'probe' },
    caps: [], role: 'operator',
    auth: { token: GATEWAY_TOKEN },
  };
}

function deviceParams(nonce) {
  const seed = b64uDecode('kSi3cnSFfzrSvmC8azJdD4_YmCjdfJPMT27YgaNhQ9Q');
  const pkcs8 = Buffer.concat([Buffer.from('302e020100300506032b657004220420', 'hex'), seed]);
  const key = crypto.createPrivateKey({ key: pkcs8, format: 'der', type: 'pkcs8' });
  const deviceId = 'deb1eab8a121e065dd8995ef3809dc7aeac21ccd839d89bb7f7c08b129727bfc';
  const clientId = 'openclaw-android';
  const clientMode = 'node';
  const role = 'node';
  const scopes = ['operator.read', 'operator.write', 'operator.admin'];
  const signedAtMs = Date.now();
  const payload = ['v3', deviceId, clientId, clientMode, role, scopes.join(','), String(signedAtMs), '', nonce, 'linux', 'android'].join('|');
  const signature = b64u(crypto.sign(null, Buffer.from(payload, 'utf8'), key));
  return {
    minProtocol: 3, maxProtocol: 3,
    client: { id: 'openclaw-probe', displayName: 'khy probe C (phone keypair)', version: '2026.5.3', platform: 'linux', deviceFamily: 'android', mode: 'probe' },
    caps: [], role,
    scopes,
    device: { id: deviceId, publicKey: 'Y52rSWU2vQwObadt3vetleoBmJRUpSBbncoEfUvzE1E', signature, signedAt: signedAtMs, nonce },
  };
}

(async () => {
  await scenario('A: gateway token (584a6d06…)', tokenParams);
  await scenario('B: openclaw-android device signature (devices.json phone keypair), no token', deviceParams);
  console.log('PROBE_DONE');
  process.exit(0);
})();
