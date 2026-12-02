'use strict';
const fs = require('node:fs');
const file = process.argv[2] || 'works/data/khy/amoo-drive/out/ui.xml';
const xml = fs.readFileSync(file, 'utf8');
const out = [];
const re = /<node\s+([^>]*?)\/?>/g;
let m;
while ((m = re.exec(xml)) !== null) {
  const t = /text="([^"]*)"/.exec(m[1]);
  const cls = /class="([^"]*)"/.exec(m[1]);
  const b = /\[(\d+),(\d+)\]\[(\d+),(\d+)\]/.exec(m[1]);
  if (!t || !t[1].trim() || !b) continue;
  out.push({
    x: +b[1],
    y: +b[2],
    cls: cls ? cls[1] : '',
    t: t[1]
      .replace(/&#10;/g, '\n')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&apos;/g, "'")
      .replace(/&amp;/g, '&'),
  });
}
out.sort((a, b) => a.y - b.y);
const filter = process.argv[3];
for (const o of out) {
  if (filter && !o.t.includes(filter)) continue;
  process.stdout.write(`[${o.x},${o.y}] ${o.t.replace(/\n/g, ' ⏎ ').slice(0, 900)}\n`);
}
