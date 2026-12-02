// Minimal protobuf wire-format walker for the DeltaArchiveManifest at the head of payload.bin.
// payload.bin layout: 4-byte magic "CrAU", uint64 version, uint64 manifest_size, then manifest.
const fs = require('fs');
const buf = fs.readFileSync(process.argv[2]);

function readVarint(b, p) {
  let shift = 0n, val = 0n;
  while (true) {
    if (p >= b.length) throw new Error('varint overrun');
    const byte = b[p++];
    val |= BigInt(byte & 0x7f) << shift;
    if ((byte & 0x80) === 0) break;
    shift += 7n;
    if (shift > 70n) throw new Error('varint too long');
  }
  return [val, p];
}

function fields(b, start, end) {
  const out = [];
  let p = start;
  while (p < end) {
    const [tag, p1] = readVarint(b, p);
    const fieldNo = Number(tag >> 3n), wire = Number(tag & 7n);
    if (fieldNo === 0) throw new Error('bad field number at ' + p);
    if (wire === 0) { const [v, p2] = readVarint(b, p1); out.push({ f: fieldNo, wire, v: v.toString(), start: p, end: p2 }); p = p2; }
    else if (wire === 1) { out.push({ f: fieldNo, wire, v: b.subarray(p1, p1 + 8).toString('hex'), start: p, end: p1 + 8 }); p = p1 + 8; }
    else if (wire === 2) { const [len, p2] = readVarint(b, p1); out.push({ f: fieldNo, wire, len: Number(len), start: p, end: p2 + Number(len), dataStart: p2 }); p = p2 + Number(len); }
    else if (wire === 5) { out.push({ f: fieldNo, wire, v: b.subarray(p1, p1 + 4).toString('hex'), start: p, end: p1 + 4 }); p = p1 + 4; }
    else throw new Error('unsupported wire type ' + wire + ' at ' + p);
  }
  return out;
}

console.log('magic=' + JSON.stringify(buf.subarray(0, 4).toString('latin1')));
const version = buf.readBigUInt64BE(4);
const manifestSize = Number(buf.readBigUInt64BE(12));
console.log('version(BE)=' + version + '  manifestSize(BE)=' + manifestSize);
const sigSize = Number(buf.readUInt32BE(20));
console.log('metadata_signature_size(BE)=' + sigSize + '  -> manifest starts at 24');
const manStart = 24;

const man = fields(buf, manStart, manStart + manifestSize);
console.log('top-level manifest fields present: ' + man.map(f => f.f).join(','));

// DynamicPartitionGroup = field 4; PartitionUpdate = field 13 (partitions); ApexInfo = field 8 (deprecated)
for (const grp of man.filter(f => f.f === 4)) {
  const inner = fields(buf, grp.dataStart, grp.end);
  const name = inner.find(x => x.f === 1);
  const size = inner.find(x => x.f === 2);
  const parts = inner.filter(x => x.f === 3).map(x => buf.subarray(x.dataStart, x.end).toString('latin1'));
  console.log('DYNAMIC_GROUP name=' + (name ? buf.subarray(name.dataStart, name.end).toString('latin1') : '?') +
    ' size=' + (size ? size.v : '?') + ' members=[' + parts.join(', ') + ']');
}

const parts = man.filter(f => f.f === 13);
console.log('\npartition_updates count (field 13) = ' + parts.length);
const rows = [];
for (const pu of parts) {
  const inner = fields(buf, pu.dataStart, pu.end);
  const g = (n) => inner.find(x => x.f === n);
  const str = (n) => { const x = g(n); return x ? buf.subarray(x.dataStart, x.end).toString('latin1') : null; };
  rows.push({
    name: str(1), postinstall: g(2) ? g(2).v : null, postinstall_path: str(3),
    fs_type: str(4), type: g(8) ? g(8).v : null,
    fields_present: inner.map(x => x.f).join(',')
  });
}
for (const r of rows) console.log('  PARTITION name=' + r.name + '  fs=' + r.fs_type + '  type=' + r.type +
  '  postinstall=' + r.postinstall + '  all_fields=[' + r.fields_present + ']');

const apex = man.filter(f => f.f === 8);
console.log('\nmanifest apex_info entries (field 8, deprecated) = ' + apex.length);
for (const a of apex) {
  const inner = fields(buf, a.dataStart, a.end);
  const n = inner.find(x => x.f === 1);
  console.log('  APEX ' + (n ? buf.subarray(n.dataStart, n.end).toString('latin1') : '?') +
    '  fields=[' + inner.map(x => x.f).join(',') + ']');
}
