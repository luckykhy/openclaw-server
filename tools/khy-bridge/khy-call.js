'use strict';
/*
 * khy-bridge client — call tools on the phone's khy-os bridge (8896).
 * Usage: node khy-call.js <tool> [json-args]
 * Env:   KHY_SERIAL (adb serial), KHY_ADB (adb path)
 */
const { spawnSync } = require('node:child_process');

const ADB = process.env.KHY_ADB || 'C:\\Users\\25789\\AppData\\Local\\Android\\Sdk\\platform-tools\\adb.exe';

function adb(args) {
  const r = spawnSync(ADB, args, { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024, timeout: 120000, windowsHide: true });
  return { status: r.status, stdout: r.stdout || '', stderr: r.stderr || '' };
}

function findSerial() {
  if (process.env.KHY_SERIAL) return process.env.KHY_SERIAL;
  // --serial <value> as an argument: the Windows cmd wrapper this runs under
  // does not reliably pass `set VAR=...` to child processes.
  const si = process.argv.indexOf('--serial');
  if (si >= 0 && process.argv[si + 1]) return process.argv[si + 1];
  const r = adb(['devices']);
  for (const line of r.stdout.split(/\r?\n/)) {
    const m = line.match(/^(\S+)\s+device\b/);
    if (m) return m[1];
  }
  // wireless debugging: discover via mDNS
  const mdns = adb(['mdns', 'services']);
  for (const line of mdns.stdout.split(/\r?\n/)) {
    const m = line.match(/_adb-tls-connect\._tcp\s+(\S+):(\d+)/);
    if (m) {
      adb(['connect', `${m[1]}:${m[2]}`], 25000);
      const r2 = adb(['devices']);
      for (const l2 of r2.stdout.split(/\r?\n/)) {
        const m2 = l2.match(/^(\S+)\s+device\b/);
        if (m2) return m2[1];
      }
    }
  }
  return '';
}

const serial = findSerial();
if (!serial) { console.error('no adb device'); process.exit(1); }

// ensure forward + token
adb(['-s', serial, 'forward', 'tcp:8896', 'tcp:8896']);
const tokRes = adb(['-s', serial, 'shell', 'cat /sdcard/bridge-amoobridge/token.txt']);
const token = (tokRes.stdout || '').trim();
if (!token) { console.error('bridge token empty (is the khy-os app running?)'); process.exit(1); }

// argv shape: [node, script, (--serial <v>)?, <tool>, (<json-args>)?]
const rest = [];
for (let i = 2; i < process.argv.length; i++) {
  if (process.argv[i] === '--serial') { i++; continue; }
  rest.push(process.argv[i]);
}
const tool = rest[0];
let args = {};
const argJson = rest.slice(1).find((a) => a.trim().startsWith('{'));
if (argJson) { try { args = JSON.parse(argJson); } catch (e) { console.error('args not JSON:', e.message); process.exit(1); } }
if (!tool) { console.error('usage: node khy-call.js [--serial <v>] <tool> [json-args]'); process.exit(1); }

const body = JSON.stringify({ tool, args });
const http = require('node:http');
const req = http.request({
  host: '127.0.0.1', port: 8896, path: '/call', method: 'POST',
  headers: { 'Authorization': 'Bearer ' + token, 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) },
}, (res) => {
  let b = '';
  res.on('data', (d) => b += d);
  res.on('end', () => {
    try { console.log(JSON.stringify(JSON.parse(b), null, 1)); } catch (e) { console.log(b); }
  });
});
req.on('error', (e) => { console.error('request failed:', e.message); process.exit(1); });
req.write(body);
req.end();
