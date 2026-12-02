// Confirm the nested DynamicPartitionGroup inside manifest field 15.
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
const str = (f) => buf.subarray(f.d, f.d + f.len).toString('latin1');

const msize = Number(buf.readBigUInt64BE(12));
const man = flds(buf, 24, 24 + msize);

for (const f of man.filter(x => x.f === 15)) {
  console.log('field 15: len=' + f.len + ' content offset=' + f.d);
  const outer = flds(buf, f.d, f.d + f.len);
  console.log('outer subfields: ' + outer.map(x => 'f' + x.f + (x.w === 0 ? '=' + x.v : '(bytes ' + x.len + ')')).join(', '));
  const inner = flds(buf, outer[0].d, outer[0].d + outer[0].len);
  const gname = inner.find(x => x.f === 1);
  const gsize = inner.find(x => x.f === 2);
  const members = inner.filter(x => x.f === 3).map(str);
  console.log('nested group (field 15.1):');
  console.log('  name    = ' + (gname ? str(gname) : '?'));
  console.log('  size    = ' + (gsize ? gsize.v.toString() : '?') + ' bytes = ' +
    (gsize ? (Number(gsize.v) / 1024 ** 3).toFixed(3) + ' GiB' : ''));
  console.log('  members = [' + members.join(', ') + ']  (count=' + members.length + ')');
}
