// Parse the 267-byte metadata signature blob and verify the inner 256-byte RSA signature.
const fs = require('fs');
const crypto = require('crypto');

const head = fs.readFileSync('D:/Portable/openclaw-server/_adb-update-capture/extract/payload-head.bin');
const certPem = fs.readFileSync('D:/Portable/openclaw-server/_adb-update-capture/extract/META-INF/com/android/otacert', 'utf8');

const manifestSize = Number(head.readBigUInt64BE(12));
const sigSize = Number(head.readUInt32BE(20));
const manifest = head.subarray(24, 24 + manifestSize);
const blob = head.subarray(24 + manifestSize, 24 + manifestSize + sigSize);

console.log('blob len=' + blob.length + '  hex(head)=' + blob.subarray(0, 8).toString('hex'));
// outer: 0a 88 02  -> field 1, wire 2, varint length 264 (0x88 has continuation bit)
const outerLen = (blob[1] & 0x7f) | (blob[2] << 7);
console.log('outer field1 len=' + outerLen + '  value starts at 3');
// inner: 12 80 02 -> field 2, wire 2, varint length 256
const innerLen = (blob[4] & 0x7f) | (blob[5] << 7);
console.log('inner field2 len=' + innerLen + '  value starts at 6');
const sig = blob.subarray(6, 6 + innerLen);
console.log('signature (inner, ' + sig.length + ' bytes) sha256=' +
  crypto.createHash('sha256').update(sig).digest('hex'));
console.log('manifest sha256=' + crypto.createHash('sha256').update(manifest).digest('hex'));
console.log('trailing bytes after signature (' + (blob.length - 6 - innerLen) + '): ' +
  blob.subarray(6 + innerLen).toString('hex'));

const pub = crypto.createPublicKey(certPem);
for (const [label, data] of [
  ['manifest bytes', manifest],
  ['manifest sha256 digest', crypto.createHash('sha256').update(manifest).digest()],
]) {
  let ok = false, err = null;
  try { ok = crypto.verify('RSA-SHA256', data, pub, sig); } catch (e) { err = e.message; }
  console.log('verify RSA-SHA256 over ' + label + ' => ' + (err ? 'ERROR ' + err : ok ? 'VERIFIED' : 'NOT verified'));
}
