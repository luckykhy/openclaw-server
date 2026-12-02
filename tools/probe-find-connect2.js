// 一次性探针：找服务端设备签名校验与 connect 策略（按关键词共现找文件）
const fs = require('fs');
const path = require('path');
const root = 'D:/Portable/openclaw-server/openclaw-app/dist';
function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { if (e.name === 'node_modules') continue; walk(p, out); }
    else if (e.name.endsWith('.js')) out.push(p);
  }
  return out;
}
const files = walk(root);
const groups = {
  'sig+nonce+device': [/verifyDevice/, /signature/, /nonce/, /deviceId/],
  'pair+approve': [/device\.pair\.approve/, /device\.pair\.list/],
  'scopes': [/scopes/, /operator/, /node/],
};
for (const [name, res] of Object.entries(groups)) {
  console.log('=== group ' + name + ' ===');
  for (const f of files) {
    const c = fs.readFileSync(f, 'utf8');
    const n = res.filter(r => r.test(c)).length;
    if (n >= 3) console.log('  ' + f.replace(root, 'dist') + ' (' + n + '/' + res.length + ')');
  }
}
