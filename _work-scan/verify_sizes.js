// Final cross-check: dynamic partition group + new/old partition sizes vs manifest field 4.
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
const sub = (f) => flds(buf, f.d, f.d + f.len);

const msize = Number(buf.readBigUInt64BE(12));
const man = flds(buf, 24, 24 + msize);

for (const f of man.filter(x => x.f === 15)) {
  const g = sub(f);
  const name = g.find(x => x.f === 1);
  const size = g.find(x => x.f === 2);
  const members = g.filter(x => x.f === 3).map(str);
  console.log('DYNAMIC GROUP field15: name=' + (name ? str(name) : '?') +
    '  size=' + (size ? size.v.toString() : '?') + ' (' + (size ? (Number(size.v) / 1024 ** 3).toFixed(2) + ' GiB' : '') + ')' +
    '\n   members(' + members.length + ')=[' + members.join(', ') + ']' +
    '\n   other fields: ' + g.map(x => 'f' + x.f + (x.w === 0 ? '=' + x.v : '')).join(', '));
}

let newTotal = 0n, oldTotal = 0n, count = 0;
for (const pu of man.filter(x => x.f === 13)) {
  const inner = sub(pu);
  const nm = inner.find(x => x.f === 1);
  const ni = inner.find(x => x.f === 7);
  const oi = inner.find(x => x.f === 6);
  let ns = 0n, os = 0n;
  if (ni) { const s = sub(ni).find(x => x.f === 1); if (s) ns = s.v; }
  if (oi) { const s = sub(oi).find(x => x.f === 1); if (s) os = s.v; }
  newTotal += ns; oldTotal += os; count++;
  console.log(('  ' + str(nm)).padEnd(20) + ' new_size=' + String(ns).padStart(12) +
    '  old_size=' + String(os).padStart(12));
}
console.log('\npartitions=' + count);
console.log('sum(new_partition_info.size) = ' + newTotal + '  (' + (Number(newTotal) / 1024 ** 3).toFixed(2) + ' GiB)');
console.log('sum(old_partition_info.size) = ' + oldTotal + '  (' + (Number(oldTotal) / 1024 ** 3).toFixed(2) + ' GiB)');
console.log('manifest field 4 varint        = ' + man.find(x => x.f === 4).v);
