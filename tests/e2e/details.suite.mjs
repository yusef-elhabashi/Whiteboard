import { promises as fs } from 'node:fs';
import * as path from 'node:path';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { assert, boardsDir, drag, launch, near, newBoard, origin, readBoard, root, saved, shot, suite, tempData, tool } from './lib.mjs';

const item = (page, name) => page.locator('.menu .menu-item', { hasText: name }).first().click();
await suite('details', [
  ['double-click writes text, empty text disappears', async (c) => {
    Object.assign(c, await launch(await tempData()));
    const { page } = c;
    await newBoard(page);
    const o = (c.o = await origin(page));
    await page.mouse.dblclick(o.x - 300, o.y - 200);
    await page.keyboard.press('Escape');
    assert(await page.locator('button[aria-label="Undo"]').isDisabled(), 'nothing left behind');
    await page.mouse.dblclick(o.x - 300, o.y - 200);
    await page.keyboard.type('R = 10 k');
    await page.locator('.options button[aria-label="Insert symbol"]').click();
    await page.locator('.glyphs button[aria-label="Insert Ω"]').click();
    await page.keyboard.type(' ok');
    await page.locator('canvas.top').click({ position: { x: 700, y: 600 } });
    await saved(c.data, (e) => e.length === 1 && e[0].text === 'R = 10 kΩ ok', 'symbol inserted at the caret');
  }],
  ['drags a symbol from the library to the board', async (c) => {
    const { page } = c;
    await tool(page, 'Shapes and symbols');
    await page.locator('.symbols button[aria-label="Op-amp"]').dragTo(page.locator('canvas.top'), { targetPosition: { x: 900, y: 300 } });
    const { elements: e } = await saved(c.data, (x) => x.length === 2, 'dropped symbol');
    assert(e[1].shape === 'opamp' && near(e[1].x + e[1].w / 2, 900 - c.o.w / 2, 3), 'lands at the pointer');
    await page.locator('.symbols button[aria-label="Close"]').click();
    assert(await page.locator('.toolbar button[aria-label="Select"].active').count(), 'back to select');
  }],
  ['curved, headless, dashed, labelled connector', async (c) => {
    const { page, o } = c;
    await tool(page, 'Connector');
    await drag(page, [o.x - 200, o.y + 50], [o.x + 100, o.y + 180]);
    await page.locator('.options button[aria-label="Connector style"]').click();
    await page.locator('.pop-panel button[aria-label="Curved"]').click();
    await page.locator('.pop-panel [aria-label="End"] button[aria-label="No arrowhead"]').click();
    await page.locator('.pop-panel [aria-label="Start"] button[aria-label="Dot"]').click();
    await page.keyboard.press('Escape');
    await page.locator('.options button[aria-label="Line style"]').click();
    await page.locator('.pop-panel button[aria-label="Dashed"]').click();
    await page.locator('.pop-panel input[aria-label="Thickness"]').fill('4');
    await page.locator('.pop-panel input[aria-label="Opacity"]').fill('50');
    await page.keyboard.press('Escape');
    await page.keyboard.press('Enter');
    await page.keyboard.type('feedback');
    await page.keyboard.press('Escape');
    const { elements: e } = await saved(c.data, (x) => x[2]?.text === 'feedback');
    const l = e[2];
    assert(l.routing === 'curve' && l.path.length === 8 && l.headEnd === 'none' && l.headStart === 'dot', 'shape of the line');
    assert(l.dash === 'dashed' && l.strokeWidth === 4 && l.opacity === 0.5, 'style of the line');
    await shot(page, 'connector-style');
  }],
  ['right-click menu acts on objects', async (c) => {
    const { page, o } = c;
    const x = o.x + 900 - o.w / 2, y = o.y + 300 - o.h / 2;
    await page.mouse.click(x, y, { button: 'right' });
    await item(page, 'Duplicate');
    await saved(c.data, (e) => e.length === 4);
    await page.mouse.click(x + 20, y + 20, { button: 'right' });
    await item(page, 'Send to back');
    await saved(c.data, (e) => e[0].shape === 'opamp');
    await page.mouse.click(x + 20, y + 20, { button: 'right' });
    await item(page, 'Rotate 90°');
    await saved(c.data, (e) => e.some((k) => near(k.rotation, Math.PI / 2, 0.01)), 'rotated');
    await page.mouse.click(x + 20, y + 20, { button: 'right' });
    await page.locator('.menu .menu-item.danger').click();
    await saved(c.data, (e) => e.length === 3, 'deleted');
    await page.mouse.click(o.x - 500, o.y + 250, { button: 'right' });
    await item(page, 'Select all');
    await page.locator('.options button[aria-label="Group"]').waitFor();
    await page.keyboard.press('Escape');
  }],
  ['right-drag moves the board without opening the menu', async (c) => {
    const { page, o } = c;
    const v = (await readBoard(c.data)).view;
    await page.mouse.move(o.x, o.y);
    await page.mouse.down({ button: 'right' });
    await page.mouse.move(o.x + 60, o.y + 40, { steps: 5 });
    await page.mouse.up({ button: 'right' });
    await saved(c.data, (e, d) => near(d.view.x, v.x - 60) && near(d.view.y, v.y - 40), 'moved');
    assert(!(await page.locator('.menu').count()), 'no menu');
    await page.mouse.move(o.x + 60, o.y + 40);
    await page.mouse.down({ button: 'middle' });
    await page.mouse.move(o.x, o.y, { steps: 5 });
    await page.mouse.up({ button: 'middle' });
    await saved(c.data, (e, d) => near(d.view.x, v.x), 'moved back');
  }],
  ['Alt-drag copies, Escape cancels a drag', async (c) => {
    const { page, o } = c;
    await tool(page, 'Rectangle');
    await drag(page, [o.x - 400, o.y + 100], [o.x - 300, o.y + 160], { mods: ['Control'] });
    await saved(c.data, (e) => e.length === 4);
    await page.keyboard.down('Alt');
    await drag(page, [o.x - 350, o.y + 130], [o.x - 350, o.y + 230]);
    await page.keyboard.up('Alt');
    const { elements: e } = await saved(c.data, (x) => x.length === 5, 'copy');
    assert(near(e[4].y, e[3].y + 100, 4), 'original stays');
    const before = JSON.stringify(e);
    await page.mouse.move(o.x - 350, o.y + 230);
    await page.mouse.down();
    await page.mouse.move(o.x, o.y, { steps: 4 });
    await page.keyboard.press('Escape');
    await page.mouse.up();
    await page.waitForTimeout(600);
    assert(JSON.stringify((await readBoard(c.data)).elements) === before, 'drag cancelled');
  }],
  ['resizes several objects together', async (c) => {
    const { page, o } = c;
    await page.keyboard.press('Escape');
    await drag(page, [o.x - 420, o.y + 80], [o.x - 270, o.y + 290]);
    const a = (await readBoard(c.data)).elements.slice(3);
    const right = o.x + a[1].x + a[1].w, bottom = o.y + a[1].y + a[1].h;
    await drag(page, [right, bottom], [right + 50, bottom + 80], { mods: ['Control'] });
    const { elements: e } = await saved(c.data, (x) => x[3].w > a[0].w + 20 && x[4].w > a[1].w + 20, 'both larger');
    assert(near(e[3].w / e[3].h, a[0].w / a[0].h, 0.05), 'proportions kept');
    await page.keyboard.press('Control+2');
    await page.waitForFunction(() => parseInt(document.querySelector('.zoom').textContent) > 120);
    await page.keyboard.press('Control+0');
    await page.waitForFunction(() => document.querySelector('.zoom').textContent === '100%');
  }],
  ['mouse wheel can be set to zoom', async (c) => {
    const { page, o } = c;
    await page.locator('button[aria-label="Settings"]').click();
    await page.locator('.settings button[aria-label="Zooms"]').click();
    await page.keyboard.press('Escape');
    await page.mouse.move(o.x, o.y);
    await page.mouse.wheel(0, -100);
    await page.waitForFunction(() => parseInt(document.querySelector('.zoom').textContent) > 110);
    const s = JSON.parse(await fs.readFile(path.join(c.data, 'library', 'settings.json'), 'utf8'));
    assert(s.wheel === 'zoom', 'remembered');
  }],
  ['shows a failed save, keeps the work and retries', async (c) => {
    const { page, o } = c;
    const { id } = await readBoard(c.data);
    const file = path.join(boardsDir(c.data), `${id}.json`);
    await fs.rm(file);
    await fs.mkdir(path.join(file, 'x'), { recursive: true }); // a folder in the way makes writing impossible
    await tool(page, 'Rectangle');
    await page.mouse.click(o.x + 200, o.y - 250);
    await page.waitForSelector('.save.error', { timeout: 8000 });
    await fs.rm(file, { recursive: true });
    await page.waitForSelector('.save:not(.error)', { timeout: 9000 });
    await saved(c.data, (e) => e.length === 6, 'saved after the problem went away');
  }],
  ['opens a board file passed by Explorer in the running window', async (c) => {
    const file = path.join(c.data, 'مشروع lab.wboard');
    const doc = await readBoard(c.data);
    await fs.writeFile(file, JSON.stringify({ ...doc, name: 'From Explorer', assets: {} }));
    const exe = process.env.WB_EXE ?? createRequire(import.meta.url)('electron');
    const env = { ...process.env, WHITEBOARD_DATA: c.data };
    const second = spawn(exe, process.env.WB_EXE ? [file] : [root, file], { env });
    await c.page.waitForFunction(() => document.querySelector('.board-name')?.value === 'From Explorer');
    await new Promise((r) => (second.exitCode !== null ? r() : second.once('exit', r)));
  }],
]);
