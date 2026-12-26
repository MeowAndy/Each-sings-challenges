'use strict';
// Run "npm run icon" after replacing src/icon.png. NativeImage preserves alpha.
const { app, nativeImage } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const image = nativeImage.createFromPath(path.join(__dirname, '../src/icon.png'));
if (image.isEmpty()) throw Error('Invalid PNG icon');
const sizes = [16, 20, 24, 32, 40, 48, 64, 96, 128, 256];
const table = Buffer.alloc(6 + 16 * sizes.length);
table.writeUInt16LE(1, 2);
table.writeUInt16LE(sizes.length, 4);
let position = table.length;
const icons = sizes.map((n, i) => {
  const png = image.resize({ width: n, height: n, quality: 'best' }).toPNG();
  const at = 6 + 16 * i;
  table[at] = table[at + 1] = n % 256;
  table.writeUInt16LE(1, at + 4);
  table.writeUInt16LE(32, at + 6);
  table.writeUInt32LE(png.length, at + 8);
  table.writeUInt32LE(position, at + 12);
  position += png.length;
  return png;
});
fs.writeFileSync(path.join(__dirname, 'icon.ico'), Buffer.concat([table, ...icons]));
app.exit(0);
