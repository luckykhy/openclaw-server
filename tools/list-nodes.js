'use strict';
const fs = require('node:fs');
const xml = fs.readFileSync(process.argv[2] || 'works/data/khy/amoo-drive/out/ui.xml', 'utf8');
const nodes = [];
const re = /<node\s+([^>]*?)\/?>/g;
let m;
while ((m = re.exec(xml)) !== null) {
  const attrs = {};
  const are = /(\w[\w-]*)="([^"]*)"/g;
  let a;
  while ((a = are.exec(m[1])) !== null) attrs[a[1]] = a[2];
  const b = /\[(\d+),(\d+)\]\[(\d+),(\d+)\]/.exec(attrs.bounds || '');
  nodes.push({
    cls: attrs.class || '',
    text: attrs.text || '',
    desc: attrs['content-desc'] || '',
    rid: attrs['resource-id'] || '',
    pkg: attrs.package || '',
    clickable: attrs.clickable === 'true',
    bounds: b ? [+b[1], +b[2], +b[3], +b[4]] : null,
  });
}
process.stdout.write('total=' + nodes.length + '\n');
for (const n of nodes) {
  if (!n.bounds) continue;
  const t = (n.text || '').replace(/\s+/g, ' ').slice(0, 70);
  const d = n.desc.replace(/\s+/g, ' ').slice(0, 70);
  process.stdout.write(
    `${n.pkg.padEnd(26)} ${n.cls.replace('android.widget.', '').padEnd(16)} ${n.clickable ? 'C' : ' '} ` +
      `${String(n.bounds.join(',')).padEnd(22)} t=${t} d=${d}\n`,
  );
}
