// Print all fingerprint partition names in metadata.pb (including 3-char names like "odm"),
// by parsing the nested f7 messages and taking their field-1 string.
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
const s = (f) => buf.subarray(f.d, f.d + f.len).toString('latin1');
const top = flds(buf, 0, buf.length);
for (const cond of top.filter(x => x.f === 5 || x.f === 6)) {
  const inner = flds(buf, cond.d, cond.d + cond.len);
  const build = inner.find(x => x.f === 2);
  console.log('field ' + cond.f + ' (' + (cond.f === 5 ? 'precondition' : 'postcondition') +
    ') build=' + (build ? s(build) : '?'));
  for (const fp of inner.filter(x => x.f === 7)) {
    const sub = flds(buf, fp.d, fp.d + fp.len);
    const parts = sub.map(x => x.f === 1 && x.w === 2 ? s(x) : 'f' + x.f + ':' + (x.w === 0 ? x.v : '<' + x.len + 'b>'));
    console.log('    fingerprint: ' + parts.join(' | '));
  }
}
