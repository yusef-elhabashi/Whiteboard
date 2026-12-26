import { promises as fs } from 'node:fs';
import * as path from 'node:path';
import { randomUUID } from 'node:crypto';
import { assert, boardsDir, drag, launch, newBoard, origin, readBoard, saved, shot, suite, tempData, tool } from './lib.mjs';

/** 6000 objects: ink, shapes with text, notes. */
function bigBoard(id) {
  const base = { rotation: 0, opacity: 1, locked: false, groups: [] };
  const t = { text: '', fontSize: 14, fontFamily: 'sans', bold: false, italic: false, align: 'auto', textColor: 'ink' };
  const elements = [];
  for (let i = 0; i < 6000; i++) {
    const x = (i % 100) * 90, y = Math.floor(i / 100) * 90;
    const b = { ...base, id: `e${i}`, x, y, w: 70, h: 60 };
    if (i % 3 === 0) elements.push({ ...b, ...t, type: 'shape', shape: ['rect', 'ellipse', 'resistor'][i % 9 / 3], color: 'ink', fill: 'none', strokeWidth: 2, dash: 'solid', text: i % 2 ? 'Block' : 'نظام' });
    else if (i % 30 === 1) elements.push({ ...b, ...t, type: 'note', noteColor: '#ffe88a', text: 'Note' });
    else {
      const points = [];
      for (let k = 0; k < 40; k++) points.push(k * 1.75, 30 + Math.sin(k / 3 + i) * 28, 0.5);
      elements.push({ ...b, type: 'stroke', points, color: '#2466d8', size: 3, highlighter: false, pressure: false });
    }
  }
  return { format: 'whiteboard-board', version: 1, id, name: 'Large', createdAt: 1, updatedAt: 1, view: { x: 2000, y: 1500, zoom: 1 }, settings: { grid: 'dots', gridSize: 20, snapToGrid: false, guides: true }, elements };
}
/** Frame intervals while `act` runs. */
async function frames(page, act) {
  await page.evaluate(() => {
    const f = (window.__f = []);
    window.__run = true;
    const tick = (t) => { f.push(t); if (window.__run) requestAnimationFrame(tick); };
    requestAnimationFrame(tick);
  });
  await act();
  const d = await page.evaluate(() => { window.__run = false; return window.__f.slice(1).map((t, i) => t - window.__f[i]); });
  d.sort((a, b) => a - b);
  return { fps: Math.round(1000 / (d.reduce((s, v) => s + v, 0) / d.length)), p95: Math.round(d[Math.floor(d.length * 0.95)]), max: Math.round(d.at(-1)) };
}
const say = (n, r) => { notes.push(`${n}: ${r.fps} fps, 95% of frames within ${r.p95} ms`); console.error(notes.at(-1), `max ${r.max}`); };
const notes = [];

await suite('performance (6000 objects)', [
  ['opens a large board', async (c) => {
    c.data = await tempData();
    c.id = randomUUID();
    await fs.mkdir(boardsDir(c.data), { recursive: true });
    await fs.writeFile(path.join(boardsDir(c.data), `${c.id}.json`), JSON.stringify(bigBoard(c.id)));
    Object.assign(c, await launch(c.data, { visible: true }));
    const t = Date.now();
    await c.page.locator('.card-open').click();
    await c.page.waitForSelector('.workspace');
    await c.page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
    const ms = Date.now() - t;
    console.error('open', ms);
    assert(ms < 3000, `opened in ${ms} ms`);
    c.o = await origin(c.page);
  }],
  ['pans smoothly', async (c) => {
    await c.page.mouse.move(c.o.x, c.o.y);
    const r = await frames(c.page, async () => { for (let i = 0; i < 90; i++) await c.page.mouse.wheel(i < 45 ? 20 : -20, 15); });
    say('pan', r);
    assert(r.p95 <= 34, JSON.stringify(r));
  }],
  ['zooms smoothly', async (c) => {
    await c.page.keyboard.down('Control');
    const r = await frames(c.page, async () => { for (let i = 0; i < 80; i++) await c.page.mouse.wheel(0, i < 40 ? 5 : -5); });
    await c.page.keyboard.up('Control');
    say('zoom', r);
    assert(r.p95 <= 50, JSON.stringify(r));
  }],
  ['draws without lag', async (c) => {
    await tool(c.page, 'Pen');
    await c.page.mouse.move(c.o.x - 300, c.o.y);
    await c.page.mouse.down();
    const r = await frames(c.page, async () => { for (let i = 0; i < 150; i++) await c.page.mouse.move(c.o.x - 300 + i * 4, c.o.y + Math.sin(i / 9) * 120); });
    await c.page.mouse.up();
    say('draw', r);
    assert(r.p95 <= 34, JSON.stringify(r));
    await saved(c.data, (e) => e.length === 6001, 'stroke saved', c.id);
  }],
  ['moves many objects', async (c) => {
    await tool(c.page, 'Select');
    await drag(c.page, [c.o.x - 420, c.o.y - 260], [c.o.x + 420, c.o.y + 260]);
    const n = await c.page.locator('.options').count();
    assert(n, 'something selected');
    await c.page.keyboard.press('ArrowRight');
    const r = await frames(c.page, async () => { for (let i = 0; i < 40; i++) await c.page.keyboard.press('ArrowRight'); });
    say('move', r);
    assert(r.p95 <= 67, JSON.stringify(r));
  }],
  ['fits the whole board in view', async (c) => {
    await c.page.locator('button[aria-label="Fit everything"]').click();
    await c.page.waitForTimeout(600);
    const r = await frames(c.page, async () => { for (let i = 0; i < 40; i++) await c.page.mouse.wheel(i < 20 ? 10 : -10, 0); });
    say('pan with all 6000 visible', r);
    await shot(c.page, 'large-board');
    assert(r.p95 <= 67, JSON.stringify(r));
  }],
]);
