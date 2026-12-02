"""Independent cross-check: parse the DeltaArchiveManifest in payload-head.bin with pure-python
protobuf wire parsing and print the partition list. Read-only; no image dump, no network."""
import struct
import sys

PATH = sys.argv[1]


def read_varint(buf, p):
    shift = 0
    val = 0
    while True:
        b = buf[p]
        p += 1
        val |= (b & 0x7F) << shift
        if not (b & 0x80):
            return val, p
        shift += 7


def iter_fields(buf, start, end):
    p = start
    while p < end:
        tag, p = read_varint(buf, p)
        fno, wire = tag >> 3, tag & 7
        if wire == 0:
            v, p = read_varint(buf, p)
            yield fno, wire, v, None
        elif wire == 2:
            ln, p = read_varint(buf, p)
            yield fno, wire, ln, p
            p += ln
        elif wire == 1:
            yield fno, wire, buf[p:p + 8], None
            p += 8
        elif wire == 5:
            yield fno, wire, buf[p:p + 4], None
            p += 4
        else:
            raise ValueError('wire type %d unsupported at %d' % (wire, p))


def main():
    with open(PATH, 'rb') as fh:
        buf = fh.read()
    assert buf[0:4] == b'CrAU', 'bad magic %r' % buf[0:4]
    version = struct.unpack('>Q', buf[4:12])[0]
    manifest_size = struct.unpack('>Q', buf[12:20])[0]
    sig_size = struct.unpack('>I', buf[20:24])[0]
    print('magic=%r version=%d manifest_size=%d metadata_signature_size=%d'
          % (buf[0:4], version, manifest_size, sig_size))
    print('manifest byte range: [24, %d)' % (24 + manifest_size))

    names = []
    op_counts = {}
    for fno, wire, val, data in iter_fields(buf, 24, 24 + manifest_size):
        if fno != 13:  # PartitionUpdate partitions
            continue
        name = None
        ops = 0
        for f2, w2, v2, d2 in iter_fields(buf, data, data + val):
            if f2 == 1:
                name = buf[d2:d2 + v2].decode('latin1')
            elif f2 == 8:
                ops += 1
        names.append(name)
        op_counts[name] = ops

    print('partition_updates = %d' % len(names))
    for n in names:
        print('  %-16s operations=%d' % (n, op_counts[n]))
    print('JOINED: ' + ','.join(names))


if __name__ == '__main__':
    main()
