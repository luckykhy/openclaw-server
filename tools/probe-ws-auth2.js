// 一次性探针：抽握手后续步骤（challenge 之后客户端要发什么）与方法清单
const fs = require('fs');
const base = 'D:/Portable/openclaw-server/openclaw-app/dist/';

function show(rel, re0, ctx = 300, max = 8) {
  const c = fs.readFileSync(base + rel, 'utf8');
  const re = new RegExp(re0.source, re0.flags.includes('g') ? re0.flags : re0.flags + 'g');
  let n = 0;
  for (const m of c.matchAll(re)) {
    const s = Math.max(0, m.index - ctx);
    const e = Math.min(c.length, m.index + m[0].length + ctx);
    console.log('--- ' + rel + ' @' + m.index);
    console.log(c.slice(s, e).replace(/\s+/g, ' '));
    if (++n >= max) break;
  }
  if (!n) console.log('(no match in ' + rel + ')');
}

console.log('=== handshake handling (server side) ===');
show('server-ws-runtime-BDeZjXL0.js', /handshake/, 350, 6);

console.log('\n=== client side: what it sends after challenge ===');
show('client-BrELvVuu.js', /connect\.challenge/, 600, 2);
