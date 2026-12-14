'use strict';
// Pretends to be GitHub's latest-release API for the self-update test on the build machine.
// Usage: node fake-release-server.js <port> <exe to serve>
const http = require('http');
const fs = require('fs');
const crypto = require('crypto');
const [port, exe] = process.argv.slice(2);
const buf = fs.readFileSync(exe);
const sha = crypto.createHash('sha256').update(buf).digest('hex');
const base = `http://localhost:${port}`;
http.createServer((req, res) => {
  if (req.url === '/latest') {
    res.writeHead(200, { 'content-type': 'application/json' });
    return res.end(JSON.stringify({ tag_name: 'v99.0.0', body: 'test', html_url: base, assets: [
      { name: 'TarkovFriend.exe', browser_download_url: `${base}/dl/TarkovFriend.exe`, size: buf.length },
      { name: 'TarkovFriend.exe.sha256', browser_download_url: `${base}/dl/TarkovFriend.exe.sha256`, size: 64 },
    ] }));
  }
  if (req.url === '/dl/TarkovFriend.exe') { res.writeHead(200, { 'content-length': buf.length }); return res.end(buf); }
  if (req.url === '/dl/TarkovFriend.exe.sha256') return res.end(`${sha}  TarkovFriend.exe\n`);
  res.writeHead(404); res.end();
}).listen(Number(port), () => console.log(`fake release server on ${base}, sha ${sha}`));
