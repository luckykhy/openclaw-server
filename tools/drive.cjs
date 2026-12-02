'use strict';

/**
 * Amoo drive helper — quoting-safe, encoding-safe wrapper around `khy phone call`.
 *
 * TWO problems this solves, both found by running it:
 *
 * 1. QUOTING. The shell here is cmd.exe, which mangles inline JSON quotes. Every
 *    prompt and shell command travels as a FILE; this helper reads it and hands it
 *    to khy.js as a single argv element via spawnSync (no shell involved).
 *
 * 2. ENCODING. The Windows console is GBK, so UTF-8 Chinese written to stdout
 *    comes back as mojibake. Therefore every result is written to a UTF-8 JSON
 *    FILE under out/, and stdout carries only an ASCII one-liner saying where the
 *    file is. Read the file (UTF-8) instead of the console.
 *
 * Usage:
 *   node drive.cjs status
 *   node drive.cjs plan   <tool> <file>       # dry run: prints the plan, executes nothing
 *   node drive.cjs ask    <file> [--timeout ms]
 *   node drive.cjs result
 *   node drive.cjs exec   <file>
 *   node drive.cjs ui
 */

const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const HERE = __dirname;
const REPO = path.resolve(HERE, '..', '..', '..', '..');
const KHY_JS = path.join(REPO, 'runtime', 'node', 'backend', 'bin', 'khy.js');
const OUT_DIR = path.join(HERE, 'out');
const ADB =
  process.env.KHY_ADB ||
  path.join(
    process.env.LOCALAPPDATA || '',
    'Android',
    'Sdk',
    'platform-tools',
    'adb.exe',
  );

function adb(args, timeoutMs = 60000) {
  const res = spawnSync(ADB, args, {
    encoding: 'utf8',
    maxBuffer: 16 * 1024 * 1024,
    timeout: timeoutMs,
    windowsHide: true,
  });
  return {
    argv: [ADB, ...args],
    status: res.status === null ? -1 : res.status,
    stdout: res.stdout || '',
    stderr: res.stderr || '',
    error: res.error ? String(res.error.message || res.error) : null,
  };
}

/** First attached device serial. The wireless-debug port changes every time the
 *  wireless-debugging toggle is flipped, so never hardcode it. */
function firstSerial() {
  const r = adb(['devices']);
  for (const line of r.stdout.split(/\r?\n/)) {
    const m = line.match(/^(\S+)\s+device\b/);
    if (m) return m[1];
  }
  return '';
}

/**
 * Discover the phone and make sure adb actually holds a live transport.
 *
 * The phone roams between the 192.168.1.x and 192.168.2.x halves of the same
 * router, and the wireless-debug port is ephemeral. When it is not attached we
 * ask mDNS for the current advertisement and connect to it. The serial is then
 * exported to the khy.js child, because the phone bridge otherwise falls back
 * to a hardcoded default that is stale (it pointed at a different subnet).
 */
function resolveDevice() {
  let serial = firstSerial();
  if (serial) return { serial, how: 'attached' };

  const mdns = adb(['mdns', 'services']);
  const targets = [];
  for (const line of mdns.stdout.split(/\r?\n/)) {
    const m = line.match(/_adb-tls-connect\._tcp\s+(\S+):(\d+)/);
    if (m) targets.push(m[1] + ':' + m[2]);
  }
  for (const target of targets) {
    adb(['connect', target], 20000);
    serial = firstSerial();
    if (serial) return { serial, how: 'mdns-connect ' + target };
  }
  return { serial: '', how: 'unreachable' };
}

