// Substring-name search for apktool / payload-dumper-go across broader roots.
const fs = require('fs');
const path = require('path');
const NEEDLES = ['apktool', 'payload-dumper', 'payload_dumper', 'payload dumper', 'ota-tools', 'dumper'];
const ROOTS = ['D:\\', 'C:\\Users\\25789', 'C:\\Program Files', 'C:\\Program Files (x86)'];
const SKIP = new Set(['node_modules', '.git', '$recycle.bin', 'system volume information',
  'windows', 'winsxs', 'servicing', 'assembly', 'microsoft.net', 'packages', 'appdata',
  'temp', 'cache', 'perflogs', 'debug', 'microsoft', 'intel', 'amd', 'nvidia',
  '_adb-update-capture', '_server-mirror', '_tarballs']);
const MAX_DEPTH = 6;
const hits = [];
function walk(dir, depth) {
  let ents;
  try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return; }
  for (const e of ents) {
    const low = e.name.toLowerCase();
    if (e.isFile()) { if (NEEDLES.some(n => low.includes(n))) hits.push(path.join(dir, e.name)); }
    else if (e.isDirectory()) {
      if (depth >= MAX_DEPTH || SKIP.has(low)) continue;
      walk(path.join(dir, e.name), depth + 1);
    }
  }
}
for (const r of ROOTS) {
  if (!fs.existsSync(r)) { console.log('ROOT-MISSING ' + r); continue; }
  const b = hits.length;
  walk(r, 0);
  console.log('ROOT-SCANNED ' + r + ' (new hits: ' + (hits.length - b) + ')');
}
console.log('\n==== HITS (' + hits.length + ') ====');
hits.forEach(h => console.log(h));
