"""Full decode: manifest ApexInfo (field 17) vs apex_info.pb, dynamic partition group
(field 15), and apex_info.pb entry varints. Read-only, no network."""
import struct
import sys

try:
    sys.stdout.reconfigure(errors='backslashreplace')
except Exception:
    pass

HEAD = r'D:\Portable\openclaw-server\_adb-update-capture\extract\payload-head.bin'
APEXINFO = r'D:\Portable\openclaw-server\_adb-update-capture\extract\apex_info.pb'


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
            out.append((fno, wire, buf[p:p + 8], None)); p += 8
        elif wire == 5:
            out.append((fno, wire, buf[p:p + 4], None)); p += 4
        else:
            raise ValueError('wire %d' % wire)
    return out


def val_of(buf, f2, w2, v2, d2):
    if w2 == 2:
        raw = buf[d2:d2 + v2]
        txt = ''.join(chr(c) if 32 <= c < 127 else '.' for c in raw)
        return 'str[%d]=%r hex=%s' % (v2, txt, raw.hex())
    return 'varint=%d' % v2


def render(buf, entries):
    return '{' + ', '.join('f%d:%s' % (f2, val_of(buf, f2, w2, v2, d2))
                           for f2, w2, v2, d2 in entries) + '}'


def names(entries, buf2):
    out = []
    for a in entries:
        for f2, w2, v2, d2 in a:
            if f2 == 1 and w2 == 2:
                out.append(buf2[d2:d2 + v2].decode('latin1'))
    return out


with open(HEAD, 'rb') as fh:
    buf = fh.read()
mstart, msize = 24, struct.unpack('>Q', buf[12:20])[0]
mend = mstart + msize

manifest_apex = []
dyn_groups = []
scalar = {}
for fno, wire, val, data in flds(buf, mstart, mend):
    if fno == 17:
        manifest_apex.append(flds(buf, data, data + val))
    elif fno == 15:
        dyn_groups.append(flds(buf, data, data + val))
    elif wire == 0:
        scalar[fno] = val

print('manifest top-level varints: ' + repr(scalar))

print('\nmanifest field 15 entries: %d' % len(dyn_groups))
for g in dyn_groups:
    print('   ' + render(buf, g))

print('\nmanifest ApexInfo entries (field 17): %d' % len(manifest_apex))
for a in manifest_apex:
    print('   ' + render(buf, a))

with open(APEXINFO, 'rb') as fh:
    abuf = fh.read()
print('\napex_info.pb: %d bytes' % len(abuf))
apex_pb = []
for fno, wire, val, data in flds(abuf, 0, len(abuf)):
    apex_pb.append(flds(abuf, data, data + val))
print('apex_info.pb entries: %d' % len(apex_pb))
for a in apex_pb:
    print('   ' + render(abuf, a))

m_names = names(manifest_apex, buf)
p_names = names(apex_pb, abuf)
print('\n=== DIFF ===')
print('manifest count=%d  apex_info.pb count=%d' % (len(m_names), len(p_names)))
print('in manifest but NOT in apex_info.pb: ' +
      repr([n for n in m_names if n not in p_names]))
print('in apex_info.pb but NOT in manifest: ' +
      repr([n for n in p_names if n not in m_names]))
