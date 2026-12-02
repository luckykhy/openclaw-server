'use strict';
/**
 * Final acceptance pass over SSH: prove each deliverable with a command whose
 * output is the evidence, rather than asserting it.
 */
const { execFileSync } = require('node:child_process');
const path = require('node:path');

const RUN = path.join(__dirname, 'ssh-relay-run.cjs');
const URL_ = 'https://orchestra-mariah-committees-labor.trycloudflare.com';

const checks = [
  // 1. passwordless SSH + identity
  ['SSH_ID', 'id -un; id -u; hostname'],
  // 2. file access: write, read back, checksum
  ['FILE_WRITE_READ', 'T=/root/.openclaw/.takeover-probe; printf "probe-%s\\n" "$(date +%s)" > "$T"; cat "$T"; md5sum "$T"; rm -f "$T"; echo removed'],
  // 3. our key is the one authorized
  ['AUTHORIZED_KEY', 'md5sum /root/.ssh/authorized_keys; wc -c < /root/.ssh/authorized_keys'],
  // 4. reverse proxy actually reaching OpenClaw
  ['PROXY_8080', 'curl -s -m 10 http://127.0.0.1:8080/ping; echo; curl -s -m 10 http://127.0.0.1:8080/health; echo; curl -s -m 10 -o /dev/null -w "root=%{http_code}\\n" http://127.0.0.1:8080/'],
  // 5. nginx config valid, platform site untouched
  ['NGINX', 'nginx -t 2>&1; ss -ltn | grep -E ":8080|:9000"; curl -s -m 10 -o /dev/null -w "platform9000=%{http_code}\\n" http://127.0.0.1:9000/ping'],
  // 6. AGENTS.md appended, original preserved
  ['AGENTS_MD', 'wc -c /root/.openclaw/workspace/AGENTS.md /root/.openclaw/workspace/AGENTS.md.bak; tail -n 8 /root/.openclaw/workspace/AGENTS.md'],
  // 7. tailscale installed, daemon up, login state
  ['TAILSCALE', 'tailscale version 2>&1 | head -1; tailscale status 2>&1 | head -2'],
  // 8. security-guard untouched (we never disabled it)
  ['GUARD', 'ls -d /root/.openclaw/extensions/security-guard && echo present'],
];

for (const [name, cmd] of checks) {
  process.stdout.write('\n===== ' + name + ' =====\n');
  try {
    const out = execFileSync(process.execPath, [RUN, '--url', URL_, cmd], {
      encoding: 'utf8',
      maxBuffer: 32 * 1024 * 1024,
      timeout: 240000,
    });
    process.stdout.write(out);
  } catch (e) {
    process.stdout.write('FAILED: ' + String(e.message).slice(0, 400) + '\n');
  }
}
