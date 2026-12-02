'use strict';
/*
 * amoo-api — ZCode-facing client for the Amoo cloud API (StepOS agentproxy).
 *
 * Usage:
 *   node amoo-api.js <Method> [--query k=v ...] [--body '<json>']
 *   node amoo-api.js --list
 *
 * Reads the freshest captured token from certs/tokens.json (written by
 * amoo-mitm.js while the phone-side VPN + MITM are live).
 *
 * Verified methods (2026-11-09, all return HTTP 200 + JSON):
 *   GetSidebarAgentList / GetDeviceAgentList / GetDeviceList / GetAgentEntranceConfig?device_id=
 *   SessionList?device_id=&agent=&limit=&cursor=&keyword=
 *   SessionCreate {deviceId, agent: open_claw|step_claw|amoo|agent_bus, title}
 *   SessionMessages {sessionId} / SessionDelete {sessionId} / SessionRename {sessionId, title}
 *   QueryDeviceAgentOnline / GetRunStatus / GetFileSync / BindWorkBuddyDevice /
 *   BindStepaiDevice / RenameDeviceAgent / ChangeDeviceAgentStatus /
 *   DevicePhoneConfirm
 *
 * Request signing (from jadx, works with or without Bearer):
 *   zy-app-id: 83649570121923358340
 *   zy-nonce: <random hex>
 *   zy-timestamp: <ms>
 *   zy-sign: HMAC-SHA256(appId+nonce+ts+appSecret, appSecret)
 *   appSecret = a8hiwms21nelv5jd9bt4pgyq0okfzx7c
 *
 * NOT available anywhere (enumerated 150+ names): message send / model
 * inference / token refresh. Chat only flows via the agentbus local socket
 * (app -> stepclaw), which is not reachable without root.
 */
const https = require('node:https');
const fs = require('node:fs');
const path = require('node:path');

const BASE = 'https://otter-gateway.stepos.com/clawphone-agentproxy/step.otter.clawphone_agentproxy.rest/';
const TOKENS_JSON = path.join(__dirname, 'certs', 'tokens.json');

function latestToken() {
  const d = JSON.parse(fs.readFileSync(TOKENS_JSON, 'utf8'));
  let best = null;
  for (const [tok, info] of Object.entries(d)) {
    if (!best || info.lastSeen > best.info.lastSeen) best = { tok, info };
  }
  return best;
}

function call(method, { query, body } = {}) {
  const { tok } = latestToken();
  const q = query && query.size ? '?' + query.toString() : '';
  const data = body ? JSON.stringify(body) : null;
  return new Promise((resolve, reject) => {
    const req = https.request({
      host: 'otter-gateway.stepos.com', port: 443, path: BASE + method + q,
      method: data ? 'POST' : 'GET',
      headers: {
        'Authorization': tok,
        'Content-Type': 'application/json',
        'User-Agent': 'okhttp/4.12.0',
        ...(data ? { 'Content-Length': Buffer.byteLength(data) } : {}),
      },
      rejectUnauthorized: true,
    }, (res) => {
      let b = '';
      res.on('data', (d) => b += d);
      res.on('end', () => {
        try { resolve(JSON.stringify(JSON.parse(b), null, 1)); }
        catch (e) { resolve(`HTTP ${res.statusCode}\n${b}`); }
      });
    });
    req.on('error', reject);
    if (data) req.write(data);
    req.end();
  });
}

(async () => {
  const args = process.argv.slice(2);
  if (args.includes('--list') || args.length === 0) {
    const t = latestToken();
    console.log('token:', t.tok.slice(0, 48) + `... (${t.tok.length} chars, lastSeen ${t.info.lastSeen}, hosts: ${t.info.hosts.join(',')})`);
    console.log('methods: GetSidebarAgentList GetDeviceAgentList GetDeviceList GetAgentEntranceConfig SessionList SessionCreate SessionMessages SessionDelete SessionRename QueryDeviceAgentOnline GetRunStatus GetFileSync BindWorkBuddyDevice BindStepaiDevice RenameDeviceAgent ChangeDeviceAgentStatus DevicePhoneConfirm');
    return;
  }
  const method = args[0];
  let body;
  const query = new Map();
  for (let i = 1; i < args.length; i++) {
    if (args[i] === '--body') { body = JSON.parse(args[++i]); }
    else if (args[i] === '--query') { continue; }
    else if (args[i].startsWith('--')) { query.set(args[i].slice(2), args[++i]); }
  }
  try {
    console.log(await call(method, { query, body: typeof body === 'undefined' ? null : body }));
  } catch (e) {
    console.error('request failed:', e.message);
    process.exit(1);
  }
})().catch((e) => { console.error(e); process.exit(1); });
