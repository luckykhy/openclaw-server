'use strict';

/**
 * Get a live adb transport to the phone, whatever state it is in.
 *
 * The phone's wireless-debug adbd on this LAN keeps dropping its listener
 * (the device roams between 192.168.1.x and 192.168.2.x and the OEM suspends
 * the listener). The symptom is always the same: the transport shows up as
 * "offline" and TCP to the advertised port is refused, while the device still
 * answers ping.
 *
 * Recovery ladder:
 *   1. already attached and usable -> done
 *   2. stale "offline" transport    -> disconnect, then connect
 *   3. mDNS advertisement           -> connect to each advertised endpoint
 *   4. port fingerprint             -> scan for a port that answers with the
 *                                       adb "CNXN" banner
 */

const { spawnSync } = require('node:child_process');
const net = require('node:net');

const ADB =
  process.env.KHY_ADB ||
  require('node:path').join(
    process.env.LOCALAPPDATA || '',
    'Android',
    'Sdk',
    'platform-tools',
    'adb.exe',
  );

function adb(args, timeoutMs = 30000) {
  const r = spawnSync(ADB, args, { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024, timeout: timeoutMs, windowsHide: true });
  return { status: r.status, stdout: r.stdout || '', stderr: r.stderr || '' };
}

const sleep = (ms) => spawnSync(process.execPath, ['-e', `setTimeout(()=>{},${ms})`]);

function list() {
  const STATES = ['device', 'offline', 'unauthorized', 'authorizing', 'recovery', 'connecting'];
  return adb(['devices']).stdout.split(/\r?\n/).map((l) => {
    const m = l.match(/^(\S+)\s+(\S+)/);
    // The "List of devices attached" header parses as two words; only real
    // device states count, otherwise "List" becomes a phantom endpoint.
    return m && STATES.includes(m[2]) ? { serial: m[1], state: m[2] } : null;
  }).filter(Boolean);
}

function attached() {
  for (const d of list()) if (d.state === 'device') return d.serial;
  return '';
}

function tryConnect(endpoint) {
  adb(['disconnect', endpoint], 15000);
  sleep(600);
  adb(['connect', endpoint], 20000);
  sleep(1200);
  return attached();
}

/** Find a port that greets with the adb daemon banner. */
function findAdbPort(host, start, end) {
  return new Promise((resolve) => {
    let next = start;
    let found = '';
    const probe = (port) =>
      new Promise((res) => {
        const sock = net.connect({ host, port });
        let buf = Buffer.alloc(0);
        let done = false;
        const finish = (hit) => {
          if (done) return;
          done = true;
          sock.destroy();
          res(hit);
        };
        sock.setTimeout(1200);
        const onData = (d) => {
          buf = Buffer.concat([buf, d]);
          if (buf.includes('CNXN')) finish(true);
          else if (buf.length > 64) finish(false);
        };
        sock.on('connect', () => {
          sock.on('data', onData);
          sock.write('CNXN');
        });
        sock.on('data', onData);
        sock.on('timeout', () => finish(false));
        sock.on('error', () => finish(false));
      });
    const worker = async () => {
      while (next <= end && !found) {
        const p = next++;
        if (p > end) break;
        if (await probe(p)) {
          found = String(p);
          return;
        }
      }
    };
    Promise.all(Array.from({ length: 256 }, worker)).then(() => resolve(found));
  });
}

(async () => {
  let serial = attached();
  if (serial) {
    process.stdout.write(`ATTACHED ${serial}\n`);
    process.exit(0);
  }

  const stale = list().filter((d) => d.state !== 'device');
  const mdns = adb(['mdns', 'services']).stdout.split(String.fromCharCode(10));
  const advertised = [];
  for (const line of mdns) {
    const m = line.match(/_adb-tls-connect\._tcp\s+(\S+):(\d+)/);
    if (m) advertised.push(m[1] + ':' + m[2]);
  }

  const candidates = [...new Set([...advertised, ...stale.map((d) => d.serial)])];
  for (let round = 0; round < 3; round++) {
    for (const c of candidates) {
      serial = tryConnect(c);
      if (serial) {
        process.stdout.write(`ATTACHED ${serial}\n`);
        process.exit(0);
      }
    }
    sleep(2500);
  }

  // Last resort: fingerprint the host we know the phone is on.
  for (const c of candidates) {
    const host = c.split(':')[0];
    process.stdout.write(`SCANNING ${host}...\n`);
    const port = await findAdbPort(host, 32000, 61000);
    if (port) {
      serial = tryConnect(host + ':' + port);
      if (serial) {
        process.stdout.write(`ATTACHED ${serial}\n`);
        process.exit(0);
      }
    }
  }

  process.stdout.write('UNREACHABLE\n');
  process.exit(1);
})();
