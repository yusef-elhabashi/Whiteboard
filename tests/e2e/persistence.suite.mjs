import { promises as fs } from 'node:fs';
import * as path from 'node:path';
import { assert, boardsDir, closeWindow, drag, exits, launch, near, newBoard, origin, readBoard, saved, shot, suite, tempData, tool } from './lib.mjs';

const card = (page, name) => page.locator('.card', { has: page.locator('strong', { hasText: name }) });
const menu = async (page, name, item) => {
  await card(page, name).locator('button[aria-label="Board options"]').click();
  await page.locator('.pop-panel .menu-item', { hasText: item }).click();
};
const home = async (page) => { await page.locator('.titlebar button[title^="All boards"]').click(); await page.waitForSelector('.boards'); };

await suite('boards and recovery', [
  ['keeps work after closing and reopening', async (c) => {
    c.data = await tempData();
    let s = await launch(c.data);
    await newBoard(s.page);
    const o = await origin(s.page);
    await tool(s.page, 'Rectangle');
    await drag(s.page, [o.x, o.y], [o.x + 150, o.y + 90]);
    await s.page.locator('.board-name').fill('دوائر Circuits');
    await s.page.keyboard.press('Enter');
    // Close at once, before the autosave delay has passed.
    await closeWindow(s.app);
    const b = await readBoard(c.data);
    assert(b.elements.length === 1 && b.name === 'دوائر Circuits', 'flushed on close');
    s = await launch(c.data);
    Object.assign(c, s);
    await c.page.waitForSelector('.workspace');
    assert((await c.page.locator('.board-name').inputValue()) === 'دوائر Circuits', 'same board reopened');
    assert(!(await c.page.locator('.toast').count()), 'no recovery message after a normal close');
    assert(near((await readBoard(c.data)).elements[0].w, 150), 'content intact');
  }],
  ['closes through the window button and saves text being typed', async (c) => {
    const o = await origin(c.page);
    await tool(c.page, 'Text');
    await c.page.mouse.click(o.x - 200, o.y - 100);
    await c.page.keyboard.type('half finished');
    await closeWindow(c.app);
    assert((await readBoard(c.data)).elements[1]?.text === 'half finished', 'text saved');
    Object.assign(c, await launch(c.data));
  }],
  ['recovers after the process is killed', async (c) => {
    const o = await origin(c.page);
    await tool(c.page, 'Pen');
    for (let i = 0; i < 4; i++) await drag(c.page, [o.x - 300, o.y + 60 + i * 20], [o.x - 100, o.y + 60 + i * 20]);
    await saved(c.data, (e) => e.length === 6, 'autosaved strokes');
    await exits(c.app, () => process.kill(c.pid, 'SIGKILL'));
    await new Promise((r) => setTimeout(r, 1200)); // nobody restarts an app faster than this
    Object.assign(c, await launch(c.data));
    await c.page.waitForSelector('.toast:has-text("recovered")');
    assert((await readBoard(c.data)).elements.length === 6, 'nothing lost');
    await shot(c.page, 'recovered');
  }],
  ['opens the last good copy when a file is damaged', async (c) => {
    const { id } = await readBoard(c.data);
    await closeWindow(c.app);
    const f = path.join(boardsDir(c.data), `${id}.json`);
    const good = await fs.readFile(f, 'utf8');
    await fs.writeFile(f, good.slice(0, good.length / 2));
    Object.assign(c, await launch(c.data));
    await c.page.waitForSelector('.toast.error:has-text("last good copy")');
    assert((await readBoard(c.data, id)).elements.length >= 2, 'content back');
  }],
  ['creates, renames, duplicates and deletes boards', async (c) => {
    const { page } = c;
    await home(page);
    await newBoard(page);
    await home(page);
    assert((await page.locator('.card').count()) === 2, 'two boards');
    await menu(page, 'Untitled board', 'Rename');
    await page.locator('.card input').fill('Lab notes');
    await page.keyboard.press('Enter');
    await card(page, 'Lab notes').waitFor();
    await menu(page, 'دوائر Circuits', 'Duplicate');
    await card(page, 'دوائر Circuits (copy)').waitFor();
    await page.waitForTimeout(200);
    await shot(page, 'boards');
    await menu(page, 'Lab notes', 'Delete');
    await card(page, 'Lab notes').waitFor({ state: 'detached' });
    await page.locator('.bin-link').click();
    await card(page, 'Lab notes').locator('button[aria-label="Restore"]').click();
    await page.locator('button[aria-label="Back to boards"]').click();
    await card(page, 'Lab notes').waitFor();
    await menu(page, 'Lab notes', 'Delete');
    await page.locator('.bin-link').click();
    await card(page, 'Lab notes').locator('button[aria-label="Delete forever"]').click();
    await page.locator('.modal .primary').click();
    await page.waitForSelector('.empty');
    await page.locator('button[aria-label="Back to boards"]').click();
    assert((await page.locator('.card').count()) === 2, 'two boards left');
  }],
  ['lists recent boards first and searches', async (c) => {
    const { page } = c;
    await card(page, 'Circuits (copy)').locator('.card-open').click();
    await page.waitForSelector('.workspace');
    await home(page);
    assert((await page.locator('.card strong').first().textContent()).includes('copy'), 'latest first');
    await page.locator('.boards-head input').fill('copy');
    assert((await page.locator('.card').count()) === 1, 'filtered');
    await page.locator('.boards-head input').fill('');
  }],
  ['restores an earlier version', async (c) => {
    const { page } = c;
    const name = 'Circuits (copy)';
    await card(page, name).locator('.card-open').click();
    await page.waitForSelector('.workspace');
    await page.keyboard.press('Control+a');
    await page.keyboard.press('Delete');
    await home(page);
    await card(page, name).locator('small', { hasText: '0 objects' }).waitFor();
    await menu(page, name, 'Earlier versions');
    await page.locator('.versions button').first().click();
    await card(page, name).locator('small', { hasText: /[1-9]\d* objects/ }).waitFor();
  }],
  ['light, dark and small windows', async (c) => {
    const { page } = c;
    await page.locator('button[aria-label="Settings"]').click();
    await page.locator('.settings button[aria-label="Dark"]').click();
    await page.waitForFunction(() => document.documentElement.dataset.theme === 'dark');
    await page.keyboard.press('Escape');
    await shot(page, 'boards-dark');
    await page.locator('.card-open').first().click();
    await page.waitForSelector('.workspace');
    await page.keyboard.press('Control+a');
    await shot(page, 'canvas-dark');
    await c.app.evaluate(({ BrowserWindow }) => { const w = BrowserWindow.getAllWindows()[0]; w.unmaximize(); w.setSize(700, 560); });
    await page.waitForFunction(() => innerWidth <= 720);
    await page.waitForTimeout(150);
    const clipped = await page.evaluate(() => [...document.querySelectorAll('.toolbar, .options, .viewbar')].filter((e) => { const b = e.getBoundingClientRect(); return b.left < 0 || b.right > innerWidth + 1 || b.bottom > innerHeight + 1 || b.top < 43; }).map((e) => e.className));
    await shot(page, 'small-window');
    assert(!clipped.length, `panels fit: ${clipped}`);
  }],
  ['makes no network requests', async (c) => { assert(!c.requests.length, c.requests.join()); }],
]);
