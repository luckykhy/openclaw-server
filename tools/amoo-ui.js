'use strict';

/**
 * Drive Amoo's chat UI over adb shell (no accessibility service, no bridge app).
 *
 * WHY this path exists: the phone bridge's amoo_ask tool is single-flight on an
 * in-memory flag whose only clearer (AmooLoop.stopAsk) is not reachable from
 * any tool, so one orphaned job wedges every later ask with
 * "已有一个任务在进行中". Restarting the bridge app to clear it force-stops
 * the package, which asynchronously revokes its accessibility service and
 * leaves the phone in a worse state. adb shell has none of those problems:
 * `uiautomator dump` brings its own instrumentation, and `input` can inject
 * events from the shell uid.
 *
 * Usage:
 *   node amoo-ui.js dump                 # print a summary of the current screen
 *   node amoo-ui.js send <promptFile>    # type into the chat box and press send
 *   node amoo-ui.js reply                # print the newest bubbles only
 */

const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const ADB =
  process.env.KHY_ADB ||
  path.join(process.env.LOCALAPPDATA || '', 'Android', 'Sdk', 'platform-tools', 'adb.exe');
const PKG = 'com.stepos.ailauncher';
const CHAT_ACTIVITY = 'com.stepos.ailauncher/.chat.activity.ChatMainActivity';
const OUT = path.join(__dirname, 'out');

function adb(args, timeoutMs = 60000) {
  const res = spawnSync(ADB, args, {
    encoding: 'utf8',
    maxBuffer: 32 * 1024 * 1024,
    timeout: timeoutMs,
    windowsHide: true,
  });
  return { status: res.status === null ? -1 : res.status, stdout: res.stdout || '', stderr: res.stderr || '' };
}

function serial() {
  const r = adb(['devices']);
  for (const line of r.stdout.split(/\r?\n/)) {
    const m = line.match(/^(\S+)\s+device\b/);
    if (m) return m[1];
  }
  return '';
}

let SERIAL = serial();
if (!SERIAL) {
  const mdns = adb(['mdns', 'services']);
  for (const line of mdns.stdout.split(/\r?\n/)) {
    const m = line.match(/_adb-tls-connect\._tcp\s+(\S+):(\d+)/);
    if (m) {
      adb(['connect', m[1] + ':' + m[2]], 20000);
      SERIAL = serial();
      if (SERIAL) break;
    }
  }
}
if (!SERIAL) {
  process.stdout.write('NO_DEVICE\n');
  process.exit(1);
}

function sh(cmd, timeoutMs = 60000) {
  return adb(['-s', SERIAL, 'shell', cmd], timeoutMs);
}

function focus() {
  sh(`am start -n ${CHAT_ACTIVITY}`);
  return sleep(2500);
}

/** Foreground package right now, e.g. "com.stepos.ailauncher". */
function foreground() {
  const r = sh("dumpsys window 2>/dev/null | grep -E 'mCurrentFocus' | head -1");
  const m = /package=([\w.]+)/.exec(r.stdout);
  return m ? m[1] : '';
}

/**
 * Bring Amoo forward and wait until it really is the foreground app.
 * A dump taken while the launcher is still up returns the home screen's tree,
 * which is how a "chat screen" with 6 nodes and no input box happens.
 */
function focusVerified(attempts = 6) {
  for (let i = 0; i < attempts; i++) {
    sh(`am start -n ${CHAT_ACTIVITY}`);
    for (let w = 0; w < 6; w++) {
      sleep(800);
      if (foreground().includes(PKG)) return true;
    }
  }
  return false;
}

function sleep(ms) {
  spawnSync(process.execPath, ['-e', `setTimeout(()=>{},${ms})`]);
}

/** Pull the current accessibility tree off the device. */
function dumpXml() {
  const d = sh('uiautomator dump /sdcard/khyui.xml');
  const r = sh('cat /sdcard/khyui.xml');
  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(path.join(OUT, 'ui.xml'), r.stdout, 'utf8');
  return { xml: r.stdout, dumpMsg: d.stdout.trim(), dumpStatus: d.status };
}

/** Dump until the tree actually belongs to Amoo and is non-trivial. */
function dumpAmoo(minNodes = 20) {
  let last = { xml: '', nodes: [], dumpMsg: '' };
  for (let i = 0; i < 4; i++) {
    const { xml, dumpMsg } = dumpXml();
    const nodes = parse(xml);
    last = { xml, nodes, dumpMsg };
    if (nodes.length >= minNodes && nodes.some((n) => n.pkg === PKG)) return last;
    sleep(1500);
  }
  return last;
}

/** Flatten the tree into node records. */
function parse(xml) {
  const nodes = [];
  const re = /<node\s+([^>]*?)\/?>/g;
  let m;
  while ((m = re.exec(xml)) !== null) {
    const attrs = {};
    const are = /(\w[\w-]*)="([^"]*)"/g;
    let a;
    while ((a = are.exec(m[1])) !== null) attrs[a[1]] = a[2];
    const b = /\[(\d+),(\d+)\]\[(\d+),(\d+)\]/.exec(attrs.bounds || '');
    nodes.push({
      cls: attrs.class || '',
      text: attrs.text || '',
      desc: attrs['content-desc'] || '',
      rid: attrs['resource-id'] || '',
      pkg: attrs.package || '',
      clickable: attrs.clickable === 'true',
      focused: attrs.focused === 'true',
      bounds: b ? [+b[1], +b[2], +b[3], +b[4]] : null,
    });
  }
  return nodes;
}

