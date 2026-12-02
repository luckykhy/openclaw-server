'use strict';
const fs = require('node:fs');
const path = require('node:path');

const srv = fs
  .readFileSync(path.join(__dirname, 'out', 'server-tmp.txt'), 'utf8')
  .split(/\r?\n/)
  .filter((l) => l && !l.startsWith('SSH via') && !l.startsWith('exit=') && !l.startsWith('downloading'));

const local = new Set();
(function w(q) {
  let es;
  try { es = fs.readdirSync(q, { withFileTypes: true }); } catch { return; }
  for (const e of es) {
    const f = path.join(q, e.name);
    if (e.isDirectory()) w(f);
    else local.add(path.relative('D:/Portable/openclaw-server/tmp', f).split(path.sep).join('/'));
  }
})('D:/Portable/openclaw-server/tmp');

const missing = srv.filter((f) => !local.has(f));
process.stdout.write('server_entries=' + srv.length + ' local_entries=' + local.size + '\n');
process.stdout.write('--- MISSING LOCALLY (' + missing.length + ') ---\n');
for (const m of missing) process.stdout.write('  ' + m + '\n');
