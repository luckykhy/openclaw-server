// 一次性探针：18791 是什么服务（config-2YMd1dJY / sdk-config-Dl9Gp2Em）
const fs = require('fs');
const dir = 'D:/Portable/openclaw-server/openclaw-app/dist/';
for (const f of ['config-2YMd1dJY.js', 'sdk-config-Dl9Gp2Em.js']) {
  const c = fs.readFileSync(dir + f, 'utf8');
  console.log('=== ' + f + ' size=' + c.length);
  const re = /18791/g;
  for (const m of c.matchAll(re)) {
    console.log('--- @' + m.index);
    console.log(c.slice(Math.max(0, m.index - 700), m.index + 500).replace(/\s+/g, ' '));
  }
}
