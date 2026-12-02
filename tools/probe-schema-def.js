// 一次性探针：ConnectParamsSchema / ResponseFrameSchema / RequestFrameSchema 定义
const fs = require('fs');
const c = fs.readFileSync('D:/Portable/openclaw-server/openclaw-app/dist/protocol-T6m4_SVF.js', 'utf8');
for (const name of ['ConnectParamsSchema', 'ResponseFrameSchema', 'RequestFrameSchema']) {
  const i = c.indexOf('const ' + name);
  if (i < 0) { console.log(name + ': not found'); continue; }
  // 截到下一个 const 定义
  let j = c.indexOf('\nconst ', i + 10);
  console.log('=== ' + name + ' ===');
  console.log(c.slice(i, j > 0 ? j : i + 2000).replace(/\s+/g, ' ').slice(0, 2200));
  console.log();
}
