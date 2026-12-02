'use strict';
const fs = require('node:fs');
const xml = fs.readFileSync(process.argv[2], 'utf8');
// Unescape the XML entities the dump uses.
const text = xml
  .replace(/&lt;/g, '<')
  .replace(/&gt;/g, '>')
  .replace(/&quot;/g, '"')
  .replace(/&apos;/g, "'")
  .replace(/&amp;/g, '&');

const ips = new Set(text.match(/\b\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}\b/g) || []);
const hosts = new Set(text.match(/\b[a-z0-9][a-z0-9.-]*\.(?:lhr\.life|localhost\.run|lhr\.loca\.lt|cn|com|net|org|io|dev)\b/gi) || []);
const urls = new Set(text.match(/https?:\/\/[^\s"'<>]+/g) || []);

process.stdout.write('--- IPs ---\n' + [...ips].join('\n') + '\n');
process.stdout.write('--- hosts ---\n' + [...hosts].join('\n') + '\n');
process.stdout.write('--- urls ---\n' + [...urls].join('\n') + '\n');
process.stdout.write('--- lines mentioning tunnel/host/port ---\n');
for (const seg of text.split(/<node\s+[^>]*text="([^"]*)"/).slice(1)) {
  void seg;
}
const nodeTexts = [];
const re = /<node\s+([^>]*?)\/?>/g;
let m;
while ((m = re.exec(xml)) !== null) {
  const t = /text="([^"]*)"/.exec(m[1]);
  if (t && t[1].trim()) nodeTexts.push(t[1].replace(/&amp;/g, '&').replace(/&quot;/g, '"'));
}
for (const t of nodeTexts) {
  if (/隧道|tunnel|host|端口|port|IP|地址|服务器|内网穿透|执行系统命令/i.test(t)) {
    process.stdout.write('* ' + t.replace(/\s+/g, ' ').slice(0, 400) + '\n');
  }
}
