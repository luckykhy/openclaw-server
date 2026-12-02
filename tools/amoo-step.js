'use strict';

/**
 * A small, verifiable stepper for Amoo's chat UI.
 *
 * The chat lives inside the StepOS launcher, and the phone keeps stealing
 * focus (notification popups, other apps). So every step is bracketed by a
 * check: we confirm the chat is really on screen and really has a composer
 * before acting, and confirm it again afterwards. A step that cannot be
 * verified says so instead of pretending.
 *
 * Usage:
 *   node amoo-step.js state                    # where are we
 *   node amoo-step.js tap <x> <y>              # tap, then report
 *   node amoo-step.js type <file>              # type text into the composer
 *   node amoo-step.js send <file>              # type + send
 *   node amoo-step.js buttons                  # list the composer's button row
 *   node amoo-step.js wait <seconds>           # wait, then report bubbles
 */

const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const ADB =
  process.env.KHY_ADB ||
  path.join(process.env.LOCALAPPDATA || '', 'Android', 'Sdk', 'platform-tools', 'adb.exe');
const PKG = 'com.stepos.ailauncher';
const CHAT = 'com.stepos.ailauncher/.chat.activity.ChatMainActivity';
const OUT = path.join(__dirname, 'out');

function adb(args, timeoutMs = 90000) {
  const r = spawnSync(ADB, args, { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024, timeout: timeoutMs, windowsHide: true });
  return { status: r.status === null ? -1 : r.status, stdout: r.stdout || '', stderr: r.stderr || '' };
}

function sleep(ms) {
  spawnSync(process.execPath, ['-e', `setTimeout(()=>{},${ms})`]);
}

function findSerial() {
  for (const line of adb(['devices']).stdout.split(/\r?\n/)) {
    const m = line.match(/^(\S+)\s+device\b/);
    if (m) return m[1];
  }
  for (const line of adb(['mdns', 'services']).stdout.split(/\r?\n/)) {
    const m = line.match(/_adb-tls-connect\._tcp\s+(\S+):(\d+)/);
    if (m) {
      adb(['connect', m[1] + ':' + m[2]], 25000);
      for (const l2 of adb(['devices']).stdout.split(/\r?\n/)) {
        const m2 = l2.match(/^(\S+)\s+device\b/);
        if (m2) return m2[1];
      }
    }
  }
  return '';
}

const SERIAL = findSerial();
if (!SERIAL) {
  process.stdout.write('NO_DEVICE\n');
  process.exit(1);
}
function sh(cmd, t) {
  return adb(['-s', SERIAL, 'shell', cmd], t);
}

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
      pkg: attrs.package || '',
      clickable: attrs.clickable === 'true',
      focused: attrs.focused === 'true',
      bounds: b ? [+b[1], +b[2], +b[3], +b[4]] : null,
    });
  }
  return nodes;
}

function dump() {
  sh('uiautomator dump /sdcard/khyui.xml');
  const r = sh('cat /sdcard/khyui.xml');
  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(path.join(OUT, 'ui.xml'), r.stdout, 'utf8');
  return parse(r.stdout);
}

function foreground() {
  const r = sh("dumpsys window 2>/dev/null | grep mCurrentFocus | head -1");
  const m = /u0\s+([\w.]+)\//.exec(r.stdout) || /u0\s+([\w.]+)\s/.exec(r.stdout);
  return m ? m[1] : '?';
}

/** The chat is on screen when the launcher package owns the tree AND a composer exists. */
function chatState(nodes) {
  const own = nodes.filter((n) => n.pkg === PKG && n.bounds && n.bounds[2] > 0);
  const edits = own.filter((n) => /EditText/.test(n.cls));
  return { own, edits, ok: own.length > 5 && edits.length > 0 };
}

function composer(state) {
  const edits = state.edits.slice().sort((a, b) => b.bounds[3] - a.bounds[3]);
  return edits[0] || null;
}

function center(n) {
  return [Math.round((n.bounds[0] + n.bounds[2]) / 2), Math.round((n.bounds[1] + n.bounds[3]) / 2)];
}

/** Bring the chat forward and wait until it is verifiably there. */
function ensureChat(tries = 5) {
  for (let i = 0; i < tries; i++) {
    sh(`am start -n ${CHAT}`);
    for (let w = 0; w < 5; w++) {
      sleep(900);
      const st = chatState(dump());
      if (st.ok) return st;
    }
  }
  return chatState(dump());
}

function report(tag, state) {
  const c = composer(state);
  process.stdout.write(
    `[${tag}] fg=${foreground()} nodes=${state.own.length} composer=${c ? c.bounds.join(',') : 'NONE'} ` +
      `text=${(c ? c.text : '').replace(/\s+/g, ' ').slice(0, 120)}\n`,
  );
  const texts = state.own.filter((n) => n.text && n.text.trim() && !/EditText/.test(n.cls));
  for (const t of texts.slice(-8)) {
    process.stdout.write(`   [${t.bounds.join(',')}] ${t.text.replace(/\s+/g, ' ').slice(0, 200)}\n`);
  }
}

