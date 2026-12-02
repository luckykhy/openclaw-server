// 一次性探针：抽 sendConnect 帧形状与签名算法（客户端侧）
const fs = require('fs');
const c = fs.readFileSync('D:/Portable/openclaw-server/openclaw-app/dist/client-BrELvVuu.js', 'utf8');

const i = c.indexOf('sendConnect()');
console.log('=== sendConnect definition ===');
console.log(c.slice(i, i + 2600).replace(/\s+/g, ' '));

// 找签名计算函数
for (const kw of ['signature', 'createHmac', 'hmac', 'ed25519', 'sign']) {
  let n = 0; let idx = -1;
  const re = new RegExp(kw, 'g');
  for (const m of c.matchAll(re)) { if (n === 0) idx = m.index; n++; }
  console.log('kw ' + kw + ' count=' + n + ' first@' + idx);
}
