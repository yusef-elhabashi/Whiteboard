import { assert, drag, launch, near, newBoard, origin, saved, shot, suite, tempData, tool } from './lib.mjs';

const place = async (page, name, x, y) => {
  if (!(await page.locator('.symbols').count())) await tool(page, 'Shapes and symbols');
  await page.locator('.symbols input').fill(name);
  await page.locator(`.symbols button[aria-label="${name}"]`).click();
  await page.mouse.click(x, y);
};
const label = async (page, text) => {
  await page.keyboard.press('Enter');
  await page.keyboard.insertText(text);
  await page.keyboard.press('Escape');
};
await suite('diagrams', [
  ['builds a control loop from symbols', async (c) => {
    Object.assign(c, await launch(await tempData()));
    const { page } = c;
    await newBoard(page);
    c.o = await origin(page);
    const { o } = c;
    await place(page, 'Summing junction (+ −)', o.x - 200, o.y - 100);
    await place(page, 'Controller', o.x - 20, o.y - 100);
    await place(page, 'Transfer function', o.x + 200, o.y - 100);
    await place(page, 'Take-off point', o.x + 350, o.y - 100);
    await place(page, 'Feedback element', o.x + 90, o.y + 60);
    const { elements: e } = await saved(c.data, (x) => x.length === 5);
    assert(e[1].text === 'C(s)' && e[2].text === 'G(s)', 'default labels');
    c.ids = e.map((x) => x.id);
    await page.locator('.symbols button[aria-label="Close"]').click();
  }],
  ['connects shapes with arrows and connectors', async (c) => {
    const { page, o } = c;
    const link = async (t, a, b) => { await tool(page, t); await drag(page, a, b); };
    await link('Arrow', [o.x - 170, o.y - 100], [o.x - 90, o.y - 100]);
    await link('Arrow', [o.x + 50, o.y - 100], [o.x + 130, o.y - 100]);
    await link('Line', [o.x + 270, o.y - 100], [o.x + 344, o.y - 100]);
    await link('Connector', [o.x + 350, o.y - 94], [o.x + 160, o.y + 60]);
    await link('Connector', [o.x + 20, o.y + 60], [o.x - 200, o.y - 70]);
    const { elements: e } = await saved(c.data, (x) => x.filter((l) => l.type === 'line').length === 5);
    for (const l of e.slice(5)) assert(l.start.bind && l.end.bind, `both ends attached: ${JSON.stringify([l.start, l.end])}`);
    const back = e[9].path;
    for (let i = 2; i < back.length; i += 2) assert(near(back[i], back[i - 2], 0.1) || near(back[i + 1], back[i - 1], 0.1), 'right angles only');
  }],
  ['connectors follow when a shape moves', async (c) => {
    const { page, o } = c;
    const before = (await saved(c.data, () => true)).elements;
    await drag(page, [o.x + 160, o.y - 125], [o.x + 160, o.y - 165], { mods: ['Shift'] });
    const { elements: e } = await saved(c.data, (x) => x[2].y < before[2].y - 30, 'moved block');
    const l = e[6];
    assert(near(l.end.y, e[2].y + e[2].h / 2, 1) && near(l.end.x, e[2].x, 1), 'arrow still touches the block');
    await page.keyboard.press('Control+z');
    await saved(c.data, (x) => x[2].y === before[2].y && x[6].end.y === before[6].end.y, 'undo restores both');
  }],
  ['labels shapes and connectors', async (c) => {
    const { page, o } = c;
    await page.mouse.click(o.x + 90, o.y - 100);
    await label(page, 'u(t)');
    await page.mouse.dblclick(o.x - 20, o.y - 100);
    await page.keyboard.insertText('PID متحكم');
    await page.keyboard.press('Escape');
    await saved(c.data, (x) => x[6].text === 'u(t)' && x[1].text === 'PID متحكم', 'labels');
    await page.keyboard.press('Escape');
    await shot(page, 'control-loop');
  }],
  ['drags a new connector out of a selected shape', async (c) => {
    const { page, o } = c;
    await page.mouse.click(o.x + 90, o.y + 85);
    await drag(page, [o.x + 90, o.y + 124], [o.x + 90, o.y + 220]);
    const { elements: e } = await saved(c.data, (x) => x.length === 11, 'quick connector');
    assert(e[10].start.bind?.id === c.ids[4] && !e[10].end.bind, 'starts at the shape');
    await page.keyboard.press('Delete');
    await saved(c.data, (x) => x.length === 10);
  }],
  ['groups, moves as one and ungroups', async (c) => {
    const { page, o } = c;
    await page.mouse.click(o.x - 60, o.y - 125);
    await page.keyboard.down('Shift');
    await page.mouse.click(o.x + 160, o.y - 125);
    await page.keyboard.up('Shift');
    await page.keyboard.press('Control+g');
    await saved(c.data, (x) => x[1].groups.length === 1 && x[1].groups[0] === x[2].groups[0], 'grouped');
    await page.keyboard.press('Escape');
    const a = (await saved(c.data, () => true)).elements;
    await page.mouse.click(o.x - 60, o.y - 125);
    await page.keyboard.press('Shift+ArrowDown');
    await saved(c.data, (x) => near(x[1].y, a[1].y + 10, 0.1) && near(x[2].y, a[2].y + 10, 0.1), 'moved together');
    await page.keyboard.press('Control+Shift+g');
    await saved(c.data, (x) => x[1].groups.length === 0, 'ungrouped');
  }],
  ['aligns and distributes from the options bar', async (c) => {
    const { page, o } = c;
    await page.mouse.click(o.x + 60, o.y + 85);
    await page.keyboard.down('Shift');
    await page.mouse.click(o.x - 60, o.y - 115);
    await page.mouse.click(o.x + 160, o.y - 115);
    await page.keyboard.up('Shift');
    await page.locator('.options button[aria-label="Align and distribute"]').click();
    await page.locator('.pop-panel button[aria-label="Align top edges"]').click();
    await saved(c.data, (x) => x[1].y === x[2].y && x[2].y === x[4].y, 'tops aligned');
    await page.locator('.pop-panel button[aria-label="Equal horizontal gaps"]').click();
    await saved(c.data, (x) => {
      const s = [x[1], x[2], x[4]].sort((p, q) => p.x - q.x);
      return near(s[1].x - s[0].x - s[0].w, s[2].x - s[1].x - s[1].w, 0.1);
    }, 'equal gaps');
    await page.keyboard.press('Escape');
    for (let i = 0; i < 2; i++) await page.keyboard.press('Control+z');
  }],
  ['locks objects against changes', async (c) => {
    const { page, o } = c;
    await page.keyboard.press('Escape');
    await page.mouse.click(o.x + 60, o.y + 85);
    await page.keyboard.press('Control+l');
    const a = (await saved(c.data, (x) => x[4].locked, 'locked')).elements[4];
    await drag(page, [o.x + 60, o.y + 85], [o.x + 60, o.y + 185]);
    await page.mouse.click(o.x + 60, o.y + 85);
    await page.keyboard.press('Delete');
    await page.waitForTimeout(700);
    const b = (await saved(c.data, () => true)).elements[4];
    assert(b.id === a.id && b.y === a.y, 'unchanged');
    await page.keyboard.press('Control+l');
    await saved(c.data, (x) => !x[4].locked, 'unlocked');
  }],
  ['changes the stacking order', async (c) => {
    const { page, o } = c;
    await page.keyboard.press('Escape');
    await page.mouse.click(o.x + 60, o.y + 85);
    await page.keyboard.press('Control+]');
    await saved(c.data, (x) => x.at(-1).id === c.ids[4], 'front');
    await page.keyboard.press('Control+[');
    await saved(c.data, (x) => x[0].id === c.ids[4], 'back');
  }],
  ['snaps to the grid when asked', async (c) => {
    const { page, o } = c;
    await page.keyboard.press('Escape');
    await page.locator('button[aria-label="Settings"]').click();
    await page.locator('.settings button[role=switch]', { hasText: 'Snap to grid' }).click();
    await page.locator('.settings button[aria-label="Lines"]').click();
    await page.keyboard.press('Escape');
    await tool(page, 'Rectangle');
    await drag(page, [o.x - 393, o.y + 147], [o.x - 287, o.y + 233]);
    const { elements: e, settings } = await saved(c.data, (x) => x.length === 11);
    const r = e[10];
    assert(settings.snapToGrid && settings.grid === 'lines', 'board settings saved');
    assert([r.x, r.y, r.w, r.h].every((v) => Math.abs(v % 20) < 0.01), `on grid: ${[r.x, r.y, r.w, r.h]}`);
    await shot(page, 'grid');
  }],
  ['every library symbol can be placed', async (c) => {
    const { page, o } = c;
    await page.keyboard.press('Control+a');
    await page.keyboard.press('Delete');
    await tool(page, 'Shapes and symbols');
    await page.locator('.symbols input').fill('');
    const n = await page.locator('.symbol-grid button').count();
    await page.keyboard.press('Control+-');
    for (let k = 0; k < 4; k++) await page.locator('button[aria-label="Zoom out"]').click();
    const cols = 13;
    for (let i = 0; i < n; i++) {
      await page.locator('.symbol-grid button').nth(i).click();
      await page.mouse.click(o.x - o.w / 2 + 400 + (i % cols) * ((o.w - 470) / (cols - 1)), 130 + Math.floor(i / cols) * ((o.h - 190) / 7));
    }
    const got = (await saved(c.data, (x) => x.length >= n - 1, `${n} symbols`)).elements;
    const last = await saved(c.data, (x) => x.length === n, `${n} symbols, got ${got.map((e) => e.shape)}`).catch((e) => { throw new Error(String(e).slice(0, 1400)); });
    assert(last.elements.every((e) => e.type === 'shape'), 'all placed');
    await page.locator('.symbols button[aria-label="Close"]').click();
    await page.keyboard.press('Escape');
    await page.keyboard.press('Control+1');
    await page.waitForTimeout(400);
    await shot(page, 'symbols');
  }],
]);
