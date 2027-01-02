'use strict';
// The app's bundled text reader run straight in Node, so pictures can be read in the ordinary tests.
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const DIR = path.join(__dirname, '..', '..', 'public', 'vendor', 'tesseract');

// 8-bit grey as a BMP file, which the reader opens by itself.
function bmp({ data, width, height }) {
  const stride = (width + 3) & ~3, buf = Buffer.alloc(54 + 1024 + stride * height);
  buf.write('BM'); buf.writeUInt32LE(buf.length, 2); buf.writeUInt32LE(1078, 10); buf.writeUInt32LE(40, 14);
  buf.writeInt32LE(width, 18); buf.writeInt32LE(height, 22); buf.writeUInt16LE(1, 26); buf.writeUInt16LE(8, 28); buf.writeUInt32LE(stride * height, 34); buf.writeUInt32LE(256, 46);
  for (let i = 0; i < 256; i++) buf.fill(i, 54 + i * 4, 57 + i * 4);
  for (let y = 0; y < height; y++) Buffer.from(data.buffer, data.byteOffset + (height - 1 - y) * width, width).copy(buf, 1078 + y * stride);
  return buf;
}

async function makeReader() {
  const T = await require(path.join(DIR, 'tesseract-core-simd-lstm.wasm.js'))({ print: () => {}, printErr: () => {} });
  T.FS.writeFile('./eng.traineddata', zlib.gunzipSync(fs.readFileSync(path.join(DIR, 'lang', 'eng.traineddata.gz'))));
  const api = new T.TessBaseAPI();
  if (api.Init(null, 'eng', 1) === -1) throw new Error('the text reader did not start');
  return (img, { psm = 7, whitelist = '' } = {}) => {
    api.SetVariable('tessedit_pageseg_mode', String(psm));
    api.SetVariable('tessedit_char_whitelist', whitelist);
    T.FS.writeFile('/input', bmp(img));
    if (api.SetImageFile(1, 0) === 1) throw new Error('the reader could not open the picture');
    api.Recognize(null);
    return api.GetUTF8Text();
  };
}
module.exports = { makeReader };
