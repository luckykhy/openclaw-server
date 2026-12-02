'use strict';
const fs = require('node:fs');
const p = require('node:path').join(__dirname, 'reconnect.js');
const lines = fs.readFileSync(p, 'utf8').split('\n');
for (let i = 0; i < lines.length; i++) {
  if (lines[i].includes('mdns') && lines[i].includes('.split(') && lines[i].includes('\\r?')) {
    lines[i] = "  const mdns = adb(['mdns', 'services']).stdout.split(String.fromCharCode(10));";
    console.log('patched line ' + (i + 1));
  }
}
fs.writeFileSync(p, lines.join('\n'), 'utf8');
console.log('ok');
