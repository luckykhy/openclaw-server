'use strict';
const { spawnSync } = require('node:child_process');
const ADB = 'C:/Users/25789/AppData/Local/Android/Sdk/platform-tools/adb.exe';
const S = '192.168.2.46:33675';

function sh(cmd) {
  const r = spawnSync(ADB, ['-s', S, 'shell', cmd], { encoding: 'utf8', timeout: 60000 });
  return { status: r.status, out: r.stdout || '', err: r.stderr || '' };
}

const a = sh('dumpsys window | grep -E mCurrentFocus | head -1');
process.stdout.write('A status=' + a.status + ' out=' + JSON.stringify(a.out) + ' err=' + JSON.stringify(a.err.slice(0, 300)) + '\n');

const b = sh('dumpsys window | head -3');
process.stdout.write('B status=' + b.status + ' out=' + JSON.stringify(b.out.slice(0, 300)) + '\n');

const c = sh('uiautomator dump /sdcard/khyui.xml; cat /sdcard/khyui.xml');
process.stdout.write('C status=' + c.status + ' len=' + c.out.length + ' head=' + JSON.stringify(c.out.slice(0, 200)) + '\n');
