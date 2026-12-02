'use strict';
const fs = require('node:fs');
const path = require('node:path');
const ROOT = 'D:/Portable/openclaw-server';

function cnt(p, excl) {
  let n = 0;
  (function w(q) {
    let es;
    try { es = fs.readdirSync(q, { withFileTypes: true }); } catch { return; }
    for (const e of es) {
      const f = q + '/' + e.name;
      if (e.isDirectory()) w(f);
      else {
        if (excl && excl.some((x) => f.includes(x))) continue;
        n++;
      }
    }
  })(path.join(ROOT, p));
  return n;
}

const rows = [
  ['openclaw pkg', cnt('openclaw'), 44657],
  ['/root (ex .npm)', cnt('root'), 1102],
  ['/opt', cnt('opt'), 26],
  ['/home', cnt('home'), 3],
  ['/srv', cnt('srv'), 0],
  ['/etc', cnt('etc'), 289],
  ['/tmp (ex our tgz)', cnt('tmp', ['.tar.gz']), 6820],
  ['/usr/local/bin (real)', cnt('usr/local/bin'), 5],
  ['/var/cache/assets', cnt('var/cache'), 15],
  ['/var/log (oc+bot)', cnt('var/log'), 6],
];

let total = 0;
for (const [name, local, server] of rows) {
  total += local;
  const ok = local === server ? 'OK ' : 'DIFF';
  process.stdout.write(`${ok} ${name.padEnd(22)} local=${String(local).padEnd(7)} server=${server}\n`);
}
process.stdout.write(`\nLOCAL_TOTAL=${total}  SERVER_TOTAL=52923\n`);
