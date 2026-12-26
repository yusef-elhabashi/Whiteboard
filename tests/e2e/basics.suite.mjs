import { assert, drag, launch, near, newBoard, origin, saved, shot, suite, tempData, tool } from './lib.mjs';

const ARABIC = 'نظام التحكم الآلي';
await suite('basics', [
  ['launches and shows the boards screen', async (c) => {
    Object.assign(c, await launch(await tempData()));
    assert((await c.page.locator('.app-name').textContent()) === 'Whiteboard', 'app name');
    assert((await c.app.evaluate(({ app }) => app.getName())) === 'Whiteboard', 'process name');
  }],
  ['creates a board', async (c) => {
    await newBoard(c.page);
    c.o = await origin(c.page);
    await saved(c.data, (e) => e.length === 0);
  }],
  ['draws with the pen', async (c) => {
    const { page, o } = c;
    await tool(page, 'Pen');
    await page.mouse.move(o.x - 400, o.y - 200);
    await page.mouse.down();
    for (let i = 0; i <= 40; i++) await page.mouse.move(o.x - 400 + i * 5, o.y - 200 + Math.sin(i / 5) * 40);
    await page.mouse.up();
    const b = await saved(c.data, (e) => e.length === 1);
    const s = b.elements[0];
    assert(s.type === 'stroke' && s.points.length > 60, 'smooth stroke');
    assert(near(s.x, -400, 3) && near(s.w, 200, 8), `placed where drawn: ${s.x} ${s.w}`);
  }],
  ['pen colour and thickness apply to new strokes', async (c) => {
    const { page, o } = c;
    await page.locator('.options .swatch[aria-label="Blue"]').click();
    await page.locator('.options input[type=range]').fill('12');
    await drag(page, [o.x - 400, o.y - 100], [o.x - 200, o.y - 100]);
    const b = await saved(c.data, (e) => e.length === 2);
    assert(b.elements[1].color === '#2466d8' && b.elements[1].size === 12, 'style');
  }],
  ['highlighter is transparent', async (c) => {
    const { page, o } = c;
    await tool(page, 'Highlighter');
    await drag(page, [o.x - 400, o.y - 60], [o.x - 200, o.y - 60]);
    const b = await saved(c.data, (e) => e.length === 3);
    assert(b.elements[2].highlighter && b.elements[2].opacity < 1, 'transparent');
  }],
  ['adds rectangle, ellipse, line and arrow', async (c) => {
    const { page, o } = c;
    await tool(page, 'Rectangle');
    await drag(page, [o.x - 100, o.y - 200], [o.x + 60, o.y - 100]);
    await tool(page, 'Ellipse');
    await drag(page, [o.x + 120, o.y - 200], [o.x + 280, o.y - 100]);
    await tool(page, 'Line');
    await drag(page, [o.x - 100, o.y - 40], [o.x + 60, o.y + 10]);
    await tool(page, 'Arrow');
    await drag(page, [o.x + 120, o.y - 40], [o.x + 280, o.y + 10]);
    const { elements: e } = await saved(c.data, (x) => x.length === 7);
    assert(e[3].shape === 'rect' && near(e[3].w, 160) && near(e[3].h, 100), 'rectangle size');
    assert(e[4].shape === 'ellipse', 'ellipse');
    assert(e[5].headEnd === 'none' && e[6].headEnd === 'triangle', 'line and arrow');
    c.rect = e[3].id;
  }],
  ['types English and Arabic text', async (c) => {
    const { page, o } = c;
    await tool(page, 'Text');
    await page.mouse.click(o.x - 100, o.y + 60);
    await page.keyboard.type('Control system 101');
    await page.keyboard.press('Escape');
    await tool(page, 'Text');
    await page.mouse.click(o.x + 200, o.y + 130);
    await page.keyboard.insertText(ARABIC);
    await page.keyboard.press('Escape');
    const { elements: e } = await saved(c.data, (x) => x.length === 9 && x[8].text === ARABIC);
    assert(e[7].text === 'Control system 101', 'English');
    assert(e[7].w > 120, 'box fits the text');
  }],
  ['edits existing text and changes size and alignment', async (c) => {
    const { page, o } = c;
    await page.mouse.dblclick(o.x - 60, o.y + 60);
    await page.waitForSelector('.text-edit');
    await page.keyboard.press('End');
    await page.keyboard.type(' ✓');
    await page.locator('.options select[aria-label="Font size"]').selectOption('36');
    await page.locator('.options button[aria-label="Bold"]').click();
    await page.keyboard.press('Escape');
    const { elements: e } = await saved(c.data, (x) => x[7].text.endsWith('✓') && x[7].fontSize === 36);
    assert(e[7].bold, 'bold');
  }],
  ['adds a sticky note with a colour', async (c) => {
    const { page, o } = c;
    await tool(page, 'Sticky note');
    await page.locator('.options .swatch[aria-label="Mint"]').click();
    await page.mouse.click(o.x - 300, o.y + 160);
    await page.keyboard.type('Remember the units');
    await page.keyboard.press('Escape');
    const { elements: e } = await saved(c.data, (x) => x.length === 10 && x[9].text === 'Remember the units');
    assert(e[9].type === 'note' && e[9].noteColor === '#b5ead7', 'note colour');
    await shot(page, 'basics');
  }],
  ['moves an object', async (c) => {
    const { page, o } = c;
    await drag(page, [o.x - 100, o.y - 150], [o.x - 60, o.y - 180], { mods: ['Control'] });
    const { elements: e } = await saved(c.data, (x) => near(x[3].x, -60) && near(x[3].y, -230));
    assert(near(e[3].w, 160), 'size unchanged');
  }],
  ['resizes an object by its corner', async (c) => {
    const { page, o } = c;
    await drag(page, [o.x + 100, o.y - 130], [o.x + 110, o.y - 100], { mods: ['Control'] });
    await saved(c.data, (x) => near(x[3].w, 170) && near(x[3].h, 130), 'resized rectangle');
  }],
  ['rotates an object', async (c) => {
    const { page, o } = c;
    // Rectangle now spans x −60…110, y −230…−100; its rotate handle sits 20 px outside the top right corner.
    await drag(page, [o.x + 130, o.y - 250], [o.x + 150, o.y - 100]);
    await saved(c.data, (x) => x[3].rotation > 0.5, 'rotated rectangle');
    await page.keyboard.press('Control+z');
    await saved(c.data, (x) => x[3].rotation === 0, 'rotation undone');
  }],
  ['changes properties of a selected object', async (c) => {
    const { page } = c;
    await page.locator('.options button[aria-label="Fill"]').click();
    await page.locator('.pop-panel .swatch[aria-label="Yellow"]').click();
    await saved(c.data, (x) => x[3].fill === '#fff0b8', 'fill');
    await page.keyboard.press('Escape');
  }],
  ['undoes and redoes the whole session', async (c) => {
    const { page } = c;
    const before = JSON.stringify((await saved(c.data, () => true)).elements);
    for (let i = 0; i < 40; i++) await page.keyboard.press('Control+z');
    await saved(c.data, (x) => x.length === 0, 'everything undone');
    assert(await page.locator('button[aria-label="Undo"]').isDisabled(), 'undo disabled at the start');
    for (let i = 0; i < 40; i++) await page.keyboard.press('Control+y');
    await saved(c.data, (x) => JSON.stringify(x) === before, 'everything redone');
  }],
  ['shortcuts work with an Arabic keyboard layout', async (c) => {
    // An Arabic layout reports ق for the R key; the physical code stays KeyR.
    await c.page.evaluate(() => document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'ق', code: 'KeyR', bubbles: true })));
    assert(await c.page.locator('.toolbar button[aria-label="Rectangle"].active').count(), 'rectangle tool active');
    await c.page.keyboard.press('Escape');
  }],
  ['erases whole objects and parts of ink', async (c) => {
    const { page, o } = c;
    await tool(page, 'Eraser');
    await drag(page, [o.x - 20, o.y - 60], [o.x - 20, o.y + 10]);
    await saved(c.data, (x) => x.length === 9 && !x.some((e) => e.type === 'line' && e.headEnd === 'none'), 'line erased');
    await page.locator('.options .segmented button[aria-label="Parts of ink"]').click();
    await drag(page, [o.x - 300, o.y - 125], [o.x - 300, o.y - 80]);
    const { elements: e } = await saved(c.data, (x) => x.length > 9, 'stroke split');
    assert(e.filter((x) => x.color === '#2466d8').length === 2, 'two blue pieces');
  }],
  ['deletes selected objects', async (c) => {
    const { page } = c;
    await page.keyboard.press('v');
    await page.keyboard.press('Control+a');
    await page.keyboard.press('Delete');
    await saved(c.data, (x) => x.length === 0, 'all deleted');
    await page.keyboard.press('Control+z');
    await saved(c.data, (x) => x.length > 9, 'delete undone');
  }],
  ['zooms and pans', async (c) => {
    const { page, o } = c;
    const pct = () => page.locator('.zoom').textContent();
    await page.mouse.move(o.x, o.y);
    await page.keyboard.down('Control');
    for (let i = 0; i < 5; i++) await page.mouse.wheel(0, -100);
    await page.keyboard.up('Control');
    assert(parseInt(await pct()) > 200, `zoomed in: ${await pct()}`);
    await page.locator('.zoom').click();
    await page.waitForFunction(() => document.querySelector('.zoom').textContent === '100%');
    const v = (await saved(c.data, (x, d) => d.view.zoom === 1)).view;
    await page.keyboard.down('Space');
    await drag(page, [o.x, o.y], [o.x + 100, o.y + 50]);
    await page.keyboard.up('Space');
    await saved(c.data, (x, d) => near(d.view.x, v.x - 100) && near(d.view.y, v.y - 50), 'panned view');
    await page.locator('button[aria-label="Fit everything"]').click();
    await page.waitForTimeout(350);
    await shot(page, 'fit');
  }],
]);
