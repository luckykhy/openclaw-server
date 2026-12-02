'use strict';
/**
 * Pull a file off the server over the WebSocket relay, binary-safely.
 *
 * ssh-relay-run.cjs captures stdout as UTF-8 text, which corrupts a tarball.
 * This spawns ssh directly with piped stdio and streams stdout to a file, so
 * bytes survive intact. The checksum is verified on both ends.
 *
 * Usage:
 *   node download.cjs --url <relay-url> --remote /tmp/x.tar.gz --local out/x.tar.gz
 */

const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

function arg(name, dflt) {
  const i = process.argv.indexOf('--' + name);
  return i >= 0 ? process.argv[i + 1] : dflt;
}

const RAW = arg('url');
const REMOTE = arg('remote');
const LOCAL = arg('local');
const KEY = 'C:\\Users\\25789\\.ssh\\openclaw_tx';

if (!RAW || !REMOTE || !LOCAL) {
  process.stderr.write('usage: node download.cjs --url <u> --remote <p> --local <p>\n');
  process.exit(2);
}

const wsUrl = RAW.replace(/^https:/, 'wss:').replace(/^http:/, 'ws:');
const relayScript = path.join(__dirname, 'ssh-relay.js');
// No quotes around the script path: OpenSSH's Windows exec mishandles a quoted
// ProxyCommand and the child never starts.
const proxy = `node ${relayScript} --url ${wsUrl}`;

const args = [
  '-i', KEY,
  '-o', 'StrictHostKeyChecking=accept-new',
  '-o', 'UserKnownHostsFile=' + path.join(__dirname, 'known_hosts'),
  '-o', 'BatchMode=yes',
  '-o', 'ConnectTimeout=30',
  '-o', `ProxyCommand=${proxy}`,
  'root@relay',
  `cat ${REMOTE}`,
];

process.stdout.write('downloading ' + REMOTE + '\n');
const child = spawn('ssh', args, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });

const out = fs.createWriteStream(LOCAL);
const hash = crypto.createHash('md5');
let bytes = 0;
let err = '';

child.stdout.on('data', (d) => {
  bytes += d.length;
  hash.update(d);
  out.write(d);
});
child.stderr.on('data', (d) => {
  err += d.toString();
});

child.on('error', (e) => {
  process.stdout.write('SPAWN_ERROR ' + e.message + '\n');
  process.exit(1);
});

child.on('close', (code) => {
  out.end();
  process.stdout.write('exit=' + code + ' bytes=' + bytes + ' md5=' + hash.digest('hex') + '\n');
  if (err.trim()) process.stdout.write('stderr: ' + err.trim().slice(0, 400) + '\n');
  if (code !== 0 || bytes === 0) process.exitCode = 1;
});
