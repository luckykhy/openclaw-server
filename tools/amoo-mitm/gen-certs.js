'use strict';
/*
 * Generate MITM CA + per-domain leaf certificates (node-forge).
 * Output: certs/ca.crt (install on phone), certs/ca.key, certs/<domain>.crt/key
 *
 * Domains from findings/08 endpoint table (StepOS production endpoints).
 */
const forge = require('node-forge');
const fs = require('node:fs');
const path = require('node:path');

const OUT = path.join(__dirname, 'certs');
fs.mkdirSync(OUT, { recursive: true });

const DOMAINS = [
  'otter-gateway.stepos.com',
  'biz-gw.stepos.com',
  'biz-gw.stepaos.com',
  'api-app.stepaos.com',
  'task.stepaos.com',
  'claw-node.stepos.com',
  'collection.stepos.com',
  'biz-gw-in.zyql.com',
];

// --- CA ---
const caKeys = forge.pki.rsa.generateKeyPair(2048);
const caCert = forge.pki.createCertificate();
caCert.publicKey = caKeys.publicKey;
caCert.serialNumber = '01';
caCert.validity.notBefore = new Date(Date.now() - 86400000);
caCert.validity.notAfter = new Date(Date.now() + 3650 * 86400000);
const caAttrs = [{ name: 'commonName', value: 'AmooMITM-CA' }, { name: 'organizationName', value: 'khy' }, { name: 'countryName', value: 'CN' }];
caCert.setSubject(caAttrs);
caCert.setIssuer(caAttrs);
caCert.setExtensions([
  { name: 'basicConstraints', cA: true },
  { name: 'keyUsage', keyCertSign: true, digitalSignature: true, cRLSign: true },
  { name: 'subjectKeyIdentifier' },
]);
caCert.sign(caKeys.privateKey, forge.md.sha256.create());
fs.writeFileSync(path.join(OUT, 'ca.crt'), forge.pki.certificateToPem(caCert));
fs.writeFileSync(path.join(OUT, 'ca.key'), forge.pki.privateKeyToPem(caKeys.privateKey));
console.log('CA written:', forge.pki.certificateToPem(caCert).split('\n').slice(0, 2).join(''));

// --- leaf certs ---
let n = 0;
for (const domain of DOMAINS) {
  const keys = forge.pki.rsa.generateKeyPair(2048);
  const cert = forge.pki.createCertificate();
  cert.publicKey = keys.publicKey;
  cert.serialNumber = String(100 + (n++));
  cert.validity.notBefore = new Date(Date.now() - 86400000);
  cert.validity.notAfter = new Date(Date.now() + 825 * 86400000);
  cert.setSubject([{ name: 'commonName', value: domain }]);
  cert.setIssuer(caAttrs);
  cert.setExtensions([
    { name: 'basicConstraints', cA: false },
    { name: 'keyUsage', digitalSignature: true, keyEncipherment: true },
    { name: 'extKeyUsage', serverAuth: true, clientAuth: true },
    { name: 'subjectAltName', altNames: [{ type: 2, value: domain }] },
  ]);
  cert.sign(caKeys.privateKey, forge.md.sha256.create());
  const safe = domain.replace(/[^a-z0-9.-]/gi, '_');
  fs.writeFileSync(path.join(OUT, `${safe}.crt`), forge.pki.certificateToPem(cert));
  fs.writeFileSync(path.join(OUT, `${safe}.key`), forge.pki.privateKeyToPem(keys.privateKey));
}
console.log(`leaf certs written: ${DOMAINS.length} domains -> ${OUT}`);
