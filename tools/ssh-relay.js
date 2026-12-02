'use strict';

/**
 * WebSocket-to-stdio relay: turns a WebSocket endpoint into a duplex pipe that
 * OpenSSH can use as a ProxyCommand.
 *
 * WHY: the official chisel.exe is quarantined by Windows Defender (a false
 * positive on a tunnelling tool), so there is no chisel client to run here.
 * The server side instead runs a plain WebSocket-to-TCP relay, and this script
 * is the matching half: WebSocket in, stdio out. Everything above the transport
 * (SSH handshake, keys, agent) is left to OpenSSH, which is what makes this
 * trustworthy — no SSH implementation is re-created here.
 *
 * THE BUG THIS FIXES: OpenSSH sends its banner the instant the ProxyCommand
 * starts, which is while the WebSocket handshake is still in flight. Dropping
 * that first write (the naive `if (readyState === OPEN)` guard) makes the
 * server never see a client banner, so ssh reports "Connection timed out
 * during banner exchange". Stdin is therefore buffered until 'open' and then
 * flushed.
 *
 * Usage:
 *   ssh -i <key> -o StrictHostKeyChecking=accept-new \
 *       -o ProxyCommand="node ssh-relay.js --url wss://<host>/<path>" root@relay
 */

const WebSocket = require('ws');

function arg(name, dflt) {
  const i = process.argv.indexOf('--' + name);
  return i >= 0 ? process.argv[i + 1] : dflt;
}

const URL_ = arg('url');
const VERBOSE = process.argv.includes('--verbose');
const log = (...a) => {
  if (VERBOSE) process.stderr.write('[relay] ' + a.join(' ') + '\n');
};

if (!URL_) {
  process.stderr.write('usage: node ssh-relay.js --url wss://host/path\n');
  process.exit(1);
}

const stdin = process.stdin;
const stdout = process.stdout;
try {
  if (stdin.setRawMode) stdin.setRawMode(true);
} catch {
  /* not a TTY under a ProxyCommand; the pipe still works */
}
stdin.resume();

let open = false;
let closing = false;
// Stdin bytes that arrived before the WebSocket finished its handshake.
let pending = [];

function flushPending() {
  if (!pending.length) return;
  const buf = Buffer.concat(pending);
  pending = [];
  log('flushing ' + buf.length + ' buffered stdin bytes');
  ws.send(buf, { binary: true });
}

const ws = new WebSocket(URL_, {
  perMessageDeflate: false,
  maxPayload: 64 * 1024 * 1024,
  handshakeTimeout: 30000,
});

ws.on('open', () => {
  open = true;
  log('ws open');
  flushPending();
});

ws.on('message', (data, isBinary) => {
  if (closing) return;
  const buf = isBinary ? data : Buffer.from(String(data));
  log('ws->stdout ' + buf.length + 'B');
  stdout.write(buf);
});

ws.on('error', (e) => {
  process.stderr.write('WS_ERROR ' + (e && e.message ? e.message : e) + '\n');
  closing = true;
  process.exit(1);
});

ws.on('close', (code, reason) => {
  log('ws close', code, String(reason || ''));
  closing = true;
  // Let stdout drain before the pipe goes away, otherwise the tail of the
  // session can be lost and the peer sees a reset instead of a clean close.
  setTimeout(() => process.exit(0), 100);
});

stdin.on('data', (chunk) => {
  if (closing) return;
  if (open && ws.readyState === WebSocket.OPEN) {
    ws.send(chunk, { binary: true });
  } else {
    log('buffering ' + chunk.length + ' stdin bytes (ws not open yet)');
    pending.push(chunk);
  }
});

stdin.on('end', () => {
  log('stdin end');
  closing = true;
  if (open) {
    try {
      ws.close(1000, 'stdin closed');
    } catch {
      /* already closing */
    }
  }
  setTimeout(() => process.exit(0), 150);
});

stdin.on('error', () => {
  closing = true;
  process.exit(0);
});
