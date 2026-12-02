'use strict';

/**
 * Probe whether a URL is a live chisel server.
 *
 * A chisel server answers ordinary HTTP with "404 page not found" (9 bytes),
 * which is indistinguishable from a dead tunnel at first glance. What tells
 * them apart is the WebSocket upgrade path: chisel replies 101 (or 401 when
 * auth is required) on /, while a dead tunnel returns Cloudflare's 502.
 *
 * Usage: node probe-chisel.js <url>
 */

const https = require('node:https');
const { URL } = require('node:url');

const target = process.argv[2];
if (!target) {
  process.stdout.write('usage: node probe-chisel.js <url>\n');
  process.exit(2);
}
const u = new URL(target);

const key = Buffer.from('0123456789abcdefghij').toString('base64');
const req = https.request({
  hostname: u.hostname,
  port: 443,
  path: u.pathname && u.pathname !== '' ? u.pathname : '/',
  method: 'GET',
  headers: {
    Connection: 'Upgrade',
    Upgrade: 'websocket',
    'Sec-WebSocket-Version': '13',
    'Sec-WebSocket-Key': key,
    'Sec-WebSocket-Protocol': 'chisel-v3',
  },
  timeout: 25000,
});

req.on('upgrade', (res, socket) => {
  process.stdout.write(
    `UPGRADE status=${res.statusCode} protocol=${res.headers['sec-websocket-protocol'] || '-'}\n`,
  );
  socket.destroy();
  process.exit(0);
});

req.on('response', (res) => {
  let body = '';
  res.on('data', (d) => {
    body += d;
  });
  res.on('end', () => {
    process.stdout.write(
      `HTTP status=${res.statusCode} len=${body.length} body=${JSON.stringify(body.slice(0, 120))} ` +
        `chiselAuth=${res.headers['www-authenticate'] || '-'}\n`,
    );
    process.exit(0);
  });
});

req.on('timeout', () => {
  process.stdout.write('TIMEOUT\n');
  req.destroy();
  process.exit(1);
});
req.on('error', (e) => {
  process.stdout.write('ERROR ' + e.code + ' ' + e.message + '\n');
  process.exit(1);
});
req.end();