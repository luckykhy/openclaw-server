// Attempt to verify the payload metadata signature (the 267 bytes after the manifest)
// against the public key in otacert. Read-only.
const fs = require('fs');
const crypto = require('crypto');

const head = fs.readFileSync('D:/Portable/openclaw-server/_adb-update-capture/extract/payload-head.bin');
const certPem = fs.readFileSync('D:/Portable/openclaw-server/_adb-update-capture/extract/META-INF/com/android/otacert', 'utf8');

const manifestSize = Number(head.readBigUInt64BE(12));
const sigSize = Number(head.readUInt32BE(20));
const manifest = head.subarray(24, 24 + manifestSize);
const sig = head.subarray(24 + manifestSize, 24 + manifestSize + sigSize);

console.log('manifestSize=' + manifestSize + ' sigSize=' + sigSize);
console.log('signature first 16 bytes hex: ' + sig.subarray(0, 16).toString('hex'));
console.log('signature last 11 bytes hex : ' + sig.subarray(sigSize - 11).toString('hex'));

const pub = crypto.createPublicKey(certPem);
console.log('public key type=' + pub.asymmetricKeyType + ' bits=' +
  (pub.asymmetricKeyDetails ? pub.asymmetricKeyDetails.modulusLength : '?'));

const tries = [
  ['RSA-SHA256 over manifest (raw sig bytes)', manifest, sig],
  ['RSA-SHA256 over manifest (DER-wrapped)', manifest, Buffer.concat([Buffer.from([0x00]), sig])],
];
for (const [label, data, signature] of tries) {
  let ok = false, err = null;
  try { ok = crypto.verify('RSA-SHA256', data, pub, signature); } catch (e) { err = e.message; }
  console.log(label + ' => ' + (err ? 'ERROR: ' + err : (ok ? 'VERIFIED' : 'not verified')));
}
