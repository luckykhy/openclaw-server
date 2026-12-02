'use strict';
/**
 * Drive ssh-relay.js the way OpenSSH does, so a failure inside it is visible.
 * Writes an SSH-like banner to its stdin (OpenSSH sends one immediately), then
 * reports whatever comes back on stdout and whether the process stayed alive.
 */
const { spawn } = require('node:child_process');
const path = require('node:path');

const relay = path.join(__dirname, 'ssh-relay.js');
const url = process.argv[2];

const child = spawn(process.execPath, [relay, '--url', url, '--verbose'], {
  stdio: ['pipe', 'pipe', 'pipe'],
  windowsHide: true,
});

let out = '';
let err = '';
child.stdout.on('data', (d) => {
  out += d.toString('latin1');
});
child.stderr.on('data', (d) => {
  err += d.toString();
});

// OpenSSH sends its identification banner as soon as the pipe opens.
child.stdin.write('SSH-2.0-OpenSSH_9.5-test\r\n');

const timer = setTimeout(() => {
  process.stdout.write('--- after 12s ---\n');
  process.stdout.write('alive=' + (child.exitCode === null) + '\n');
  process.stdout.write('stdout=' + JSON.stringify(out.slice(0, 300)) + '\n');
  process.stdout.write('stderr=' + err.slice(0, 800) + '\n');
  child.kill();
  process.exit(0);
}, 12000);

child.on('exit', (code) => {
  clearTimeout(timer);
  process.stdout.write('exited code=' + code + '\n');
  process.stdout.write('stdout=' + JSON.stringify(out.slice(0, 300)) + '\n');
  process.stdout.write('stderr=' + err.slice(0, 800) + '\n');
  process.exit(0);
});
