// 一次性探针：抽取 WS 握手/auth 流程与方法清单（只读本地 openclaw dist）
const fs = require('fs');
const base = 'D:/Portable/openclaw-server/openclaw-app/dist/';

function show(rel, re0, ctx = 220, max = 12) {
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

console.log('=== connect.challenge in server-ws-runtime ===');
show('server-ws-runtime-BDeZjXL0.js', /connect\.challenge/, 500, 2);

console.log('\n=== 18789 in server-ws-runtime ===');
show('server-ws-runtime-BDeZjXL0.js', /18789/, 300, 3);
