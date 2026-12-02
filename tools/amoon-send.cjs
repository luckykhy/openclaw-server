'use strict';

/**
 * Send a message to Amoo through the khy-amoon-bridge file mailbox, and read
 * whatever comes back.
 *
 * WHY this path: driving Amoo through its chat UI needs the phone unlocked and
 * on the chat screen, and the phone keeps locking. The bridge daemon on 18765
 * runs in the background with an adb reverse tunnel, so the file mailbox works
 * regardless of what is on the screen.
 *
 * Usage:
 *   node amoon-send.cjs send <file>     # write the message into Amoo's inbox
 *   node amoon-send.cjs inbox           # list replies Amoo has written back
 */

const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const REPO = path.resolve(__dirname, '..', '..', '..', '..');
const CLI = path.join(REPO, 'delivery', 'extension', 'bridges', 'khy-amoon-bridge', 'bin', 'cli.js');
const OUT = path.join(__dirname, 'out');

function cli(args) {
  const r = spawnSync(process.execPath, [CLI, ...args, '--json'], {
    encoding: 'utf8',
    maxBuffer: 32 * 1024 * 1024,
    timeout: 120000,
    cwd: REPO,
    windowsHide: true,
  });
  return { status: r.status === null ? -1 : r.status, stdout: r.stdout || '', stderr: r.stderr || '' };
}

function emit(name, obj) {
  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(path.join(OUT, name + '.json'), JSON.stringify(obj, null, 2), 'utf8');
  process.stdout.write('OK ' + name + ' status=' + obj.status + ' file=' + path.join(OUT, name + '.json') + '\n');
}

const cmd = process.argv[2];

if (cmd === 'send') {
  const text = fs.readFileSync(path.resolve(process.argv[3]), 'utf8').trim();
  const payload = JSON.stringify({ text, mode: 'file' });
  const r = cli(['call', 'amoon_send', payload]);
  emit('amoon-send', { status: r.status, stdout: r.stdout, stderr: r.stderr });
}

if (cmd === 'inbox') {
  const r = cli(['call', 'amoon_inbox', '{}']);
  emit('amoon-inbox', { status: r.status, stdout: r.stdout, stderr: r.stderr });
}
