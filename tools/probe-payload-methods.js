// 一次性探针：抽 buildDeviceAuthPayloadV3 / signDevicePayload 与服务端方法清单
const fs = require('fs');
const dir = 'D:/Portable/openclaw-server/openclaw-app/dist/';
const files = fs.readdirSync(dir).filter(f => f.endsWith('.js'));

// 1. payload builder + signer 定义位置
for (const f of files) {
  const c = fs.readFileSync(dir + f, 'utf8');
  if (/function buildDeviceAuthPayloadV3|buildDeviceAuthPayloadV3\s*=/.test(c) && c.length < 400000) {
    const i = c.search(/buildDeviceAuthPayloadV3/);
    console.log('=== buildDeviceAuthPayloadV3 in ' + f + ' ===');
    console.log(c.slice(Math.max(0, i - 100), i + 1400).replace(/\s+/g, ' '));
    break;
  }
}
for (const f of files) {
  const c = fs.readFileSync(dir + f, 'utf8');
  if (/function signDevicePayload|signDevicePayload\s*=/.test(c)) {
    const i = c.search(/signDevicePayload/);
    console.log('\n=== signDevicePayload in ' + f + ' ===');
    console.log(c.slice(Math.max(0, i - 100), i + 900).replace(/\s+/g, ' '));
    break;
  }
}

// 2. 方法清单
const mf = 'server-methods-list-fdOc6DnD.js';
const mc = fs.readFileSync(dir + mf, 'utf8');
console.log('\n=== server-methods-list size=' + mc.length + ' ===');
console.log(mc.slice(0, 6000).replace(/\s+/g, ' '));
