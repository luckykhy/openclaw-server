// 一次性：复算 openclaw 的 deviceId 派生，解释 DEVICE_AUTH_DEVICE_ID_MISMATCH
const crypto = require('crypto');
function b64uDecode(s) { s = s.replace(/-/g, '+').replace(/_/g, '/'); while (s.length % 4) s += '='; return Buffer.from(s, 'base64'); }
const pub = b64uDecode('Y52rSWU2vQwObadt3vetleoBmJRUpSBbncoEfUvzE1E');
console.log('raw pubkey bytes=' + pub.length);
const derived = crypto.createHash('sha256').update(pub).digest('hex');
console.log('derived deviceId      = ' + derived);
console.log('botagent registry id  = deb1eab8a121e065dd8995ef3809dc7aeac21ccd839d89bb7f7c08b129727bfc');
console.log('match                 = ' + (derived === 'deb1eab8a121e065dd8995ef3809dc7aeac21ccd839d89bb7f7c08b129727bfc'));
const pub2 = b64uDecode('CYyAWSZ-AJyRzdaeM1sJGxDeUo-Gfsxk6MsjD01Vnuk');
console.log('paired.json botagent  = 6397dc4aab13064b60f50a1617e0ada9a99380aa13da61d17eb8602d75066e1f');
console.log('derived from its key  = ' + crypto.createHash('sha256').update(pub2).digest('hex'));
