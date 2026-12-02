'use strict';

/**
 * Run ssh through the WebSocket relay.
 *
 * The relay speaks plain WebSocket and forwards to the server's SSH port, so
 * OpenSSH only needs a ProxyCommand that turns the WebSocket into stdio. That
 * is what ssh-relay.js does; this wrapper spawns ssh with it, because building
 * the ProxyCommand string by hand inside cmd.exe mangles the quotes.
 *
 * Usage:
 *   node ssh-relay-run.cjs --url https://<relay-host> [remote command ...]
 */

const { spawnSync } = require('node:child_process');
const path = require('node:path');

function arg(name, dflt) {
  const i = process.argv.indexOf('--' + name);
  return i >= 0 ? process.argv[i + 1] : dflt;
}

const RAW = arg('url');
const KEY = arg('key', 'C:\\Users\\25789\\.ssh\\openclaw_tx');
const PORT = Number(arg('port', '22'));
const USER = arg('user', 'root');
const HOST = arg('host', 'relay');
// Everything after --url <value> is the remote command, minus our own flags.
const urlIdx = process.argv.indexOf('--url');
const remoteCmd = process.argv
  .slice(urlIdx + 2)
  .filter((a) => a !== '--verbose');

if (!RAW) {
  process.stderr.write('usage: node ssh-relay-run.cjs --url https://host [remote command ...]\n');
  process.exit(2);
}

// The relay is an HTTPS endpoint that upgrades to WebSocket; ws wants wss://.
const wsUrl = RAW.replace(/^https:/, 'wss:').replace(/^http:/, 'ws:');
const relayScript = path.join(__dirname, 'ssh-relay.js');
const VERBOSE = process.argv.includes('--verbose');
// No quotes around the script path: OpenSSH's Windows exec mishandles a quoted
// ProxyCommand and the child never starts (the direct, unquoted form works).
const proxy = `node ${relayScript} --url ${wsUrl}${VERBOSE ? ' --verbose' : ''}`;

const args = [
  '-i', KEY,
  '-p', String(PORT),
  '-o', 'StrictHostKeyChecking=accept-new',
  '-o', 'UserKnownHostsFile=' + path.join(__dirname, 'known_hosts'),
  '-o', 'BatchMode=yes',
  '-o', 'ConnectTimeout=30',
  '-o', `ProxyCommand=${proxy}`,
  `${USER}@${HOST}`,
  ...remoteCmd,
];

process.stdout.write('SSH via ' + wsUrl + '\n');
const r = spawnSync('ssh', args, {
  encoding: 'utf8',
  maxBuffer: 32 * 1024 * 1024,
  timeout: 180000,
  windowsHide: true,
});
process.stdout.write('exit=' + r.status + '\n');
if (r.stdout) process.stdout.write(r.stdout);
if (r.stderr) process.stdout.write('STDERR: ' + r.stderr);
process.exitCode = r.status === null ? 1 : r.status;