function center(n) {
  return [Math.round((n.bounds[0] + n.bounds[2]) / 2), Math.round((n.bounds[1] + n.bounds[3]) / 2)];
}

function describe(n) {
  const t = (n.text || n.desc || '').replace(/\s+/g, ' ').slice(0, 90);
  return `${n.cls.padEnd(34)} click=${n.clickable ? 'Y' : 'n'} focus=${n.focused ? 'Y' : 'n'} bounds=${JSON.stringify(n.bounds)} ${t}`;
}

/** The chat input box: an editable node, ideally inside the app. */
function findInput(nodes) {
  const edits = nodes.filter((n) => /EditText|TextInput/i.test(n.cls) && n.bounds && n.bounds[3] > 0);
  if (!edits.length) return null;
  // The composer sits at the bottom of the screen.
  edits.sort((a, b) => b.bounds[3] - a.bounds[3]);
  return edits[0];
}

/** The send control: a clickable node sitting to the right of the input box. */
function findSend(nodes, input) {
  const clicks = nodes.filter(
    (n) => n.clickable && n.bounds && n.bounds[3] > 0 && n.pkg === PKG,
  );
  const scored = clicks.map((n) => {
    let score = 0;
    const label = (n.text || n.desc || '').toLowerCase();
    if (/发送|send|提交|提交/.test(label)) score += 100;
    if (n.cls === 'android.widget.Button' || /ImageButton/.test(n.cls)) score += 20;
    if (n.bounds[1] > 2200) score += 40;
    if (input && n.bounds[0] > input.bounds[2]) score += 30;
    if (n.cls === 'android.widget.EditText') score -= 60;
    return { n, score };
  });
  scored.sort((a, b) => b.score - a.score);
  return scored.length && scored[0].score > 30 ? scored[0].n : null;
}

/** Chat bubbles: text nodes in the conversation area, in document order. */
function bubbles(nodes) {
  return nodes
    .filter((n) => n.text && n.text.trim() && n.bounds && n.bounds[3] > 0 && n.pkg === PKG)
    .filter((n) => !/EditText/.test(n.cls))
    .map((n) => ({ text: n.text.replace(/\s+/g, ' ').trim(), bounds: n.bounds, y: n.bounds[1] }));
}

const cmd = process.argv[2];

if (cmd === 'dump') {
  focusVerified();
  const { nodes, dumpMsg } = dumpAmoo();
  const input = findInput(nodes);
  const send = findSend(nodes, input);
  process.stdout.write(`device=${SERIAL} fg='${foreground()}' nodes=${nodes.length} dump='${dumpMsg}'\n`);
  process.stdout.write(`INPUT  ${input ? describe(input) : 'NOT FOUND'}\n`);
  process.stdout.write(`SEND   ${send ? describe(send) : 'NOT FOUND'}\n`);
  process.stdout.write('--- clickable nodes ---\n');
  for (const n of nodes.filter((x) => x.clickable && x.pkg === PKG && x.bounds)) {
    process.stdout.write(describe(n) + '\n');
  }
  process.stdout.write('--- last bubbles ---\n');
  for (const b of bubbles(nodes).slice(-12)) {
    process.stdout.write(`[${b.bounds.join(',')}] ${b.text.slice(0, 160)}\n`);
  }
}

if (cmd === 'reply') {
  focusVerified();
  const { nodes } = dumpAmoo();
  const bs = bubbles(nodes);
  process.stdout.write('--- last bubbles ---\n');
  for (const b of bs.slice(-14)) {
    process.stdout.write(`[${b.bounds.join(',')}] ${b.text.slice(0, 400)}\n`);
  }
}

if (cmd === 'send') {
  const promptFile = process.argv[3];
  const prompt = fs.readFileSync(promptFile, 'utf8').trim();
  focusVerified();
  const { nodes } = dumpAmoo();
  const input = findInput(nodes);
  if (!input) {
    process.stdout.write('NO_INPUT_BOX\n');
    process.exit(3);
  }
  const [ix, iy] = center(input);
  sh(`input tap ${ix} ${iy}`);
  sleep(1200);
  // adb input text needs %s for spaces and cannot carry non-ASCII.
  const ascii = prompt.replace(/[^\x20-\x7e]/g, ' ').replace(/ /g, '%s');
  sh(`input text "${ascii}"`);
  sleep(1500);
  const after = dumpAmoo();
  const send = findSend(after.nodes, input);
  if (send) {
    const [sx, sy] = center(send);
    sh(`input tap ${sx} ${sy}`);
    process.stdout.write(`SENT via send-button ${sx},${sy}\n`);
  } else {
    sh('input keyevent 66');
    process.stdout.write('SENT via keyevent ENTER\n');
  }
  sleep(1500);
  process.stdout.write('--- bubbles after send ---\n');
  for (const b of bubbles(dumpAmoo().nodes).slice(-6)) {
    process.stdout.write(`[${b.bounds.join(',')}] ${b.text.slice(0, 300)}\n`);
  }
}