function runKhy(args, opts = {}) {
  // Make sure we talk to the phone that is actually attached, never to the
  // hardcoded default serial the phone bridge falls back to.
  const device = resolveDevice();
  const env = { ...process.env };
  if (device.serial) {
    env.KHY_PHONE_BRIDGE_SERIAL = device.serial;
    env.KHY_PHONE_BRIDGE_ADB = ADB;
    env.KHY_AMOON_SERIAL = device.serial;
    env.KHY_ADB = ADB;
  }
  const res = spawnSync(process.execPath, [KHY_JS, ...args], {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    timeout: opts.timeoutMs || 15 * 60 * 1000,
    cwd: REPO,
    windowsHide: true,
    env,
  });
  return {
    argv: ['node', 'khy.js', ...args],
    serial: device.serial,
    deviceHow: device.how,
    status: res.status === null ? -1 : res.status,
    signal: res.signal || null,
    stdout: res.stdout || '',
    stderr: res.stderr || '',
    error: res.error ? String(res.error.message || res.error) : null,
  };
}

function readText(file) {
  return fs.readFileSync(path.resolve(file), 'utf8');
}

function emit(name, obj) {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const file = path.join(OUT_DIR, `${name}.json`);
  fs.writeFileSync(file, JSON.stringify(obj, null, 2), 'utf8');
  const bytes = Buffer.byteLength(obj.stdout || '', 'utf8');
  process.stdout.write(
    `OK ${name} status=${obj.status} stdoutBytes=${bytes} file=${file}\n`,
  );
  if (obj.error) process.stdout.write(`ERR ${name}: ${obj.error}\n`);
  process.exitCode = obj.status === 0 ? 0 : 1;
}

