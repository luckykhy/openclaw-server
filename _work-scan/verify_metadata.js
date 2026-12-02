// Decode META-INF/com/android/metadata.pb top-level fields.
const fs = require('fs');
const buf = fs.readFileSync('D:/Portable/openclaw-server/_adb-update-capture/extract/META-INF/com/android/metadata.pb');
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
const txt = (f) => {
  const s = buf.subarray(f.d, f.d + f.len).toString('latin1');
  return /^[\x20-\x7e\r\n\t]*$/.test(s) ? JSON.stringify(s) : '<binary ' + f.len + ' bytes>';
};
const top = flds(buf, 0, buf.length);
console.log('metadata.pb size = ' + buf.length);
for (const f of top) {
  if (f.w === 0) console.log('field ' + f.f + ' varint = ' + f.v);
  else if (f.w === 2) console.log('field ' + f.f + ' bytes len=' + f.len + ' : ' + txt(f));
  else console.log('field ' + f.f + ' wire' + f.w);
}
// descend one level into message fields
for (const f of top.filter(x => x.w === 2 && x.len > 40)) {
  try {
    const inner = flds(buf, f.d, f.d + f.len);
    if (inner.length && inner.every(x => x.f >= 1 && x.f <= 12)) {
      console.log('\n-- nested in field ' + f.f + ' --');
      for (const g of inner) {
        if (g.w === 0) console.log('   f' + g.f + ' varint = ' + g.v);
        else if (g.w === 2) console.log('   f' + g.f + ' bytes len=' + g.len + ' : ' + txt(g));
      }
    }
  } catch (e) { /* not a message */ }
}
