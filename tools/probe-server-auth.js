// 一次性探针：服务端 connect 方法鉴权判定（token / 设备签名 / role / scopes）
const fs = require('fs');
const dir = 'D:/Portable/openclaw-server/openclaw-app/dist/';
const c = fs.readFileSync(dir + 'server-ws-runtime-BDeZjXL0.js', 'utf8');

// connect 帧处理入口
for (const kw of ['minProtocol', 'verifyDeviceSignature', 'auth.token', 'invalidToken', 'unauthorized', 'role']) {
  const re = new RegExp(kw, 'g');
  const ms = [...c.matchAll(re)];
  console.log('kw ' + kw + ' count=' + ms.length);
}

console.log('\n=== first minProtocol context ===');
const i = c.indexOf('minProtocol');
console.log(c.slice(Math.max(0, i - 1500), i + 2500).replace(/\s+/g, ' '));
