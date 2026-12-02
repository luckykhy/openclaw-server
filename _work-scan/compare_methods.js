// For each of the 57 manifest partition names, check whether it appears in payload-head.bin
// as a standalone printable ASCII run (the ask's string-scan method) vs. protobuf field 1.
const fs = require('fs');
const buf = fs.readFileSync('D:/Portable/openclaw-server/_adb-update-capture/extract/payload-head.bin');
function rv(b, p) {
  let shift = 0n, val = 0n;
  for (;;) {
    const x = b[p++];
    val |= BigInt(x & 0x7f) << shift;
    if ((x & 0x80) === 0) return [val, p];
    shift += 7n;
  }
}
function flds(b, start, end) {
  const out = []; let p = start;
  while (p < end) {
    const [tag, p1] = rv(b, p);
    const fno = Number(tag >> 3n), wire = Number(tag & 7n);
    if (wire === 0) { const [v, p2] = rv(b, p1); out.push({ f: fno, w: wire, v, d: p1 }); p = p2; }
    else if (wire === 2) { const [ln, p2] = rv(b, p1); out.push({ f: fno, w: wire, len: Number(ln), d: p2 }); p = p2 + Number(ln); }
    else if (wire === 1) { out.push({ f: fno, w: wire, d: p1 }); p = p1 + 8; }
    else if (wire === 5) { out.push({ f: fno, w: wire, d: p1 }); p = p1 + 4; }
    else throw new Error('wire ' + wire);
  }
  return out;
}
const msize = Number(buf.readBigUInt64BE(12));
const man = flds(buf, 24, 24 + msize);
const pbNames = [];
for (const pu of man.filter(x => x.f === 13)) {
  const inner = flds(buf, pu.d, pu.d + pu.len);
  const n = inner.find(x => x.f === 1);
  pbNames.push(buf.subarray(n.d, n.d + n.len).toString('latin1'));
}
// printable runs >=4
const runs = new Set();
let cur = '';
for (let i = 0; i < buf.length; i++) {
  const c = buf[i];
  if (c >= 0x20 && c <= 0x7e) cur += String.fromCharCode(c);
  else { if (cur.length >= 4) runs.add(cur); cur = ''; }
}
if (cur.length >= 4) runs.add(cur);
const asStandalone = pbNames.filter(n => runs.has(n));
const onlyAsSubstring = pbNames.filter(n => !runs.has(n));
console.log('manifest partition names (protobuf field 13.1): ' + pbNames.length);
console.log('found as standalone printable run (>=4): ' + asStandalone.length +
  ' -> [' + asStandalone.join(', ') + ']');
console.log('NOT found as standalone printable run: ' + onlyAsSubstring.length +
  ' -> [' + onlyAsSubstring.join(', ') + ']');