const cmd = process.argv[2];

if (cmd === 'state') {
  const st = ensureChat();
  report('state', st);
}

if (cmd === 'buttons') {
  const st = ensureChat();
  report('buttons', st);
  const c = composer(st);
  if (c) {
    const row = st.own.filter(
      (n) => /ImageView|Button/.test(n.cls) && n.bounds && Math.abs(n.bounds[1] - c.bounds[3]) < 260,
    );
    for (const n of row) {
      process.stdout.write(`BTN ${n.cls} ${n.bounds.join(',')} center=${center(n).join(',')} desc=${n.desc}\n`);
    }
  }
}

if (cmd === 'tap') {
  const x = Number(process.argv[3]);
  const y = Number(process.argv[4]);
  sh(`input tap ${x} ${y}`);
  sleep(3000);
  const st = chatState(dump());
  report(`tap ${x},${y}`, st);
}

if (cmd === 'type') {
  const file = process.argv[3];
  const prompt = fs.readFileSync(file, 'utf8').trim();
  const st = ensureChat();
  let c = composer(st);
  if (!c) {
    process.stdout.write('NO_COMPOSER\n');
    process.exit(3);
  }
  // The tap must land on the composer AND the field must end up focused,
  // otherwise `input text` goes nowhere (or into whatever had focus).
  let [ix, iy] = center(c);
  for (let attempt = 0; attempt < 4; attempt++) {
    sh(`input tap ${ix} ${iy}`);
    sleep(1200);
    const cur = composer(chatState(dump()));
    if (cur && cur.focused) break;
    if (cur) {
      const [jx, jy] = center(cur);
      if (jx !== ix || jy !== iy) {
        ix = jx;
        iy = jy;
      }
    }
  }
  const ascii = prompt.replace(/[^\x20-\x7e]/g, ' ').replace(/ /g, '%s');
  sh(`input text "${ascii}"`);
  sleep(1800);
  const after = chatState(dump());
  const cAfter = composer(after);
  const landed = cAfter && cAfter.text && cAfter.text.trim().length > 30;
  process.stdout.write(
    `TYPE landed=${landed ? 'YES' : 'NO'} focused=${cAfter ? cAfter.focused : '?'} ` +
      `len=${cAfter ? cAfter.text.length : 0}\n`,
  );
  report('typed', after);
}

if (cmd === 'send') {
  const file = process.argv[3];
  const prompt = fs.readFileSync(file, 'utf8').trim();
  let st = ensureChat();
  let c = composer(st);
  if (!c) {
    process.stdout.write('NO_COMPOSER\n');
    process.exit(3);
  }
  // Only send what actually landed in the composer: tapping "send" with an
  // empty composer silently does nothing, and typing into an unfocused field
  // sends the text nowhere.
  let text = (c.text || '').trim();
  if (text.length < 30) {
    let [ix, iy] = center(c);
    for (let attempt = 0; attempt < 5; attempt++) {
      sh(`input tap ${ix} ${iy}`);
      sleep(1200);
      const cur = composer(chatState(dump()));
      if (cur && cur.focused) break;
      if (cur) {
        const [jx, jy] = center(cur);
        if (jx !== ix || jy !== iy) {
          ix = jx;
          iy = jy;
        }
      }
    }
    const ascii = prompt.replace(/[^\x20-\x7e]/g, ' ').replace(/ /g, '%s');
    sh(`input text "${ascii}"`);
    sleep(1800);
    st = chatState(dump());
    c = composer(st) || c;
    text = (c.text || '').trim();
  }
  process.stdout.write(`COMPOSER len=${text.length} :: ${text.slice(0, 90)}\n`);
  if (text.length < 30) {
    process.stdout.write('TEXT_NOT_LANDED\n');
    process.exit(4);
  }
  // The send control is the clickable node IMMEDIATELY right of the composer.
  // Taking the right-most one instead opens the Amoo Store panel instead of
  // sending: in the three-button layout (mic | send | store) the store sits
  // furthest right, and only the send button appears once the composer has text.
  const rightOf = st.own
    .filter((n) => n.clickable && n.bounds && n.bounds[0] >= c.bounds[2] - 40 && n.bounds[1] > c.bounds[3] - 300)
    .sort((a, b) => a.bounds[0] - b.bounds[0]);
  if (rightOf.length) {
    const [sx, sy] = center(rightOf[0]);
    sh(`input tap ${sx} ${sy}`);
    process.stdout.write(`SENT tap ${sx},${sy}\n`);
  } else {
    sh('input keyevent 66');
    process.stdout.write('SENT keyevent 66\n');
  }
  sleep(2500);
  report('after-send', chatState(dump()));
}

if (cmd === 'wait') {
  const secs = Number(process.argv[3] || 90);
  sleep(secs * 1000);
  const st = ensureChat();
  report(`wait ${secs}s`, st);
}
