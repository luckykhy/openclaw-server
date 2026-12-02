// 一次性探针：token 认证下 role/scopes 如何解析（connect 之后）
const fs = require('fs');
const c = fs.readFileSync('D:/Portable/openclaw-server/openclaw-app/dist/message-handler-BN7xQRa3.js', 'utf8');
for (const kw of ['parseGatewayRole', 'roleCanSkipDeviceIdentity', 'authorizeTokenAuth', 'connectAuth', 'resolveConnectScopes']) {
  const idxs = [...c.matchAll(new RegExp(kw, 'g'))].map((m) => m.index);
  console.log(kw + ' -> ' + idxs.slice(0, 6).join(','));
}
const i = c.indexOf('parseGatewayRole');
console.log('=== context ===');
console.log(c.slice(Math.max(0, i - 800), i + 1600).replace(/\s+/g, ' '));
