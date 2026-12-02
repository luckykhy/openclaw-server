'use strict';

/**
 * Probe the server's WebSocket-to-TCP relay directly.
 *
 * ssh timed out "during banner exchange", which means the WebSocket connected
 * but no bytes came back. This prints exactly what the relay does on connect:
 * whether it upgrades, whether it sends anything unprompted, and whether it
 * echoes what we write. That separates "relay is broken" from "my pipe is
 * broken".
 *
 * Usage: node relay-test.js <https-url> [--subproto name] [--send "text"]
 */

const WebSocket = require('ws');

const raw = process.argv[2];
if (!raw) {
  process.stdout.write('usage: node relay-test.js <url> [--subproto name] [--send text]\n');
  process.exit(2);
}
function arg(name, dflt) {
  const i = process.argv.indexOf('--' + name);
  return i >= 0 ? process.argv[i + 1] : dflt;
}
const subproto = arg('subproto');
const send = arg('send');

const wsUrl = raw.replace(/^https:/, 'wss:').replace(/^http:/, 'ws:');
const opts = { perMessageDeflate: false, handshakeTimeout: 30000 };
if (subproto) opts.protocol = subproto;

process.stdout.write('connecting ' + wsUrl + (subproto ? ' subproto=' + subproto : '') + '\n');
const ws = new WebSocket(wsUrl, opts);

const timer = setTimeout(() => {
  process.stdout.write('TIMEOUT readyState=' + ws.readyState + '\n');
  ws.terminate();
  process.exit(1);
}, 25000);

ws.on('open', () => {
  process.stdout.write('OPEN\n');
  if (send) {
    process.stdout.write('sending ' + JSON.stringify(send) + '\n');
    ws.send(send, { binary: false });
  } else {
    // SSH servers send their banner immediately on connect.
    process.stdout.write('waiting for unsolicited data\n');
  }
});

ws.on('message', (data, isBinary) => {
  const s = isBinary ? '<binary ' + data.length + 'B> ' + JSON.stringify(data.slice(0, 80).toString('latin1')) : data.toString('utf8');
  process.stdout.write('MSG isBinary=' + isBinary + ' :: ' + s + '\n');
});

ws.on('unexpected-response', (req, res) => {
  process.stdout.write('UNEXPECTED status=' + res.statusCode + '\n');
});

ws.on('error', (e) => {
  process.stdout.write('ERROR ' + (e && e.message ? e.message : e) + '\n');
  clearTimeout(timer);
  process.exit(1);
});

ws.on('close', (code, reason) => {
  process.stdout.write('CLOSE code=' + code + ' reason=' + String(reason || '') + '\n');
  clearTimeout(timer);
  process.exit(0);
});
