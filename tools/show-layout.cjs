'use strict';
const fs = require('node:fs');
const path = require('node:path');

const ROOT = process.argv[2] || 'D:/Portable/openclaw-server';
const MAXD = Number(process.argv[3] || 1);

function files(p) {
  let n = 0;
  (function w(q) {
    let es;
    try { es = fs.readdirSync(q, { withFileTypes: true }); } catch { return; }
    for (const e of es) {
      if (e.isDirectory()) w(q + '/' + e.name);
      else n++;
    }
  })(p);
  return n;
}

function tree(p, d) {
  let es;
  try { es = fs.readdirSync(p, { withFileTypes: true }); } catch { return; }
  es.sort((a, b) => (a.isDirectory() ? 0 : 1) - (b.isDirectory() ? 0 : 1) || a.name.localeCompare(b.name));
  for (const e of es.slice(0, 18)) {
    const f = path.join(p, e.name);
    const ind = '  '.repeat(d);
    if (e.isDirectory()) {
      process.stdout.write(ind + e.name + '/  (' + files(f) + ' files)\n');
      if (d < MAXD) tree(f, d + 1);
    } else {
      process.stdout.write(ind + e.name + '  ' + (fs.statSync(f).size / 1048576).toFixed(1) + 'MB\n');
    }
  }
}

tree(ROOT, 0);
let total = 0;
(function w(q) {
  for (const e of fs.readdirSync(q, { withFileTypes: true })) {
    const f = q + '/' + e.name;
    if (e.isDirectory()) w(f);
    else total += fs.statSync(f).size;
  }
})(ROOT);
process.stdout.write('TOTAL_MB=' + (total / 1048576).toFixed(0) + '\n');
