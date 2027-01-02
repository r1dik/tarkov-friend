'use strict';
// The app has no console window, so what it would print goes to app.log in its data folder, and a start that
// fails says why in an ordinary Windows message.
const fs = require('fs');
const path = require('path');
const util = require('util');
const { spawn } = require('child_process');
const KEEP = 256 * 1024;

function logToFile(dir, con = console) {
  const file = path.join(dir, 'app.log');
  try { if (fs.statSync(file).size > KEEP) fs.renameSync(file, path.join(dir, 'app.old.log')); } catch { /* none yet */ }
  for (const kind of ['log', 'warn', 'error']) {
    const print = con[kind].bind(con);
    con[kind] = (...args) => {
      try { fs.appendFileSync(file, `${new Date().toISOString()} ${kind === 'log' ? '' : `${kind}: `}${util.format(...args)}\n`); } catch { /* disk full or locked */ }
      try { print(...args); } catch { /* nobody to print to */ }
    };
  }
  return file;
}

// A message box; done when it's been closed. The text goes in the environment, so nothing in it can be read as
// a command. Windows ends this helper together with the app, so the app has to wait for it.
const BOX = "Add-Type -AssemblyName System.Windows.Forms; [void][System.Windows.Forms.MessageBox]::Show($env:TF_MESSAGE, 'Tarkov Friend', 'OK', 'Warning')";
function messageBox(text, { spawnFn = spawn, platform = process.platform } = {}) {
  if (platform !== 'win32') return Promise.resolve(false);
  return new Promise(resolve => {
    try {
      const p = spawnFn('powershell.exe', ['-NoLogo', '-NoProfile', '-Command', BOX], { windowsHide: true, stdio: 'ignore', env: { ...process.env, TF_MESSAGE: text } });
      p.on('error', () => resolve(false));
      p.on('exit', code => resolve(code === 0));
    } catch { resolve(false); }
  });
}

module.exports = { logToFile, messageBox };
