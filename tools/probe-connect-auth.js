// 一次性探针：connect 鉴权判定 + 方法- scope 映射
const fs = require('fs');
const dir = 'D:/Portable/openclaw-server/openclaw-app/dist/';

const mh = fs.readFileSync(dir + 'message-handler-BN7xQRa3.js', 'utf8');
console.log('=== message-handler size=' + mh.length);
const i = mh.indexOf('verifyDevice');
console.log('--- around first verifyDevice ---');
console.log(mh.slice(Math.max(0, i - 3000), i + 3000).replace(/\s+/g, ' '));
