// Dump ALL printable strings (len>=4) with offsets for a small file.
const fs = require('fs');
const f = process.argv[2];
const buf = fs.readFileSync(f);
let cur = '', start = 0;
for (let i = 0; i < buf.length; i++) {
  const c = buf[i];
  if (c >= 0x20 && c <= 0x7e) { if (cur === '') start = i; cur += String.fromCharCode(c); }
  else {
    if (cur.length >= 4) console.log('@' + start + '  ' + JSON.stringify(cur));
    cur = '';
  }
}
if (cur.length >= 4) console.log('@' + start + '  ' + JSON.stringify(cur));
