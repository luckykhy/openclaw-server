// 一次性探针：connect 参数 schema + 响应帧形状
const fs = require('fs');
const c = fs.readFileSync('D:/Portable/openclaw-server/openclaw-app/dist/protocol-T6m4_SVF.js', 'utf8');
const i = c.indexOf('validateConnectParams');
console.log('=== validateConnectParams ===');
console.log(c.slice(i, i + 2500).replace(/\s+/g, ' '));
const j = c.indexOf('validateResponseFrame');
console.log('\n=== validateResponseFrame ===');
console.log(c.slice(j, j + 1200).replace(/\s+/g, ' '));
