'use strict';
/**
 * Pull every text node out of a uiautomator dump, longest-first, so URLs and
 * code blocks that the on-screen TextView truncates can still be recovered
 * from the accessibility tree (or at least identified as truncated).
 */
const fs = require('node:fs');
const file = process.argv[2];
const xml = fs.readFileSync(file, 'utf8');
const texts = [];
const re = /<node\s+([^>]*?)\/?>/g;
let m;
while ((m = re.exec(xml)) !== null) {
  const t = /text="([^"]*)"/.exec(m[1]);
  if (!t || !t[1].trim()) continue;
  texts.push(
    t[1]
      .replace(/&#10;/g, '\n')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&apos;/g, "'")
      .replace(/&amp;/g, '&'),
  );
}
texts.sort((a, b) => b.length - a.length);
const joined = texts.join('\n');
process.stdout.write('NODES_WITH_TEXT=' + texts.length + '\n');
const urls = joined.match(/https?:\/\/[^\s"'<>]+/g) || [];
process.stdout.write('--- URLs ---\n' + [...new Set(urls)].join('\n') + '\n');
process.stdout.write('--- longest texts ---\n');
for (const t of texts.slice(0, 6)) {
  process.stdout.write('LEN=' + t.length + ' :: ' + t.replace(/\n/g, ' | ').slice(0, 2500) + '\n\n');
}
