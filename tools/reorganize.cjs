'use strict';
/**
 * Reorganise the downloaded server tree into a navigable layout.
 *
 * The download arrived as a mirror of the server's absolute paths (etc/, tmp/,
 * usr/, var/, root/...), which is faithful but hard to navigate: project files
 * sit three levels down inside OS-looking directories. This moves that mirror
 * wholesale into _server-mirror/ (one rename per entry, so no data is copied)
 * and builds a purpose-organised view at the top level out of directory
 * junctions, which cost no disk space.
 *
 * Junctions are used rather than copies because the tree is 937 MB; they are
 * also why the top level must not be moved as a whole — a junction stores an
 * absolute target, so relocating this folder breaks the links (the data in
 * _server-mirror/ stays intact and complete either way).
 */
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const ROOT = 'D:/Portable/openclaw-server';
const MIRROR = path.join(ROOT, '_server-mirror');
const TARBALLS = path.join(ROOT, '_tarballs');
const TOOLS_SRC = 'D:/Portable/khy-os/works/data/khy/amoo-drive';

const log = (m) => process.stdout.write(m + '\n');

function sh(cmd, args, opts) {
  return execFileSync(cmd, args, { encoding: 'utf8', windowsHide: true, ...opts });
}

// ── 1. move the raw mirror aside ────────────────────────────────────────────
fs.mkdirSync(MIRROR, { recursive: true });
fs.mkdirSync(TARBALLS, { recursive: true });

const rawDirs = ['etc', 'home', 'opt', 'root', 'srv', 'tmp', 'usr', 'var', 'openclaw'];
for (const d of rawDirs) {
  const from = path.join(ROOT, d);
  if (!fs.existsSync(from)) continue;
  const to = path.join(MIRROR, d);
  fs.renameSync(from, to);
  log('moved  ' + d + '  ->  _server-mirror/' + d);
}

for (const f of fs.readdirSync(ROOT)) {
  if (f.endsWith('.tar.gz')) {
    fs.renameSync(path.join(ROOT, f), path.join(TARBALLS, f));
    log('moved  ' + f + '  ->  _tarballs/');
  }
}

// ── 2. purpose-organised view ───────────────────────────────────────────────
// name -> path inside the mirror
const VIEW = {
  'openclaw-app': 'openclaw',
  'openclaw-state': 'root/.openclaw',
  'plugins-dist': 'var/cache/openclaw_assets',
  'installers': 'root/.openclaw-install',
  'internal-skills': 'root/.internal-skills',
  'agent-binaries': 'usr/local/bin',
  'access-path': 'opt/relay-ws',
  'openclaw-logs': 'tmp/openclaw',
  'sandbox-init': 'tmp/sandbox-init-tail.QnUWmt.sh',
};

// Groupings that need more than one source become a real directory holding
// junctions, so the top level still reads as one entry.
const GROUPS = {
  services: {
    's6-overlay': 'etc/s6-overlay',
    nginx: 'etc/nginx',
    ssh: 'etc/ssh',
    botenvd: 'etc/botenvd',
  },
  configs: {
    botagent: 'root/.botagent',
    'ability-cli': 'root/.ability-cli',
    botenv: 'root/.botenv',
    vm: 'root/.vm',
    'session-log': 'root/.session_log',
    'plugin-adapter-service': 'root/.plugin-adapter-service',
    'lark-cli': 'root/.lark-cli',
    'assets-install-state': 'root/.openclaw-assets-install-state',
    sshKeys: 'root/.ssh',
    localBin: 'root/.local',
    bashrc: 'root/.bashrc',
    profile: 'root/.profile',
  },
  tunnelTooling: {
    'cloudflare-tunnel': 'opt/tunnel',
    chisel: 'tmp/chisel',
    cloudflared: 'tmp/cf2',
    cloudflaredTgz: 'tmp/cf.tgz',
    frpc: 'tmp/frp_0.61.1_linux_amd64',
    frpcTgz: 'tmp/frp.tgz',
    frpcExtracted: 'tmp/tmp.IRiDuV461k',
    botenvdStaging: 'tmp/tmp.Xf0iTZEKqg',
  },
  logs: {
    openclaw: 'var/log/openclaw',
    botenvd: 'var/log/botenvd',
    runtime: 'tmp/openclaw',
  },
};

/**
 * Create a junction. Relative paths are used deliberately: `mklink /J` invoked
 * through `cmd /c` mangles quoted absolute paths (backslashes get eaten), while
 * the same command with bare relative paths works.
 */
function junction(linkPath, target) {
  if (!fs.existsSync(target)) {
    log('  SKIP (missing): ' + target);
    return false;
  }
  if (fs.existsSync(linkPath)) fs.rmSync(linkPath, { recursive: true, force: true });
  const relLink = path.relative(ROOT, linkPath);
  const relTarget = path.relative(ROOT, target);
  sh('cmd', ['/c', 'mklink', '/J', relLink, relTarget], { cwd: ROOT });
  return true;
}

log('\n--- top-level junctions ---');
for (const [name, rel] of Object.entries(VIEW)) {
  const target = path.join(MIRROR, rel);
  if (junction(path.join(ROOT, name), target)) log('link  ' + name + '  ->  _server-mirror/' + rel);
}

log('\n--- grouped junctions ---');
for (const [group, entries] of Object.entries(GROUPS)) {
  fs.mkdirSync(path.join(ROOT, group), { recursive: true });
  for (const [name, rel] of Object.entries(entries)) {
    const target = path.join(MIRROR, rel);
    if (junction(path.join(ROOT, group, name), target)) log('link  ' + group + '/' + name);
  }
}

// ── 3. the tooling used to fetch all of this ────────────────────────────────
const toolsDst = path.join(ROOT, 'tools');
fs.mkdirSync(toolsDst, { recursive: true });
if (fs.existsSync(TOOLS_SRC)) {
  for (const f of fs.readdirSync(TOOLS_SRC)) {
    const from = path.join(TOOLS_SRC, f);
    if (!fs.statSync(from).isFile()) continue;
    fs.copyFileSync(from, path.join(toolsDst, f));
  }
  log('\ncopied ' + fs.readdirSync(toolsDst).length + ' tooling files -> tools/');
}

log('\nDONE');
