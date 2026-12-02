// Dump printable strings (len>=4) matching interesting patterns, with file + offset.
const fs = require('fs');
const files = process.argv.slice(2);
const PART = /\b(system|product|system_ext|vendor|odm|vendor_dlkm|system_dlkm|odm_dlkm|system_dlkm|boot|init_boot|dtbo|vbmeta|vbmeta_system|vbmeta_vendor|vendor_boot|recovery|cust|preload|super|userdata|metadata|persist|frp)\b/i;
const APEX = /com\.android\.[A-Za-z0-9_.\-+]{2,}/g;

for (const f of files) {
  const buf = fs.readFileSync(f);
  let cur = '', start = 0;
  const hits = [];
  for (let i = 0; i < buf.length; i++) {
    const c = buf[i];
    if (c >= 0x20 && c <= 0x7e) { if (cur === '') start = i; cur += String.fromCharCode(c); }
    else {
      if (cur.length >= 4) {
        const isP = PART.test(cur);
        let apex = null;
        const m = cur.match(APEX);
        if (m) apex = m.map(x => x.replace(/[.\-_]*$/, '')).filter(x => x.length > 14);
        if (isP || (apex && apex.length)) hits.push({ off: start, s: cur, apex: apex || [] });
      }
      cur = '';
    }
  }
  console.log('##### FILE: ' + f + '  (' + buf.length + ' bytes)');
  for (const h of hits) console.log('  @' + h.off + '  ' + JSON.stringify(h.s) + (h.apex.length ? '   apex=' + h.apex.join('|') : ''));
  console.log('  (total hits: ' + hits.length + ')\n');
}
