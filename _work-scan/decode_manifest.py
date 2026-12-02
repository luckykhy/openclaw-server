"""Decode top-level DeltaArchiveManifest fields (beyond partitions) and the
InstallOperation type histogram, to characterise full-vs-delta. Read-only."""
import struct
from collections import Counter

PATH = r'D:\Portable\openclaw-server\_adb-update-capture\extract\payload-head.bin'

OP_TYPES = {0: 'REPLACE', 1: 'REPLACE_BZ', 2: 'MOVE', 3: 'BSDIFY',
            4: 'SOURCE_COPY', 5: 'SOURCE_BSDIFF', 6: 'ZERO/DISCARD',
            7: 'COPY', 8: 'SOURCE_COPY2', 9: 'DIFF'}


def rv(buf, p):
    shift = 0
    val = 0
    while True:
        b = buf[p]; p += 1
        val |= (b & 0x7F) << shift
        if not (b & 0x80):
            return val, p
        shift += 7


def flds(buf, start, end):
    p = start
    out = []
    while p < end:
        tag, p = rv(buf, p)
        fno, wire = tag >> 3, tag & 7
        if wire == 0:
            v, p = rv(buf, p); out.append((fno, wire, v, None))
        elif wire == 2:
            ln, p = rv(buf, p); out.append((fno, wire, ln, p)); p += ln
        elif wire == 1:
            out.append((fno, wire, buf[p:p+8], None)); p += 8
        elif wire == 5:
            out.append((fno, wire, buf[p:p+4], None)); p += 4
        else:
            raise ValueError(wire)
    return out


with open(PATH, 'rb') as fh:
    buf = fh.read()
mstart, msize = 24, struct.unpack('>Q', buf[12:20])[0]
mend = mstart + msize

print('=== TOP-LEVEL FIELDS ===')
for fno, wire, val, data in flds(buf, mstart, mend):
    if fno == 13:
        continue
    if wire == 0:
        print('field %-3d varint  = %d' % (fno, val))
    elif wire == 2:
        sub = []
        try:
            for f2, w2, v2, d2 in flds(buf, data, data + val):
                sub.append('%d(w%d)' % (f2, w2))
        except Exception as e:
            sub.append('unparsed')
        head = buf[data:data + min(24, val)]
        printable = ''.join(chr(c) if 32 <= c < 127 else '.' for c in head)
        print('field %-3d bytes   len=%d  subfields=[%s]  head=%r'
              % (fno, val, ','.join(sub), printable))
    else:
        print('field %-3d wire%d  = %s' % (fno, wire, val.hex()))

print('\n=== INSTALL OPERATION TYPES PER PARTITION ===')
total = Counter()
for fno, wire, val, data in flds(buf, mstart, mend):
    if fno != 13:
        continue
    name = None
    c = Counter()
    for f2, w2, v2, d2 in flds(buf, data, data + val):
        if f2 == 1:
            name = buf[d2:d2 + v2].decode('latin1')
        elif f2 == 8:
            # InstallOperation: field 1 = type (varint)
            try:
                t = [x for x in flds(buf, d2, d2 + v2) if x[0] == 1 and x[1] == 0]
                c[t[0][2] if t else None] += 1
            except Exception:
                c['unparsed'] += 1
    total.update(c)
    print('%-16s %s' % (name, dict(c)))
print('\n=== TOTAL OP TYPE HISTOGRAM ===')
for k, v in sorted(total.items(), key=lambda kv: str(kv[0])):
    print('  %-12s (%s): %d' % (OP_TYPES.get(k, '?'), k, v))
