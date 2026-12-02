// 一次性探针：从 plugin-adapter 的 dist/main.js 里抽路由注册面（只读本地镜像文件）
const fs = require('fs');
const p = 'D:/Portable/openclaw-server/_server-mirror/root/.plugin-adapter-service/source/dist/main.js';
const c = fs.readFileSync(p, 'utf8');

const routes = new Set();

// fastify/express 风格: app.get('/x'), fastify.post('/x')
for (const m of c.matchAll(/\.(get|post|put|delete|patch|head|options)\(\s*['"`]([^'"`]+)['"`]/g)) {
  routes.add(m[1].toUpperCase() + ' ' + m[2]);
}
// fastify route shorthand: { method:'GET', url:'/x' }
for (const m of c.matchAll(/method\s*:\s*['"`]([A-Z]+)['"`]\s*,\s*url\s*:\s*['"`]([^'"`]+)['"`]/g)) {
  routes.add(m[1] + ' ' + m[2]);
}
for (const m of c.matchAll(/url\s*:\s*['"`]([^'"`]+)['"`]\s*,\s*method\s*:\s*['"`]([A-Z]+)['"`]/g)) {
  routes.add(m[2] + ' ' + m[1]);
}
console.log('=== route registrations (' + routes.size + ') ===');
console.log([...routes].sort().join('\n'));

// listen / bind 证据
for (const m of c.matchAll(/listen\(\s*\{[^}]{0,200}\}/g)) {
  console.log('LISTEN: ' + m[0].replace(/\s+/g, ' '));
}
const portHit = c.match(/port\s*:\s*18790/);
console.log('has literal 18790: ' + !!portHit);

// 认证相关关键词
for (const kw of ['authorization', 'Authorization', 'Bearer', 'x-token', 'apiKey', 'api_key', 'token', 'signature', 'sign', 'nonce', 'timestamp']) {
  const n = (c.match(new RegExp(kw, 'g')) || []).length;
  console.log('kw ' + kw + ': ' + n);
}
