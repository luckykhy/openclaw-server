// 一次性：数 phoneBridgeCatalog 各组工具数
const fs = require('fs');
const c = fs.readFileSync('D:/Portable/khy-os/runtime/node/backend/src/services/domain/network/phone/phoneBridgeCatalog.js', 'utf8');
for (const n of ['BRIDGE_TOOLS', 'UI_TOOLS', 'ASSISTANT_RELAY_TOOL_NAMES']) {
  const i = c.indexOf('const ' + n + ' =');
  if (i < 0) { console.log(n + ': const not found'); continue; }
  let j = c.indexOf('\n};', i);
  if (j < 0) j = c.indexOf('\nconst ', i + 10);
  const s = c.slice(i, j);
  const keys = [...s.matchAll(/^ {2}([a-z_0-9]+): \{/gm)].map((m) => m[1]);
  console.log(n + ' count=' + keys.length + ' :: ' + keys.join(' '));
}