function main() {
  const [cmd, ...rest] = process.argv.slice(2);

  if (cmd === 'status') {
    emit('status', runKhy(['phone', 'status']));
    return;
  }

  if (cmd === 'plan') {
    const [tool, file] = rest;
    const payload = JSON.stringify({ prompt: readText(file) });
    emit('plan', runKhy(['phone', 'call', tool, payload]));
    return;
  }

  if (cmd === 'ask') {
    const file = rest[0];
    const tIdx = rest.indexOf('--timeout');
    const timeoutMs = tIdx >= 0 ? Number(rest[tIdx + 1]) : 420000;
    const prompt = readText(file);
    const payload = JSON.stringify({ prompt, timeout_ms: timeoutMs });
    emit('ask', runKhy(['phone', 'call', 'amoo_ask', payload, '--confirm'], { timeoutMs: timeoutMs + 180000 }));
    return;
  }

  if (cmd === 'result') {
    const wIdx = rest.indexOf('--wait');
    if (wIdx < 0) {
      emit('result', runKhy(['phone', 'call', 'amoo_result']));
      return;
    }
    // amoo_ask returns on the fast path; the reply itself lands later and is
    // polled out of amoo_result. Poll until the job is no longer running.
    const waitMs = Number(rest[wIdx + 1]) || 420000;
    const deadline = Date.now() + waitMs;
    let last = runKhy(['phone', 'call', 'amoo_result']);
    while (Date.now() < deadline && /"state"\s*:\s*"running"/.test(last.stdout)) {
      spawnSync(process.execPath, ['-e', 'setTimeout(()=>{}, 5000)']);
      last = runKhy(['phone', 'call', 'amoo_result']);
    }
    emit('result', last);
    return;
  }

  if (cmd === 'exec') {
    const file = rest[0];
    const payload = JSON.stringify({ cmd: readText(file) });
    emit('exec', runKhy(['phone', 'call', 'exec', payload, '--confirm']));
    return;
  }

  if (cmd === 'ui') {
    emit('ui', runKhy(['phone', 'call', 'ui_dump']));
    return;
  }

  // amoo_ask drives Amoo's chat through the accessibility service, so Amoo has to be
  // the foreground app. The bridge's own exec tool runs as the app uid and is
  // refused both `am start` and `input keyevent` (SecurityException), so this goes
  // through adb shell instead, which has the shell uid.
  if (cmd === 'focus') {
    const device = resolveDevice();
    if (!device.serial) {
      emit('focus', {
        status: 1,
        stdout: '',
        stderr: 'no adb device attached or reachable (' + device.how + ')',
        error: null,
      });
      return;
    }
    const start = adb([
      '-s',
      device.serial,
      'shell',
      'am start -n com.stepos.ailauncher/.chat.activity.ChatMainActivity',
    ]);
    const focus = adb([
      '-s',
      device.serial,
      'shell',
      'sleep 3; dumpsys window 2>/dev/null | grep -E "mCurrentFocus" | head -1',
    ]);
    emit('focus', {
      status: start.status === 0 && focus.status === 0 ? 0 : 1,
      serial: device.serial,
      stdout: start.stdout + "\n" + focus.stdout,
      stderr: start.stderr + "\n" + focus.stderr,
      error: null,
    });
    return;
  }

  // Generic bridge tool call: `node drive.cjs tool <tool> <argsFile>`.
  // This is the escape hatch that does NOT go through AmooLoop.ask, so a stuck
  // single-flight flag cannot block it. The phone bridge exposes ui_dump,
  // ui_type, ui_tap and friends, which is enough to drive Amoo's chat by hand.
  if (cmd === 'tool') {
    const tool = rest[0];
    const argsFile = rest[1];
    let args = {};
    if (argsFile && argsFile !== '-') {
      try {
        args = JSON.parse(fs.readFileSync(path.resolve(argsFile), 'utf8'));
      } catch (e) {
        emit('tool', {
          status: 2,
          stdout: '',
          stderr: 'bad args json: ' + String(e.message || e),
          error: null,
        });
        return;
      }
    }
    const payload = JSON.stringify(args);
    const argv = ['phone', 'call', tool, payload];
    // read tools need no confirm; actuating tools do
    const needsConfirm = /^(ui_type|ui_tap|ui_click|ui_swipe|ui_longpress|ui_back|ui_home|ui_recents|write|rm|mv|cp|mkdir|exec|start_app|open_url|share_text)$/.test(tool);
    if (needsConfirm) argv.push('--confirm');
    emit('tool', runKhy(argv));
    return;
  }

  // Report device reachability without touching anything.
  if (cmd === 'device') {
    const device = resolveDevice();
    const list = adb(['devices', '-l']);
    emit('device', {
      status: device.serial ? 0 : 1,
      stdout: 'serial=' + device.serial + ' how=' + device.how + '\n' + list.stdout,
      stderr: list.stderr,
      error: null,
    });
    return;
  }

  // Clear a stuck AmooLoop ask job.
  //
  // WHY a restart: AmooLoop.ask() is single-flight on an in-memory `askRunning`
  // flag, and AmooLoop.stopAsk() — the only thing that clears it — is not
  // reachable from any bridge tool. A job orphaned by a dropped connection
  // therefore wedges every later ask with "已有一个任务在进行中" forever.
  //
  // The restart is not free: force-stopping the package also revokes its
  // accessibility service (enabled_accessibility_services goes to null), which
  // makes ui=false and makes amoo_ask refuse with the accessibility advice.
  // So re-enable it and wait for ui=true before anything else runs.
  if (cmd === 'reset') {
    const device = resolveDevice();
    if (!device.serial) {
      emit('reset', { status: 1, stdout: '', stderr: 'phone unreachable', error: null });
      return;
    }
    const svc = 'com.khyos.khy_os_client/com.khyos.khy_os_client.KhyAccessibilityService';
    adb(['-s', device.serial, 'shell', 'am force-stop com.khyos.khy_os_client']);
    adb(['-s', device.serial, 'shell', 'am start -n com.khyos.khy_os_client/.MainActivity']);
    adb(['-s', device.serial, 'shell', `settings put secure enabled_accessibility_services ${svc}`]);
    adb(['-s', device.serial, 'shell', 'settings put secure accessibility_enabled 1']);
    let status = '';
    for (let i = 0; i < 12; i++) {
      adb(['-s', device.serial, 'shell', 'sleep 3']);
      const r = adb([
        '-s',
        device.serial,
        'shell',
        'cat /sdcard/bridge-amoobridge/status.json',
      ]);
      status = r.stdout;
      if (status.includes('"ui":true')) break;
    }
    emit('reset', {
      status: status.includes('"ui":true') ? 0 : 1,
      serial: device.serial,
      stdout: status,
      stderr: '',
      error: null,
    });
    return;
  }

  process.stdout.write(`ERR unknown subcommand: ${cmd}\n`);
  process.exitCode = 2;
}

main();
