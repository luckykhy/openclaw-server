'use strict';

/**
 * Find an adb daemon on a host whose wireless-debug port is not advertised.
 *
 * WHY: Android's wireless-debugging port is ephemeral and normally discovered
 * over mDNS. When the screen is off or the OEM suspends the listener, mDNS
 * comes back empty and `adb connect <host>:<port>` needs the port. The adb
 * daemon greets with "CNXN" on connect, so that byte pattern is a precise
 * fingerprint — we scan for it instead of guessing ports.
 *
 * Usage: node scan-adb.js <host> [startPort] [endPort]
 */

const net = require('node:net');

const host = process.argv[2];
const start = Number(process.argv[3] || 32000);
const end = Number(process.argv[4] || 61000);
const CONCURRENCY = 256;

if (!host) {
  process.stdout.write('usage: node scan-adb.js <host> [start] [end]\n');
  process.exit(2);
}

let next = start;
let active = 0;
let found = false;
const open = [];

function probe(port) {
  return new Promise((resolve) => {
    const sock = net.connect({ host, port });
    let buf = Buffer.alloc(0);
    let done = false;
    const finish = (isAdb) => {
      if (done) return;
      done = true;
      sock.destroy();
      resolve(isAdb);
    };
    sock.setTimeout(1200);
    sock.on('connect', () => {
      // An adb daemon sends its banner immediately on connect.
      sock.on('data', (d) => {
        buf = Buffer.concat([buf, d]);
        if (buf.includes('CNXN')) finish(true);
        else if (buf.length > 64) finish(false);
      });
      // Some daemons wait for the client to speak first.
      sock.write('CNXN');
    });
    sock.on('data', (d) => {
      buf = Buffer.concat([buf, d]);
      if (buf.includes('CNXN')) finish(true);
      else if (buf.length > 64) finish(false);
    });
    sock.on('timeout', () => finish(false));
    sock.on('error', () => finish(false));
  });
}

async function worker() {
  while (next <= end && !found) {
    const port = next++;
    if (port > end) break;
    active++;
    const isAdb = await probe(port);
    active--;
    if (isAdb) {
      found = true;
      open.push(port);
      process.stdout.write(`ADB_PORT_FOUND ${host}:${port}\n`);
      return;
    }
  }
}

(async () => {
  const workers = [];
  for (let k = 0; k < CONCURRENCY; k++) workers.push(worker());
  await Promise.all(workers);
  if (!found) process.stdout.write(`NO_ADB_PORT ${host} in ${start}-${end}\n`);
})();
