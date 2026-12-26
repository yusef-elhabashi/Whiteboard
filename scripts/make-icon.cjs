// Renders the app icon with Electron and packs it into build/icon.ico (run: npm run icon).
const { app, BrowserWindow } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

const svg = (s) => `<svg xmlns="http://www.w3.org/2000/svg" width="${s}" height="${s}" viewBox="0 0 64 64">
<rect x="2" y="2" width="60" height="60" rx="14" fill="#0b7a5b"/>
<rect x="11" y="13" width="42" height="33" rx="5" fill="#fbfcfb"/>
<path d="M24 53.5L27.5 46M40 53.5L36.5 46" stroke="#fbfcfb" stroke-width="4" stroke-linecap="round"/>
<path d="M18.5 36C22 24 26.5 22 28.5 27S33 36.5 36.5 30S42 22 45.5 22.5" fill="none" stroke="#0b7a5b" stroke-width="4.6" stroke-linecap="round"/>
</svg>`;
const sizes = [16, 24, 32, 48, 64, 128, 256];

app.disableHardwareAcceleration();
app.whenReady().then(async () => {
  const w = new BrowserWindow({ show: false, webPreferences: { offscreen: true } });
  await w.loadURL('data:text/html,<canvas>');
  const pngs = [];
  for (const s of sizes) {
    const url = await w.webContents.executeJavaScript(`new Promise((ok) => { const i = new Image(); i.onload = () => { const c = document.createElement('canvas'); c.width = c.height = ${s}; c.getContext('2d').drawImage(i, 0, 0, ${s}, ${s}); ok(c.toDataURL('image/png')); }; i.src = 'data:image/svg+xml;base64,${Buffer.from(svg(s)).toString('base64')}'; })`);
    pngs.push(Buffer.from(url.split(',')[1], 'base64'));
  }
  const head = Buffer.alloc(6 + 16 * sizes.length);
  head.writeUInt16LE(1, 2);
  head.writeUInt16LE(sizes.length, 4);
  let at = head.length;
  sizes.forEach((s, i) => {
    const o = 6 + 16 * i;
    head[o] = head[o + 1] = s === 256 ? 0 : s;
    head.writeUInt16LE(1, o + 4);
    head.writeUInt16LE(32, o + 6);
    head.writeUInt32LE(pngs[i].length, o + 8);
    head.writeUInt32LE(at, o + 12);
    at += pngs[i].length;
  });
  const dir = path.join(__dirname, '../build');
  fs.writeFileSync(path.join(dir, 'icon.ico'), Buffer.concat([head, ...pngs]));
  fs.writeFileSync(path.join(dir, 'icon.png'), pngs.at(-1));
  app.quit();
});
