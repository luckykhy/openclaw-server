// Scan printable ASCII strings (len>=4) in OTA payload artifacts.
// Usage: node scan-strings.js <file> [more files...]
const fs = require('fs');

const PARTITION_CANDIDATES = new Set([
  'system', 'product', 'system_ext', 'vendor', 'odm', 'vendor_dlkm', 'odm_dlkm',
  'system_dlkm', 'boot', 'init_boot', 'dtbo', 'vbmeta', 'vbmeta_system',
  'vbmeta_vendor', 'recovery', 'vendor_boot', 'cust', 'preload', 'metadata',
  'misc', 'super', 'cache', 'userdata', 'boot_a', 'boot_b', 'persist', 'frp',
  'modem', 'bluetooth', 'dsp', 'vbmeta_a', 'vbmeta_b', 'vendor_kernel_boot'
]);

const files = process.argv.slice(2);
const perFile = {};

function extractStrings(buf) {
  const out = [];
  let cur = '';
  for (let i = 0; i < buf.length; i++) {
    const c = buf[i];
    if (c >= 0x20 && c <= 0x7e) {
      cur += String.fromCharCode(c);
    } else {
      if (cur.length >= 4) out.push(cur);
      cur = '';
    }
  }
  if (cur.length >= 4) out.push(cur);
  return out;
}

for (const f of files) {
  let buf;
  try {
    buf = fs.readFileSync(f);
  } catch (e) {
    console.error('READ_FAIL ' + f + ' :: ' + e.message);
    continue;
  }
  const strs = extractStrings(buf);
  const entry = { size: buf.length, stringCount: strs.length, partitions: [], apex: [], misc: [] };
  const seenP = new Set(), seenA = new Set(), seenM = new Set();
  for (const s of strs) {
    // APEX module names: com.android.<...> (allow trailing chars like .apex, _v1, etc.)
    const apexRe = /com\.android\.[A-Za-z0-9_.\-+]{2,}/g;
    let m;
    while ((m = apexRe.exec(s)) !== null) {
      let name = m[0].replace(/[.\-_]*$/, '');
      if (name.length > 13 && !seenA.has(name)) { seenA.add(name); entry.apex.push(name); }
    }
    // exact / suffixed partition tokens
    const tokRe = /(?:^|[^A-Za-z0-9_])([a-z_][a-z0-9_]{2,24})(?:_a|_b)?(?=[^A-Za-z0-9_]|$)/g;
    while ((m = tokRe.exec(s)) !== null) {
      const tok = m[1];
      if (PARTITION_CANDIDATES.has(tok) && !seenP.has(tok)) { seenP.add(tok); entry.partitions.push(tok); }
    }
    // dotted/suffixed partition names seen inside manifest-like contexts
    const dotRe = /(?:^|[^A-Za-z0-9_])([a-z_][a-z0-9_]{2,24})\.img\b/g;
    while ((m = dotRe.exec(s)) !== null) {
      const tok = m[1];
      if (PARTITION_CANDIDATES.has(tok) && !seenP.has(tok)) { seenP.add(tok); entry.partitions.push(tok); }
    }
    // anything that looks like a filesystem path with a partition-ish root, e.g. /product/app/...
    const pathRe = /\/(system|product|system_ext|vendor|odm|system_dlkm|vendor_dlkm|odm_dlkm|boot|init_boot|dtbo|vbmeta|vbmeta_system)\//g;
    while ((m = pathRe.exec(s)) !== null) {
      const tok = m[1];
      if (!seenP.has(tok)) { seenP.add(tok); entry.partitions.push(tok); }
    }
  }
  // misc: strings mentioning "apex", "payload", "Manifest", "Sha256" contexts for context lines
  for (const s of strs) {
    if (/apex/i.test(s) && !seenM.has(s)) { seenM.add(s); entry.misc.push(s); }
  }
  perFile[f] = entry;
}

console.log(JSON.stringify(perFile, null, 2));
