// Sum InstallOperation.data_length (field 3) and data_offset (field 2) across all partitions.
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
let dataLen = 0n, maxOff = 0n, ops = 0;
for (const pu of man.filter(x => x.f === 13)) {
  for (const inner of [flds(buf, pu.d, pu.d + pu.len)]) {
    for (const op of inner.filter(x => x.f === 8)) {
      const of = flds(buf, op.d, op.d + op.len);
      const dl = of.find(x => x.f === 3);
      const off = of.find(x => x.f === 2);
      if (dl && dl.w === 0) dataLen += dl.v;
      if (off && off.w === 0 && off.v > maxOff) maxOff = off.v;
      ops++;
    }
  }
}
console.log('total operations      = ' + ops);
console.log('sum(data_length)      = ' + dataLen + ' bytes = ' + (Number(dataLen) / 1024 ** 3).toFixed(3) + ' GiB');
console.log('max(data_offset)      = ' + maxOff);
console.log('max(data_offset)+len  = ' + (maxOff + dataLen));
console.log('manifest field 4      = ' + man.find(x => x.f === 4).v);
console.log('payload.bin FILE_SIZE = 1760692228 (from payload_properties.txt)');
