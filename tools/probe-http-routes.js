// 一次性探针：找网关 HTTP 路由挂载点与鉴权头名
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
const hits = [];
for (const f of files) {
  const c = fs.readFileSync(f, 'utf8');
  // HTTP 路由特征：createServer + req.url 或以 /api/ /sessions/ 开头的路径串
  const paths = [...c.matchAll(/['"`](\/(?:api|sessions|chat|gateway|v1)\/[a-zA-Z0-9_\/:{}.-]*)['"`]/g)].map((m) => m[1]);
  if (paths.length) hits.push([f.replace(root, 'dist'), [...new Set(paths)]]);
}
for (const [f, ps] of hits) console.log(f + '\n  ' + ps.join('\n  '));

// 鉴权头名
console.log('\n=== auth header names ===');
for (const f of files) {
  const c = fs.readFileSync(f, 'utf8');
  const hs = [...c.matchAll(/headers\[['"`]([a-zA-Z-]*(?:auth|token|key)[a-zA-Z-]*)['"`]\]/gi)].map((m) => m[1]);
  if (hs.length) console.log(f.replace(root, 'dist') + ' :: ' + [...new Set(hs)].join(', '));
}
