'use strict';
/**
 * Add an nginx site that reverse-proxies the OpenClaw API, on port 8080.
 *
 * Two things needed care:
 *
 * 1. Port 8080 is held by an orphan `python3 -m http.server` left over from the
 *    dead localhost.run tunnel (its /root/tunnel directory no longer exists and
 *    the tunnel URL returns 502). It serves a stale "穿透通道已连通" page. It is
 *    stopped so nginx can bind 8080; it is trivially restartable if ever needed.
 *
 * 2. The proxy target is the port OpenClaw actually listens on, measured as
 *    18789 (GET /health -> {"ok":true,"status":"live"}), not the 3000 the plan
 *    assumed. The platform's own nginx site on 9000 is left untouched.
 */
const { execFileSync } = require('node:child_process');
const path = require('node:path');

const RUN = path.join(__dirname, 'ssh-relay-run.cjs');
const URL_ = 'https://orchestra-mariah-committees-labor.trycloudflare.com';

const site = [
  'server {',
  '    listen 8080;',
  '    server_name _;',
  '',
  '    location /ping {',
  '        add_header Content-Type application/json;',
  "        return 200 '{\"status\": \"ok\", \"message\": \"pong\"}';",
  '    }',
  '',
  '    location / {',
  '        proxy_pass http://127.0.0.1:18789;',
  '        proxy_http_version 1.1;',
  '        proxy_set_header Upgrade $http_upgrade;',
  '        proxy_set_header Connection "upgrade";',
  '        proxy_set_header Host $host;',
  '        proxy_set_header X-Real-IP $remote_addr;',
  '        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;',
  '        proxy_set_header X-Forwarded-Proto $scheme;',
  '        proxy_read_timeout 3600s;',
  '        proxy_send_timeout 3600s;',
  '    }',
  '}',
  '',
].join('\n');

const b64 = Buffer.from(site, 'utf8').toString('base64');

const remote = [
  'set -e',
  // Stop the orphaned static server holding 8080. Its /root/tunnel directory is
  // gone and the tunnel URL returns 502, so nothing depends on it.
  'PID=$(ss -ltnp 2>/dev/null | grep ":8080" | grep -o "pid=[0-9]*" | head -1 | cut -d= -f2)',
  'if [ -n "$PID" ]; then echo "stopping orphan http.server pid=$PID"; kill "$PID" 2>/dev/null || true; sleep 2; fi',
  'ss -ltn | grep ":8080" || echo "8080 free"',
  `printf '%s' '${b64}' | base64 -d > /etc/nginx/sites-available/openclaw`,
  'ln -sf /etc/nginx/sites-available/openclaw /etc/nginx/sites-enabled/openclaw',
  'ls -la /etc/nginx/sites-enabled/',
  'nginx -t',
  'systemctl reload nginx 2>/dev/null || nginx -s reload 2>/dev/null || service nginx reload',
  'sleep 3',
  'echo "--- listening ---"',
  'ss -ltnp | grep -E ":8080|:9000"',
  'echo "--- 8080 checks ---"',
  'curl -s -m 10 http://127.0.0.1:8080/ping',
  'echo',
  'curl -s -m 10 -o /dev/null -w \'root_code=%{http_code}\\n\' http://127.0.0.1:8080/',
  'curl -s -m 10 http://127.0.0.1:8080/health',
  'echo',
  'echo "--- 9000 untouched ---"',
  'curl -s -m 10 -o /dev/null -w \'p9000=%{http_code}\\n\' http://127.0.0.1:9000/ping',
].join(' && ');

process.stdout.write(execFileSync(process.execPath, [RUN, '--url', URL_, remote], {
  encoding: 'utf8',
  maxBuffer: 32 * 1024 * 1024,
  timeout: 300000,
}));
