'use strict';
// The page loads its scripts as plain <script> tags, which share one global scope,
// so a const or function declared twice stops the second file from running.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

test('page scripts declare no top-level name twice', () => {
  const pub = path.join(__dirname, '..', 'public');
  const html = fs.readFileSync(path.join(pub, 'index.html'), 'utf8');
  const files = [...html.matchAll(/<script src="([^"]+\.js)"/g)].map(m => m[1]).filter(f => !f.startsWith('vendor/'));
  assert.ok(files.length >= 4, 'found the page scripts');
  const seen = {};
  for (const f of files) {
    const src = fs.readFileSync(path.join(pub, f), 'utf8');
    for (const m of src.matchAll(/^(?:const|let|class|function\*?|async function)\s+([A-Za-z_$][\w$]*)/gm)) {
      (seen[m[1]] = seen[m[1]] || []).push(f);
    }
  }
  const dups = Object.entries(seen).filter(([, v]) => v.length > 1).map(([k, v]) => `${k}: ${v.join(', ')}`);
  assert.deepStrictEqual(dups, []);
});
