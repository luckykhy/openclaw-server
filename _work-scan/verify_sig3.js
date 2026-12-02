// Sweep signature verification variants.
const fs = require('fs');
const crypto = require('crypto');
const head = fs.readFileSync('D:/Portable/openclaw-server/_adb-update-capture/extract/payload-head.bin');
const certPem = fs.readFileSync('D:/Portable/openclaw-server/_adb-update-capture/extract/META-INF/com/android/otacert', 'utf8');
const manifestSize = Number(head.readBigUInt64BE(12));
const sigSize = Number(head.readUInt32BE(20));
const manifest = head.subarray(24, 24 + manifestSize);
const blob = head.subarray(24 + manifestSize, 24 + manifestSize + sigSize);
const sig = blob.subarray(6, 6 + 256);
const pub = crypto.createPublicKey(certPem);

const datas = [
  ['manifest[24..end]', manifest],
  ['header+manifest[0..end]', head.subarray(0, 24 + manifestSize)],
  ['manifest minus last 4 bytes', manifest.subarray(0, manifest.length - 4)],
];
const algos = ['RSA-SHA256', 'RSA-SHA1', 'RSA-SHA512', 'RSA-MD5', 'sha256', 'sha1', 'sha512'];
for (const [dl, data] of datas) {
  for (const a of algos) {
    let r;
    try { r = crypto.verify(a, data, pub, sig) ? 'VERIFIED' : 'no'; } catch (e) { r = 'ERR'; }
    if (r === 'VERIFIED') console.log('*** VERIFIED: ' + a + ' over ' + dl);
  }
}
console.log('sweep done (no line above starting with *** means nothing verified)');
console.log('sig[0..8]=' + sig.subarray(0, 8).toString('hex') + '  sig[-8..]=' + sig.subarray(-8).toString('hex'));
