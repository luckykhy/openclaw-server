'use strict';
/**
 * Install the Tailscale client on the server.
 *
 * `tailscale up` needs an interactive browser login, so it is NOT run here:
 * faking it would either hang or silently leave the node unauthenticated. The
 * client is installed and the exact next command is reported for the operator.
 */
const { execFileSync } = require('node:child_process');
const path = require('node:path');

const RUN = path.join(__dirname, 'ssh-relay-run.cjs');
const URL_ = 'https://orchestra-mariah-committees-labor.trycloudflare.com';

const remote = [
  'if command -v tailscale >/dev/null 2>&1; then',
  '  echo "tailscale already installed"',
  'else',
  '  echo "installing tailscale"',
  '  curl -fsSL https://tailscale.com/install.sh | sh',
  'fi',
  'echo "--- version ---"',
  'tailscale version 2>&1',
  'echo "--- status (tailscale up NOT run: needs interactive login) ---"',
  'tailscale status 2>&1 | head -5',
  'echo "--- daemon ---"',
  'systemctl is-active tailscaled 2>&1 || true',
].join('\n');

process.stdout.write(execFileSync(process.execPath, [RUN, '--url', URL_, remote], {
  encoding: 'utf8',
  maxBuffer: 32 * 1024 * 1024,
  timeout: 420000,
}));
