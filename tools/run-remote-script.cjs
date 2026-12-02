'use strict';
/**
 * Push a local shell script to the server and run it, base64-encoded.
 *
 * Inline commands get mangled by the ProxyCommand/shell layering (nested $(),
 * quotes, parens), so the script travels as base64 and is decoded on the far
 * side. That keeps the remote command a single opaque token.
 */
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const RUN = path.join(__dirname, 'ssh-relay-run.cjs');
const URL_ = 'https://orchestra-mariah-committees-labor.trycloudflare.com';
const script = fs.readFileSync(process.argv[2], 'utf8');
const b64 = Buffer.from(script, 'utf8').toString('base64');

const remote = `printf '%s' '${b64}' | base64 -d > /tmp/_audit.sh && bash /tmp/_audit.sh`;

process.stdout.write(
  execFileSync(process.execPath, [RUN, '--url', URL_, remote], {
    encoding: 'utf8',
    maxBuffer: 32 * 1024 * 1024,
    timeout: 420000,
  }),
);
