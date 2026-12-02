'use strict';
const { execFileSync } = require('node:child_process');
const path = require('node:path');
const fs = require('node:fs');

const URL_ = 'https://orchestra-mariah-committees-labor.trycloudflare.com';
const t0 = Date.now();
const out = execFileSync(
  process.execPath,
  [
    path.join(__dirname, 'download.cjs'),
    '--url', URL_,
    '--remote', '/tmp/openclaw-state.tar.gz',
    '--local', path.join(__dirname, 'out', 'speedtest.bin'),
  ],
  { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, timeout: 300000 },
);
const ms = Date.now() - t0;
const bytes = fs.statSync(path.join(__dirname, 'out', 'speedtest.bin')).size;
process.stdout.write(out);
process.stdout.write('bytes=' + bytes + ' elapsed_ms=' + ms + '\n');
process.stdout.write('throughput=' + Math.round(bytes / (ms / 1000)) + ' B/s\n');
process.stdout.write('eta_for_150MB_minutes=' + (150 * 1024 * 1024 / (bytes / (ms / 1000)) / 60).toFixed(1) + '\n');
