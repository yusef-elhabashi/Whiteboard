import { promises as fs } from 'node:fs';
import * as path from 'node:path';
import { deflateSync, crc32 } from 'node:zlib';
import { assert, drag, launch, near, newBoard, origin, root, saved, shot, stubOpen, stubSave, suite, tempData, tool, readBoard } from './lib.mjs';

/** A real PNG: solid colour with a white diagonal, so orientation is visible. */
function png(w, h, [r, g, b]) {
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const o = y * (w * 3 + 1) + 1 + x * 3;
    const line = Math.abs(x / w - y / h) < 0.02;
    raw.set(line ? [255, 255, 255] : [r, g, b], o);
  }
  const chunk = (t, d) => {
    const b2 = Buffer.concat([Buffer.from(t), d]);
    const len = Buffer.alloc(4), crc = Buffer.alloc(4);
    len.writeUInt32BE(d.length); crc.writeUInt32BE(crc32(b2));
    return Buffer.concat([len, b2, crc]);
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(w, 0); head.writeUInt32BE(h, 4); head.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', head), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
const out = path.join(root, 'test-results', 'exports');
const exportAs = async (c, format, file, extra = async () => {}) => {
  await fs.rm(file, { force: true });
  await stubSave(c.app, file);
  await c.page.keyboard.press('Control+e');
  await c.page.locator(`.modal button[aria-label="${format}"]`).click();
  await extra(c.page);
  await c.page.locator('.modal .primary').click();
  await c.page.waitForSelector('.modal', { state: 'detached', timeout: 20000 });
  return fs.readFile(file);
};
const pick = (n) => (p) => p.locator(`.modal button[aria-label="${n}"]`).click();

await suite('images and export', [
  ['imports images from the computer', async (c) => {
    Object.assign(c, await launch(await tempData()));
    await fs.mkdir(out, { recursive: true });
    await fs.writeFile(path.join(c.data, 'red.png'), png(400, 200, [200, 40, 40]));
    await fs.writeFile(path.join(c.data, 'blue.png'), png(300, 300, [40, 80, 200]));
    await fs.writeFile(path.join(c.data, 'broken.png'), 'not an image');
    await newBoard(c.page);
    c.o = await origin(c.page);
    await stubOpen(c.app, [path.join(c.data, 'red.png')]);
    await tool(c.page, 'Add image');
    const { elements: e } = await saved(c.data, (x) => x.length === 1);
    assert(e[0].type === 'image' && near(e[0].w / e[0].h, 2, 0.01), 'proportions kept');
    c.img = e[0];
  }],
  ['refuses a damaged image with a message', async (c) => {
    await stubOpen(c.app, [path.join(c.data, 'broken.png')]);
    await tool(c.page, 'Add image');
    await c.page.waitForSelector('.toast.error');
    assert((await readBoard(c.data)).elements.length === 1, 'nothing added');
    await c.page.locator('.toast .x').click();
  }],
  ['moves, resizes and rotates an image', async (c) => {
    const { page, o } = c;
    await drag(page, [o.x, o.y + 30], [o.x - 200, o.y - 20], { mods: ['Control'] });
    let e = (await saved(c.data, (x) => near(x[0].x, c.img.x - 200) && near(x[0].y, c.img.y - 50), 'moved')).elements[0];
    await drag(page, [o.x + e.x + e.w, o.y + e.y + e.h], [o.x + e.x + e.w - 100, o.y + e.y + e.h - 50], { mods: ['Control'] });
    e = (await saved(c.data, (x) => near(x[0].w, e.w - 100, 3), 'resized')).elements[0];
    assert(near(e.w / e.h, 2, 0.01), 'proportions kept while resizing');
    await page.keyboard.press('Control+r');
    await saved(c.data, (x) => near(x[0].rotation, Math.PI / 2, 0.01), 'rotated');
    await page.keyboard.press('Control+z');
  }],
  ['replaces an image in place', async (c) => {
    await stubOpen(c.app, [path.join(c.data, 'blue.png')]);
    await c.page.locator('.options button[aria-label="Replace image"]').click();
    const { elements: e } = await saved(c.data, (x) => x[0].assetId !== c.img.assetId, 'new picture');
    assert(near(e[0].w, e[0].h, 0.1), 'new proportions');
  }],
  ['accepts files dropped on the canvas', async (c) => {
    const data = png(120, 80, [30, 150, 80]).toString('base64');
    await c.page.evaluate(([b64, x, y]) => {
      const bytes = Uint8Array.from(atob(b64), (ch) => ch.charCodeAt(0));
      const dt = new DataTransfer();
      dt.items.add(new File([bytes], 'drop.png', { type: 'image/png' }));
      document.querySelector('.canvas').dispatchEvent(new DragEvent('drop', { dataTransfer: dt, clientX: x, clientY: y, bubbles: true, cancelable: true }));
    }, [data, c.o.x + 250, c.o.y - 150]);
    const { elements: e } = await saved(c.data, (x) => x.length === 2);
    assert(near(e[1].x + e[1].w / 2, 250) && near(e[1].y + e[1].h / 2, -150), 'lands where dropped');
  }],
  ['pastes a picture and copies objects through the clipboard', async (c) => {
    const { page, o } = c;
    // Put the user's clipboard text back afterwards.
    const before = await c.app.evaluate(({ clipboard }) => clipboard.readText().catch(() => ''));
    try {
      await c.app.evaluate(({ clipboard, ClipboardItem }, b64) => clipboard.write([new ClipboardItem({ 'image/png': new Blob([Buffer.from(b64, 'base64')], { type: 'image/png' }) })]), png(100, 100, [120, 60, 200]).toString('base64'));
      await page.mouse.move(o.x + 100, o.y + 150);
      await page.keyboard.press('Control+v');
      await saved(c.data, (x) => x.length === 3 && x[2].type === 'image', 'pasted image');
      await tool(page, 'Rectangle');
      await drag(page, [o.x + 250, o.y + 100], [o.x + 370, o.y + 180]);
      await page.keyboard.press('Enter');
      await page.keyboard.insertText('Motor محرك');
      await page.keyboard.press('Escape');
      await saved(c.data, (x) => x[3]?.text === 'Motor محرك');
      await page.keyboard.press('Control+c');
      await page.mouse.move(o.x + 310, o.y + 240);
      await page.keyboard.press('Control+v');
      let e = (await saved(c.data, (x) => x.length === 5, 'copy pasted')).elements;
      assert(e[4].text === e[3].text && e[4].id !== e[3].id, 'independent copy');
      await page.keyboard.press('Control+x');
      await saved(c.data, (x) => x.length === 4, 'cut');
      await page.keyboard.press('Control+v');
      await saved(c.data, (x) => x.length === 5, 'pasted after cut');
      await page.keyboard.press('Control+d');
      await saved(c.data, (x) => x.length === 6, 'duplicated');
      await page.keyboard.press('Control+Shift+c');
      await page.waitForSelector('.toast:has-text("Copied as an image")');
      assert(await c.app.evaluate(({ clipboard }) => clipboard.has('image/png')), 'image on clipboard');
    } finally {
      await c.app.evaluate(({ clipboard }, t) => (t ? clipboard.writeText(t) : clipboard.clear()), before);
    }
    await page.keyboard.press('Escape');
    await shot(page, 'images');
  }],
  ['exports PNG', async (c) => {
    const f = await exportAs(c, 'PNG', path.join(out, 'board.png'), pick('2×'));
    assert(f.subarray(1, 4).toString() === 'PNG' && f.readUInt32BE(16) > 800, `PNG ${f.readUInt32BE(16)}×${f.readUInt32BE(20)}`);
    await c.page.mouse.click(c.o.x + 280, c.o.y + 110);
    const s = await exportAs(c, 'PNG', path.join(out, 'selection.png'), pick('Selection'));
    assert(s.readUInt32BE(16) < 400, `selection only: ${s.readUInt32BE(16)}`);
    await c.page.keyboard.press('Escape');
  }],
  ['exports PDF, page sized and A4', async (c) => {
    for (const [name, page] of [['board.pdf', 'Fit drawing'], ['board-a4.pdf', 'A4']]) {
      const f = await exportAs(c, 'PDF', path.join(out, name), pick(page));
      const t = f.toString('latin1');
      assert(t.startsWith('%PDF') && t.includes('%%EOF'), 'PDF file');
      assert((t.match(/\/Type\s*\/Page\b/g) ?? []).length === 1, 'exactly one page');
    }
  }],
  ['exports SVG', async (c) => {
    const t = (await exportAs(c, 'SVG', path.join(out, 'board.svg'))).toString('utf8');
    assert(t.includes('Motor محرك') && t.includes('data:image/png;base64,'), 'text and images inside');
    const err = await c.page.evaluate((s) => new DOMParser().parseFromString(s, 'image/svg+xml').querySelector('parsererror')?.textContent, t);
    assert(!err, `valid SVG: ${err}`);
  }],
  ['saves and reopens the native board file without loss', async (c) => {
    const file = path.join(out, 'board.wboard');
    const a = await readBoard(c.data);
    await exportAs(c, 'Board file', file);
    await c.page.locator('.titlebar button[title^="All boards"]').click();
    await stubOpen(c.app, [file]);
    await c.page.locator('.boards-head button', { hasText: 'Open file' }).click();
    await c.page.waitForSelector('.workspace');
    const files = (await fs.readdir(path.join(c.data, 'library', 'boards'))).filter((f) => f.endsWith('.json') && f !== `${a.id}.json`);
    assert(files.length === 1, 'new board in library');
    const b = await readBoard(c.data, files[0].replace('.json', ''));
    assert(JSON.stringify(b.elements) === JSON.stringify(a.elements), 'identical content');
    assert(JSON.stringify(b.settings) === JSON.stringify(a.settings), 'identical settings');
  }],
  ['reports a damaged board file', async (c) => {
    await c.page.locator('.titlebar button[title^="All boards"]').click();
    const f = path.join(c.data, 'bad.wboard');
    await fs.writeFile(f, '{"format":"whiteboard-bo');
    await stubOpen(c.app, [f]);
    await c.page.locator('.boards-head button', { hasText: 'Open file' }).click();
    await c.page.waitForSelector('.toast.error:has-text("damaged")');
    assert(await c.page.locator('.boards').count(), 'still on the boards screen');
  }],
]);
