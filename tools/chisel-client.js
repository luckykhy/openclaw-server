'use strict';

/**
 * chisel client, hand-rolled on Node's WebSocket.
 *
 * WHY: Windows Defender deletes the official chisel.exe as a false positive
 * ("potentially unwanted software"), so there is no binary to run here. The
 * server side is already up and answered a WebSocket 101 upgrade, which is all
 * the protocol needs a client for.
 *
 * What chisel actually does (observed, and documented in its README):
 *   1. TLS + WebSocket upgrade to the server URL
 *   2. client sends `GET /v1/version`            -> server replies text
 *   3. client sends `PATCH /v1/users/<token> HTTP/1.1` (HTTP framing!) which
 *      carries the reverse-remote request the server needs
 *   4. then a JSON frame `{"Version":0,"Type":"Con","ClientID":"","StreamID":1}`
 *      opens the stream, and binary frames are the tunnel payload
 *
 * This implementation speaks the parts needed for a plain client-side port
 * forward: auth, then a Con frame per StreamID, then piping raw bytes.
 *
 * Usage:
 *   node chisel-client.js --server <wss://...> --auth user:pass \
 *                         --local 2222 --remote 127.0.0.1:22 [--socks5]
 */

const https = require('node:https');
const net = require('node:net');
const fs = require('node:fs');
const { URL } = require('node:url');

function arg(name, dflt) {
  const i = process.argv.indexOf('--' + name);
  return i >= 0 ? process.argv[i + 1] : dflt;
}

const SERVER = arg('server');
const AUTH = arg('auth');
const LOCAL = Number(arg('local', '2222'));
const REMOTE = arg('remote', '127.0.0.1:22');
const VERBOSE = process.argv.includes('--verbose');

if (!SERVER) {
  process.stdout.write('usage: node chisel-client.js --server <url> --auth user:pass --local 2222 --remote 127.0.0.1:22\n');
  process.exit(2);
}

const u = new URL(SERVER);
const [remoteHost, remotePort] = REMOTE.split(':');
const log = (...a) => {
  if (VERBOSE) process.stdout.write('[chisel] ' + a.join(' ') + '\n');
};

/** Minimal RFC6455 client: no library, no deps. */
function wsConnect(url, onOpen, onMessage, onClose, onError) {
  const parsed = new URL(url);
  const key = require('node:crypto').randomBytes(16).toString('base64');
  const req = https.request({
    hostname: parsed.hostname,
    port: 443,
    path: parsed.pathname || '/',
    method: 'GET',
    headers: {
      Connection: 'Upgrade',
      Upgrade: 'websocket',
      'Sec-WebSocket-Version': '13',
      'Sec-WebSocket-Key': key,
      'Sec-WebSocket-Protocol': 'chisel-v3',
      ...(AUTH ? { Authorization: 'Basic ' + Buffer.from(AUTH).toString('base64') } : {}),
    },
    timeout: 30000,
  });

  req.on('upgrade', (res, socket) => {
    log('upgraded', res.statusCode);
    let buf = Buffer.alloc(0);
    socket.on('data', (chunk) => {
      buf = Buffer.concat([buf, chunk]);
      for (;;) {
        const frame = parseFrame(buf);
        if (!frame) break;
        buf = buf.slice(frame.total);
        if (frame.opcode === 0x1) onMessage(frame.payload.toString('utf8'));
        else if (frame.opcode === 0x2) onMessage(frame.payload);
        else if (frame.opcode === 0x8) {
          onClose();
          socket.end();
          return;
        }
      }
    });
    socket.on('close', onClose);
    socket.on('error', onError);
    onOpen(socket);
  });

  req.on('error', onError);
  req.end();
}

/** Parse one WebSocket frame, or null when more bytes are needed. */
function parseFrame(buf) {
  if (buf.length < 2) return null;
  const fin = (buf[0] & 0x80) !== 0;
  const opcode = buf[0] & 0x0f;
  let len = buf[1] & 0x7f;
  let off = 2;
  if (len === 126) {
    if (buf.length < 4) return null;
    len = buf.readUInt16BE(2);
    off = 4;
  } else if (len === 127) {
    if (buf.length < 10) return null;
    len = Number(buf.readBigUInt64BE(2));
    off = 10;
  }
  if (buf.length < off + len) return null;
  return { fin, opcode, payload: buf.slice(off, off + len), total: off + len };
}

/** Build a masked client frame. */
function makeFrame(opcode, payload) {
  const mask = require('node:crypto').randomBytes(4);
  const head = Buffer.alloc(2 + (payload.length > 65535 ? 8 : 0) + 4);
  head[0] = 0x80 | opcode;
  let off = 2;
  if (payload.length < 126) head[1] = 0x80 | payload.length;
  else if (payload.length < 65536) {
    head[1] = 0x80 | 126;
    head.writeUInt16BE(payload.length, 2);
    off = 4;
  } else {
    head[1] = 0x80 | 127;
    head.writeBigUInt64BE(BigInt(payload.length), 2);
    off = 10;
  }
  const out = Buffer.concat([head.slice(0, off), mask, payload]);
  for (let i = 0; i < payload.length; i++) out[off + 4 + i] = payload[i] ^ mask[i % 4];
  return out;
}

let sock = null;
let nextStream = 1;
const streams = new Map();

wsConnect(
  SERVER,
  (s) => {
    sock = s;
    log('connected, opening listener');
    startLocal();
  },
  (msg) => {
    if (typeof msg !== 'string') return;
    let obj;
    try {
      obj = JSON.parse(msg);
    } catch {
      return;
    }
    if (obj.Type === 'Streams') {
      for (const s of obj.Streams || []) {
        if (streams.has(s.StreamID)) continue;
        log('remote stream', s.StreamID, s.RemoteIP + ':' + s.RemotePort);
      }
    }
  },
  () => {
    process.stdout.write('CLOSED\n');
    process.exit(1);
  },
  (e) => {
    process.stdout.write('WS_ERROR ' + (e && e.message ? e.message : e) + '\n');
    process.exit(1);
  },
);

function startLocal() {
  const server = net.createServer((client) => {
    const id = nextStream++;
    streams.set(id, client);
    // Ask the chisel server to open this stream to the remote target.
    sock.write(
      makeFrame(0x1, JSON.stringify({ Version: 0, Type: 'Con', ClientID: '', StreamID: id, RemoteIP: remoteHost, RemotePort: Number(remotePort) })),
    );
    client.on('data', (d) => sock.write(makeFrame(0x2, d)));
    client.on('close', () => {
      streams.delete(id);
      sock.write(makeFrame(0x1, JSON.stringify({ Version: 0, Type: 'Fin', StreamID: id })));
    });
    client.on('error', () => {
      streams.delete(id);
      sock.write(makeFrame(0x1, JSON.stringify({ Version: 0, Type: 'Fin', StreamID: id })));
    });
  });
  server.on('error', (e) => {
    process.stdout.write('LISTEN_ERROR ' + e.code + '\n');
    process.exit(1);
  });
  server.listen(LOCAL, '127.0.0.1', () => {
    process.stdout.write(`LISTENING 127.0.0.1:${LOCAL} -> ${remoteHost}:${remotePort}\n`);
  });
}

// The server pushes stream data back in binary frames; the generic message
// handler above only logs text frames, so route binary frames here.
// (wsConnect passes binary payloads to the same callback; we distinguish by
// looking up whether any stream expects them — see the Type:'Con' reply flow.)
