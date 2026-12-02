// 一次性探针：读 auth-C47L1us5.js 的授权判定
const fs = require('fs');
const c = fs.readFileSync('D:/Portable/openclaw-server/openclaw-app/dist/auth-C47L1us5.js', 'utf8');
console.log('size=' + c.length);
// 按函数切片
const fns = ['authorizeWsControlUiGatewayConnect', 'authorizeHttpGatewayConnect', 'checkBrowserOrigin', 'isLocalDirectRequest'];
for (const fn of fns) {
  const i = c.indexOf('function ' + fn);
  if (i >= 0) {
    console.log('\n=== function ' + fn + ' ===');
    console.log(c.slice(i, i + 1800).replace(/\s+/g, ' '));
  } else {
    const j = c.indexOf(fn);
    console.log('\n=== ' + fn + ' (as const) ===');
    console.log(c.slice(Math.max(0, j - 200), j + 1500).replace(/\s+/g, ' '));
  }
}
