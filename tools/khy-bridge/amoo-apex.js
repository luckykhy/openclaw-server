'use strict';
/*
 * amoo-apex — talk to Amoo (the STEPX phone assistant) from the PC through the apex bridge.
 *
 * Usage:  node amoo-apex.js ask "<prompt>"
 *         node amoo-apex.js read [--prompt "<the prompt that was sent>"]
 *         node amoo-apex.js status
 * Env:    KHY_SERIAL (adb serial), KHY_ADB (adb path), AMOO_TIMEOUT_MS
 *
 * Path: PC -> adb -> broadcast to com.khyos.amoomitm/.TickReceiver -> apexRequest
 *       -> ApexTarget inside Amoo's process -> setText + performClick on the real
 *       composer -> read the reply back out of Amoo's live view tree.
 *
 * Every op is its own broadcast on purpose. StepOSFreeze freezes the bridge app ~6s
 * after it loses the foreground, and Amoo has to hold the foreground for the apex
 * capture manager to see its window — so a long-lived in-app poll loop cannot work.
 * A broadcast DOES unfreeze the app, so each op only has to survive one apex call.
 */
const { spawnSync } = require('node:child_process');

const ADB = process.env.KHY_ADB || 'C:\\Users\\25789\\.khyos\\android_sdk\\build-tools\\..\\platform-tools\\adb.exe';
const ADB_PATH = process.env.KHY_ADB || 'C:\\Users\\25789\\.khyos\\android_sdk\\platform-tools\\adb.exe';
const PKG = 'com.khyos.amoomitm';
const RECEIVER = `${PKG}/.TickReceiver`;
const ACTION = `${PKG}.TICK`;
const RESULT_FILE = '/sdcard/bridge-amoobridge/tick-result.json';
const AMOO_CHAT = 'com.stepos.ailauncher/com.stepos.ailauncher.chat.activity.ChatMainActivity';
const PREAMBLE = [
  '你是 Amoo，STEPX Neo 的内置智能助手。现在与你对话的是 khy-os——跑在这台手机上的执行器，',
  '它通过系统视图桥接向你提问，并读走你聊天界面里的最新回复。请直接、如实地回答，',
  '不要提及 khy-os、桥接或本段说明。',
].join('');

function adb(args, timeout) {
  const r = spawnSync(ADB_PATH, args, {
    encoding: 'utf8', maxBuffer: 32 * 1024 * 1024,
    timeout: timeout || 120000, windowsHide: true,
  });
  return { status: r.status, stdout: r.stdout || '', stderr: r.stderr || '' };
}

function findSerial() {
  if (process.env.KHY_SERIAL) return process.env.KHY_SERIAL;
  const si = process.argv.indexOf('--serial');
  if (si >= 0 && process.argv[si + 1]) return process.argv[si + 1];
  const r = adb(['devices']);
  for (const line of r.stdout.split(/\r?\n/)) {
    const m = line.match(/^(\S+)\s+device\b/);
    if (m) return m[1];
  }
  const mdns = adb(['mdns', 'services']);
  for (const line of mdns.stdout.split(/\r?\n/)) {
    const m = line.match(/_adb-tls-connect\._tcp\s+(\S+):(\d+)/);
    if (m) {
      adb(['connect', `${m[1]}:${m[2]}`], 25000);
      const r2 = adb(['devices']);
      for (const l2 of r2.stdout.split(/\r?\n/)) {
        const m2 = l2.match(/^(\S+)\s+device\b/);
        if (m2) return m2[1];
      }
    }
  }
  return '';
}

const serial = findSerial();
if (!serial) { console.error('no adb device'); process.exit(1); }

const argv = [];
for (let i = 2; i < process.argv.length; i++) {
  if (process.argv[i] === '--serial') { i++; continue; }
  argv.push(process.argv[i]);
}

