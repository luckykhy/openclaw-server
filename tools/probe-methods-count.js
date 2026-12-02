// 一次性：数 BASE_METHODS 条数
const fs = require('fs');
const c = fs.readFileSync('D:/Portable/openclaw-server/openclaw-app/dist/server-methods-list-fdOc6DnD.js', 'utf8');
const i = c.indexOf('BASE_METHODS = [');
const j = c.indexOf('];', i);
const seg = c.slice(i, j);
const names = [...seg.matchAll(/"([^"]+)"/g)].map((m) => m[1]);
console.log('BASE_METHODS count=' + names.length);
console.log(names.join(' '));
