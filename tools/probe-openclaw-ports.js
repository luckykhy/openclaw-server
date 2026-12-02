// 一次性探针：在本地 openclaw-app/dist 里定位 18789/18791 监听与 WS 握手协议（只读本地文件）
const fs = require('fs');
const path = require('path');
const root = 'D:/Portable/openclaw-server/openclaw-app/dist';

function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (e.name === 'node_modules' || e.name === 'extensions') continue;
      walk(p, out);
    } else if (e.name.endsWith('.js')) out.push(p);
  }
  return out;
}

const files = walk(root);
console.log('files scanned: ' + files.length);

const patterns = {
  '18791': /18791/g,
  '18789': /18789/g,
  'connect.challenge': /connect\.challenge/g,
  '18790': /18790/g,
};

for (const f of files) {
  const c = fs.readFileSync(f, 'utf8');
  const hits = [];
  for (const [k, re] of Object.entries(patterns)) {
    const n = (c.match(re) || []).length;
    if (n) hits.push(k + '=' + n);
  }
  if (hits.length) console.log(f.replace(root, 'dist') + '  ' + hits.join(' '));
}