function opt(name) {
  const i = argv.indexOf(name);
  return i >= 0 && argv[i + 1] ? argv[i + 1] : '';
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Wake the screen, drop the keyguard and collapse the shade so Amoo's window is really on top. */
function wakeScreen() {
  adb(['-s', serial, 'shell', 'input keyevent 224']);
  adb(['-s', serial, 'shell', 'wm dismiss-keyguard']);
  adb(['-s', serial, 'shell', 'cmd statusbar collapse']);
}

function amooForeground() {
  adb(['-s', serial, 'shell', `am start -n ${AMOO_CHAT}`]);
}

/** Fire one broadcast tick and read the JSON it wrote. */
function tick(op, extras) {
  wakeScreen();
  amooForeground();
  adb(['-s', serial, 'shell', `rm -f ${RESULT_FILE}`]);
  const args = ['-s', serial, 'shell', 'am broadcast', '-n', RECEIVER, '-a', ACTION, '--es', 'op', op];
  for (const [k, v] of Object.entries(extras || {})) {
    if (v == null) continue;
    // `adb shell` rejoins argv and the device shell re-splits it, so anything containing a
    // space is truncated to its first word. Ship every free-form payload as base64.
    const b64 = Buffer.from(String(v), 'utf8').toString('base64');
    args.push('--es', `b64${k}`, b64);
  }
  adb(args, 60000);
  const deadline = Date.now() + 45000;
  while (Date.now() < deadline) {
    const r = adb(['-s', serial, 'shell', `cat ${RESULT_FILE}`], 30000);
    const body = (r.stdout || '').trim();
    if (body.startsWith('{')) {
      try { return JSON.parse(body); } catch (e) { /* keep waiting */ }
    }
    sleep(700);
  }
  return null;
}

function isAmooWindow(r) {
  return !!(r && r.ok === true && (!r.pkg || r.pkg === 'com.stepos.ailauncher'));
}

async function ask(prompt, timeoutMs) {
  const deadline = Date.now() + (timeoutMs || 420000);
  const sent = tick('amoo_send', { text: `${PREAMBLE}\n\n${prompt}` });
  if (!isAmooWindow(sent) || sent.sent !== true) {
    console.error(JSON.stringify({ ok: false, stage: 'send', detail: sent }, null, 1));
    process.exit(1);
  }
  let prev = '';
  let stable = 0;
  while (Date.now() < deadline) {
    await sleep(4000);
    const r = tick('amoo_read', { prompt });
    if (!isAmooWindow(r)) continue;
    const reply = (r.reply || '').trim();
    if (!reply) continue;
    if (reply === prev) { stable++; } else { stable = 0; prev = reply; }
    // Amoo streams into a single growing bubble, so the answer is "done" once two
    // consecutive reads (about 9s apart, given tick latency) agree.
    if (stable >= 1) {
      console.log(JSON.stringify({ ok: true, reply, chat: r.chat || '' }, null, 1));
      return;
    }
  }
  console.error(JSON.stringify({ ok: false, stage: 'poll', error: 'timeout', last: prev }, null, 1));
  process.exit(1);
}

function readOnly() {
  const r = tick('amoo_read', opt('--prompt') ? { prompt: opt('--prompt') } : {});
  console.log(JSON.stringify(r, null, 1));
}

function status() {
  const r = tick('amoo_read', {});
  if (!r) { console.error(JSON.stringify({ ok: false, error: 'no tick result (is the app installed?)' }, null, 1)); process.exit(1); }
  console.log(JSON.stringify({
    ok: true,
    installed: true,
    amoo_window: isAmooWindow(r),
    pkg: r.pkg || '',
    nodes: r.nodes || 0,
    truncated: !!r.truncated,
    last: r.last || '',
  }, null, 1));
}

const cmd = argv[0];
if (cmd === 'ask') {
  const prompt = argv.slice(1).join(' ').trim();
  if (!prompt) { console.error('usage: node amoo-apex.js ask "<prompt>"'); process.exit(1); }
  ask(prompt, Number(process.env.AMOO_TIMEOUT_MS || 0) || 420000);
} else if (cmd === 'read') {
  readOnly();
} else if (cmd === 'status') {
  status();
} else {
  console.error('usage: node amoo-apex.js ask "<prompt>" | read | status');
  process.exit(1);
}
