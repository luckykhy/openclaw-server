// 一次性探针：请求帧信封形状 + 响应帧（client 的 call/request 方法）
const fs = require('fs');
const c = fs.readFileSync('D:/Portable/openclaw-server/openclaw-app/dist/client-BrELvVuu.js', 'utf8');
// 找发送请求的方法
for (const kw of ['sendRequest', 'request(', 'call(', 'type: "req"', "'req'", '"req"']) {
  const i = c.indexOf(kw);
  console.log('kw ' + JSON.stringify(kw) + ' first@' + i);
}
const i = c.indexOf('type: "req"');
if (i >= 0) {
  console.log('=== around type:"req" ===');
  console.log(c.slice(Math.max(0, i - 1200), i + 900).replace(/\s+/g, ' '));
}
