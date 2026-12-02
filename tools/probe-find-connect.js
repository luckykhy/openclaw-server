// 一次性探针：定位 connect 方法处理器与鉴权真源文件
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
const needles = ['"connect"', "'connect'", 'connectPolicy', 'deviceToken', 'gatewayToken', 'authToken'];
const agg = {};
for (const f of files) {
  const c = fs.readFileSync(f, 'utf8');
  const hits = needles.filter(n => c.includes(n));
  if (hits.length >= 3) agg[f] = hits;
}
for (const [f, h] of Object.entries(agg)) console.log(f.replace(root, 'dist') + '  [' + h.join(',') + ']');
