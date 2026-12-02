'use strict';
/*
 * amoo-mitm — PC-side TLS MITM for capturing Amoo's Authorization: Bearer token.
 * v2: raw byte piping (no HTTP parsing) — terminates TLS, logs the first
 * request head per connection (and any later Authorization headers seen in
 * the client->upstream stream), then pipes bytes verbatim both ways.
 * This never corrupts chunked bodies / keep-alive / WebSocket upgrades.
 *
 * Output:
 *   certs/tokens.log    one line per captured Authorization (append)
 *   certs/tokens.json   { "<token>": { firstSeen, lastSeen, hosts[] } }
 *   control plane: GET http://127.0.0.1:8444/tokens
 */
const tls = require('node:tls');
const https = require('node:https');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const HERE = __dirname;
const CERTS = path.join(HERE, 'certs');
const PORT = Number(process.argv.includes('--port') ? process.argv[process.argv.indexOf('--port') + 1] : 8443);
const CTRL_PORT = PORT + 1;
const VERBOSE = process.argv.includes('--verbose');

const ctxCache = {};
function tlsCtx(hostname) {
  if (ctxCache[hostname]) return ctxCache[hostname];
  const safe = hostname.replace(/[^a-z0-9.-]/gi, '_');
  let keyPem, certPem;
  try {
    keyPem = fs.readFileSync(path.join(CERTS, `${safe}.key`), 'utf8');
    certPem = fs.readFileSync(path.join(CERTS, `${safe}.crt`), 'utf8');
  } catch (e) {
    const any = fs.readdirSync(CERTS).find(f => f.endsWith('.crt') && f !== 'ca.crt');
    keyPem = fs.readFileSync(path.join(CERTS, any.replace(/\.crt$/, '.key')), 'utf8');
    certPem = fs.readFileSync(path.join(CERTS, any), 'utf8');
  }
  const ctx = tls.createSecureContext({ key: keyPem, cert: certPem });
  ctxCache[hostname] = ctx;
  return ctx;
}

const tokens = {};
const TOKENS_JSON = path.join(CERTS, 'tokens.json');
const TOKENS_LOG = path.join(CERTS, 'tokens.log');
try { Object.assign(tokens, JSON.parse(fs.readFileSync(TOKENS_JSON, 'utf8'))); } catch (e) {}

function noteToken(token, host) {
  const now = new Date().toISOString();
  if (!tokens[token]) {
    tokens[token] = { firstSeen: now, lastSeen: now, hosts: [host] };
    fs.appendFileSync(TOKENS_LOG, `${now}\t${host}\t${token}\n`);
    console.log(`[TOKEN] ${host} -> ${token.slice(0, 40)}...(${token.length} chars)`);
  } else {
    tokens[token].lastSeen = now;
    if (!tokens[token].hosts.includes(host)) tokens[token].hosts.push(host);
  }
  fs.writeFileSync(TOKENS_JSON, JSON.stringify(tokens, null, 1));
}

// Scan a buffer for "Authorization: <value>" lines; return found values.
function scanAuth(buf, host) {
  const s = buf.toString('latin1');
  const re = /authorization:\s*([^\r\n]+)/gi;
  let m;
  while ((m = re.exec(s)) !== null) {
    const v = m[1].trim();
    if (v.length > 20) noteToken(v, host);
  }
  // log the request line of the first head in the buffer (diagnostics)
  const rl = s.match(/^(GET|POST|PUT|DELETE|PATCH|HEAD|OPTIONS) \S+ HTTP\/[\d.]+/i);
  if (rl) console.log(`[req] ${host} "${rl[0].slice(0, 120)}"`);
}

const server = tls.createServer({ SNICallback: (name, cb) => { console.log(`[sni] ${name}`); cb(null, tlsCtx(name)); } }, (sock) => {
  const host = sock.servername || 'unknown';
  console.log(`[tls-ok] ${host}`);
  sock.setNoDelay(true);

  // upstream TLS socket to the real server
  const up = tls.connect({ host, port: 443, servername: host, rejectUnauthorized: true }, () => {
    if (VERBOSE) console.log(`[up-open] ${host}`);
  });
  up.setNoDelay(true);

  let scanned = false;
  let pending = Buffer.alloc(0);
  const onClientData = (d) => {
    if (!scanned) {
      pending = Buffer.concat([pending, d]);
      const idx = pending.indexOf('\r\n\r\n');
      if (idx !== -1) {
        scanned = true;
        scanAuth(pending.subarray(0, idx), host);
        pending = Buffer.alloc(0);
      } else if (pending.length > 1 << 20) {
        scanned = true; // give up looking; just pipe
      }
    } else if (VERBOSE) {
      // still scan keep-alive request heads cheaply
      const s = d.toString('latin1');
      if (/authorization:/i.test(s)) scanAuth(d, host);
    }
    if (up.writable) up.write(d);
  };
  sock.on('data', onClientData);
  up.on('data', (d) => { if (sock.writable) sock.write(d); });

  const bye = (who) => {
    if (VERBOSE) console.log(`[close] ${host} by ${who}`);
    try { sock.destroy(); } catch (e) {}
    try { up.destroy(); } catch (e) {}
  };
  sock.on('error', (e) => { if (VERBOSE) console.log(`[sock-err] ${host}: ${e.message}`); bye('sock'); });
  up.on('error', (e) => { console.log(`[up-err] ${host}: ${e.message}`); bye('up'); });
  sock.on('close', () => bye('sock-close'));
  up.on('close', () => bye('up-close'));
});

http.createServer((req, res) => {
  if (req.url === '/tokens') {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify(tokens, null, 1));
  } else {
    res.writeHead(404); res.end('try /tokens');
  }
}).listen(CTRL_PORT, () => {
  console.log(`control plane on http://127.0.0.1:${CTRL_PORT}/tokens`);
});

server.listen(PORT, () => {
  console.log(`amoo-mitm v2 (raw pipe) on :${PORT}, ctrl :${CTRL_PORT}`);
});
server.on('tlsClientError', (e) => {
  if (VERBOSE) console.error('[tlsClientError]', e.message.slice(0, 120));
});
