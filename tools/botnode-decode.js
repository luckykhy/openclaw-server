'use strict';
/*
 * botnode frame decoder — parses protobuf StreamMsg frames captured by botnode-capture.js.
 * Usage: node botnode-decode.js <frame-file-or-dir> [more-files...]
 * Tries JSON on body/textBody, falls back to hex/utf8 preview.
 */
const fs = require('fs');
const path = require('path');

function readVarint(b, p) {
  let v = 0n, shift = 0n;
  while (true) {
    if (p >= b.length) throw new Error('eof');
    const c = b[p++]; v |= BigInt(c & 0x7f) << shift;
    if (!(c & 0x80)) break; shift += 7n;
  }
  return [v <= 0x1fffffffffffffn ? Number(v) : v, p];
}
function decodeFields(b) {
  const fields = []; let p = 0;
  while (p < b.length) {
    let tag; [tag, p] = readVarint(b, p);
    const f = Number(tag >> 3), w = Number(tag & 7);
    if (w === 0) { let v; [v, p] = readVarint(b, p); fields.push({ f, w, v: v }); }
    else if (w === 2) { let l; [l, p] = readVarint(b, p); const e = p + Number(l); if (e > b.length) throw new Error('len overflow'); fields.push({ f, w, v: b.subarray(p, e) }); p = e; }
    else if (w === 5) { fields.push({ f, w, v: b.readFloatLE(p) }); p += 4; }
    else if (w === 1) { fields.push({ f, w, v: b.readDoubleLE(p) }); p += 8; }
    else throw new Error('wire ' + w);
  }
  return fields;
}
function metaToString(fields) {
  // Head.MetaEntry: key=1, value=2 (both strings), repeated
  return fields.map(e => {
    let k = '', v = '';
    for (const x of decodeFields(e.v)) { if (x.f === 1) k = x.v.toString('utf8'); if (x.f === 2) v = x.v.toString('utf8'); }
    return `${k}=${v}`;
  }).join(', ');
}
function tryJson(b) {
  const s = b.toString('utf8');
  if (!/^[\s{["]/.test(s)) return null;
  try { const j = JSON.parse(s); return JSON.stringify(j); } catch (e) { return s; }
}
function decodeFrame(buf) {
  const out = [];
  const fields = decodeFields(buf);
  for (const f of fields) {
    if (f.f === 1) { // head
      const hf = decodeFields(f.v);
      const parts = [];
      for (const h of hf) {
        if (h.f === 1) parts.push(`frame_type=${h.v}`);
        else if (h.f === 2) parts.push(`conn_session_id=${h.v}`);
        else if (h.f === 3) parts.push(`meta{${metaToString([h])}}`);
        else parts.push(`f${h.f}`);
      }
      out.push('head: ' + parts.join(' | '));
    } else if (f.f === 2) { // body bytes
      const j = tryJson(f.v);
      out.push('body(' + f.v.length + 'B): ' + (j !== null ? j : '<bin> ' + f.v.toString('hex').slice(0, 200)));
    } else if (f.f === 3) { // textBody
      out.push('textBody: ' + f.v.toString('utf8').slice(0, 500));
    } else {
      out.push(`field${f.f}: ${typeof f.v === 'bigint' ? f.v : f.v.toString ? f.v.toString('hex').slice(0, 100) : f.v}`);
    }
  }
  return out.join('\n');
}
const args = process.argv.slice(2);
const files = [];
for (const a of args) {
  const st = fs.statSync(a);
  if (st.isDirectory()) {
    for (const f of fs.readdirSync(a).sort()) files.push(path.join(a, f));
  } else files.push(a);
}
for (const f of files) {
  const buf = fs.readFileSync(f);
  console.log(`===== ${path.basename(f)} (${buf.length}B) =====`);
  try { console.log(decodeFrame(buf)); } catch (e) { console.log('decode error:', e.message, 'hex:', buf.toString('hex').slice(0, 160)); }
}
