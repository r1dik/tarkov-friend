'use strict';
// Puts one TRACED_FLOORS entry (JSON file) in place of the entry with the same map, first name and floor.
// Usage: node tools/apply-entry.js entry.json
const fs = require('fs'), path = require('path'), vm = require('vm');
const file = path.join(__dirname, '..', 'public', 'traced-floors.js');
const text = fs.readFileSync(file, 'utf8');
const at = text.indexOf('window.TRACED_FLOORS = ');
const w = {}; vm.runInNewContext(text, { window: w });
const e = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const i = w.TRACED_FLOORS.findIndex(t => t.map === e.map && t.floor === e.floor && t.names[0] === e.names[0]);
if (i < 0) throw new Error('no such entry');
w.TRACED_FLOORS[i] = e;
fs.writeFileSync(file, text.slice(0, at) + 'window.TRACED_FLOORS = ' + JSON.stringify(w.TRACED_FLOORS) + ';\n');
console.log('replaced entry', i);
