'use strict';
// Marks the built exe as a windowed program instead of a console one, so Windows opens no black window for it.
// It is one number in the file's header (Subsystem: 3 is console, 2 is windowed); nothing else changes.
// Usage: node tools/no-console.js dist/TarkovFriend.exe
const fs = require('fs');

function hideConsole(file) {
  const fd = fs.openSync(file, 'r+');
  try {
    const at = (pos, n) => { const b = Buffer.alloc(n); fs.readSync(fd, b, 0, n, pos); return b; };
    const pe = at(0x3c, 4).readUInt32LE(0);
    if (at(0, 2).toString('latin1') !== 'MZ' || at(pe, 4).toString('latin1') !== 'PE\0\0') throw new Error(`${file} is not a Windows program`);
    const pos = pe + 24 + 68, was = at(pos, 2).readUInt16LE(0);
    if (was !== 2 && was !== 3) throw new Error(`unexpected subsystem ${was}`);
    fs.writeSync(fd, Buffer.from([2, 0]), 0, 2, pos);
    return was;
  } finally { fs.closeSync(fd); }
}

if (require.main === module) console.log(`${process.argv[2]}: subsystem ${hideConsole(process.argv[2])} -> 2 (no console window)`);
module.exports = { hideConsole };
