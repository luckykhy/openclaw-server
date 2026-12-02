// Bounded-depth search for known tool names across candidate roots.
const fs = require('fs');
const path = require('path');

const TARGETS = [
  'aapt2.exe', 'aapt2', 'aapt.exe',
  'apktool.jar', 'apktool.bat', 'apktool',
  'payload-dumper-go.exe', 'payload-dumper-go',
  'python3.exe', 'python.exe', 'python3', 'python'
];
const TARGET_LOWER = new Set(TARGETS.map(t => t.toLowerCase()));

const ROOTS = [
  'D:\\Portable',
  'C:\\Users\\25789\\AppData\\Local\\Android',
  'C:\\Users\\25789\\AppData\\Local\\Programs',
  'C:\\Program Files\\Android',
  'C:\\Program Files (x86)\\Android',
  'D:\\Android', 'D:\\Sdk', 'D:\\SDK', 'D:\\Tools',
  'C:\\Android', 'C:\\Sdk',
];
// Directories we never descend into (huge / irrelevant)
const SKIP = new Set([
  'node_modules', '.git', '_adb-update-capture', '_server-mirror', '_tarballs',
  '$recycle.bin', 'system volume information', 'windows', 'winsxs', 'servicing',
  'assembly', 'microsoft.net', 'packages', 'appdata', 'temp', 'cache',
]);
const MAX_DEPTH = 7;

function walk(dir, depth, out) {
  let ents;
  try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return; }
  for (const e of ents) {
    const low = e.name.toLowerCase();
    const full = path.join(dir, e.name);
    if (e.isFile()) {
      if (TARGET_LOWER.has(low)) out.push(full);
    } else if (e.isDirectory() || e.isSymbolicLink()) {
      if (depth >= MAX_DEPTH) continue;
      if (SKIP.has(low)) continue;
      walk(full, depth + 1, out);
    }
  }
}

const found = [];
for (const r of ROOTS) {
  if (!fs.existsSync(r)) { console.log('ROOT-MISSING ' + r); continue; }
  const before = found.length;
  walk(r, 0, found);
  console.log('ROOT-SCANNED ' + r + '  (new hits: ' + (found.length - before) + ')');
}
console.log('\n==== HITS ====');
for (const f of found) console.log(f);
