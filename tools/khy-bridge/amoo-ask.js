'use strict';
/*
 * amoo-ask — one-shot: ask Amoo (through the phone) and print its reply.
 *
 *   node amoo-ask.js "你的问题" [--timeout 420]
 *
 * Prereqs (one-time):
 *   1. adb wireless debugging on, phone reachable (auto-discovered via mDNS)
 *   2. khy-os app running + accessibility ON (phone: Settings > Accessibility)
 *   3. Amoo chat page in the FOREGROUND (script checks and tells you)
 *   4. `adb forward tcp:8896 tcp:8896` (script ensures it)
 *
 * Output: Amoo's reply text on stdout (UTF-8), diagnostics on stderr.
 */
const { spawnSync } = require('node:child_process');
const http = require('node:http');

const ADB = process.env.KHY_ADB || 'C:\\Users\\25789\\AppData\\Local\\Android\\Sdk\\platform-tools\\adb.exe';

function adb(args, timeoutMs = 120000) {
  const r = spawnSync(ADB, args, { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024, timeout: timeoutMs, windowsHide: true });
  return { stdout: r.stdout || '', stderr: r.stderr || '' };
}

function findSerial() {
  if (process.env.KHY_SERIAL) return process.env.KHY_SERIAL;
  for (const line of adb(['devices']).stdout.split(/\r?\n/)) {
    const m = line.match(/^(\S+)\s+device\b/);
    if (m) return m[1];
  }
  for (const line of adb(['mdns', 'services']).stdout.split(/\r?\n/)) {
    const m = line.match(/_adb-tls-connect\._tcp\s+(\S+):(\d+)/);
    if (m) {
      adb(['connect', `${m[1]}:${m[2]}`], 25000);
      for (const l2 of adb(['devices']).stdout.split(/\r?\n/)) {
        const m2 = l2.match(/^(\S+)\s+device\b/);
        if (m2) return m2[1];
      }
    }
  }
  return '';
}

const args = process.argv.slice(2);
let prompt = null, timeoutS = 420;
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--timeout') timeoutS = Number(args[++i]) || 420;
  else if (!prompt) prompt = args[i];
}
if (!prompt) { console.error('usage: node amoo-ask.js "question" [--timeout 420]'); process.exit(1); }

const serial = findSerial();
if (!serial) { console.error('no adb device (turn on wireless debugging)'); process.exit(1); }
adb(['-s', serial, 'forward', 'tcp:8896', 'tcp:8896']);
const token = adb(['-s', serial, 'shell', 'cat /sdcard/bridge-amoobridge/token.txt']).stdout.trim();
if (!token) { console.error('bridge token empty (khy-os app running?)'); process.exit(1); }

function call(tool, toolArgs) {
  return new Promise((resolve, reject) => {
    const body = JSON.stringify({ tool, args: toolArgs || {} });
    const req = http.request({
      host: '127.0.0.1', port: 8896, path: '/call', method: 'POST',
      headers: { 'Authorization': 'Bearer ' + token, 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) },
    }, (res) => {
      let b = '';
      res.on('data', (d) => b += d);
      res.on('end', () => { try { resolve(JSON.parse(b)); } catch (e) { reject(new Error(b.slice(0, 200))); } });
    });
    req.on('error', reject);
    req.write(body);
    req.end();
  });
}

(async () => {
  const ping = await call('ping');
  if (!ping.ui) {
    console.error('accessibility is OFF on the phone. Enable it once:');
    console.error('  Settings > Accessibility > downloaded apps > khy App');
    process.exit(2);
  }

  const ask = await call('amoo_ask', { prompt });
  if (!ask.ok) {
    if (ask.code === 'amoo_not_foreground') {
      console.error('Amoo is not in the foreground. Open its chat page, then re-run.');
      console.error('  (tip) adb shell am start -n com.stepos.ailauncher/.chat.activity.ChatMainActivity');
    } else {
      console.error('amoo_ask failed:', ask.code || '', ask.error || '');
    }
    process.exit(3);
  }

  process.stderr.write(`asking (job ${ask.job || ''}), waiting up to ${timeoutS}s...\n`);
  const deadline = Date.now() + timeoutS * 1000;
  let last = null;
  while (Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 5000));
    let res;
    try { res = await call('amoo_result'); } catch (e) { continue; }
    if (res && res.reply) { last = res.reply; break; }
    if (res && res.state === 'done' && !res.reply) { last = res; break; }
    if (res && res.state === 'failed') { console.error('amoo job failed:', JSON.stringify(res).slice(0, 300)); process.exit(4); }
    last = res;
  }
  if (last && last.reply) { console.log(last.reply); process.exit(0); }
  // fall back: read the reply bubble straight off the screen
  const dump = await call('ui_dump');
  const texts = [];
  const re = /content-desc="([^"]{6,})"/g;
  let m;
  while ((m = re.exec(dump.xml || '')) !== null) texts.push(m[1]);
  const joined = texts.join('\n');
  if (joined.length > 20) { console.log(joined); process.exit(0); }
  console.error('no reply captured within budget; last state: ' + JSON.stringify(last || {}).slice(0, 200));
  process.exit(5);
})().catch((e) => { console.error(e.message); process.exit(1); });
