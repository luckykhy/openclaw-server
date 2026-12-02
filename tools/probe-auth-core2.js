// 一次性探针：authorizeGatewayConnect 全文
const fs = require('fs');
const c = fs.readFileSync('D:/Portable/openclaw-server/openclaw-app/dist/auth-C47L1us5.js', 'utf8');
const i = c.indexOf('function authorizeGatewayConnect');
console.log(c.slice(i, i + 7000).replace(/\s+/g, ' '));
