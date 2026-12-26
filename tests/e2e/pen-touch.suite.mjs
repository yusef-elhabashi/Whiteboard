import { assert, launch, near, newBoard, origin, saved, shot, suite, tempData, tool } from './lib.mjs';

// Real browser-level pen and touch input through the DevTools protocol.
const pen = async (c, pts, buttons = 1) => {
  const send = (type, [x, y, force]) => c.cdp.send('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons: type === 'mouseReleased' ? 0 : buttons, clickCount: 1, pointerType: 'pen', force });
  await send('mousePressed', pts[0]);
  for (const p of pts.slice(1)) await send('mouseMoved', p);
  await send('mouseReleased', pts.at(-1));
};
const touch = async (c, frames) => {
  const pt = (f) => f.map(([x, y], id) => ({ x, y, id }));
  await c.cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: pt(frames[0]) });
  for (const f of frames.slice(1)) await c.cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: pt(f) });
  await c.cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
};
const range = (n, f) => Array.from({ length: n }, (_, i) => f(i / (n - 1)));

await suite('pen and touch', [
  ['draws with a finger', async (c) => {
    Object.assign(c, await launch(await tempData()));
    c.cdp = await c.page.context().newCDPSession(c.page);
    await newBoard(c.page);
    c.o = await origin(c.page);
    const { o } = c;
    await tool(c.page, 'Pen');
    await touch(c, range(20, (t) => [[o.x - 300 + t * 200, o.y - 150]]));
    const { elements: e } = await saved(c.data, (x) => x.length === 1);
    assert(near(e[0].w, 200, 12), `finger stroke ${e[0].w}`);
  }],
  ['pinches to zoom and leaves no stray ink', async (c) => {
    const { o } = c;
    await touch(c, range(15, (t) => [[o.x - 60 - t * 90, o.y], [o.x + 60 + t * 90, o.y]]));
    const b = await saved(c.data, (x, d) => d.view.zoom > 1.8, 'zoomed view');
    assert(b.elements.length === 1, 'no stray ink');
    await c.page.keyboard.press('Control+0');
    await saved(c.data, (x, d) => d.view.zoom === 1);
  }],
  ['pen pressure changes the line width', async (c) => {
    const { o } = c;
    await pen(c, range(40, (t) => [o.x - 200 + t * 400, o.y + 60 + Math.sin(t * 6) * 40, 0.1 + t * 0.85]));
    const { elements: e } = await saved(c.data, (x) => x.length === 2, 'pen stroke');
    const p = e[1].points.filter((_, i) => i % 3 === 2);
    assert(e[1].pressure && p.at(-1) > p[1] + 0.4, `pressure recorded ${p[1]}…${p.at(-1)}`);
    await shot(c.page, 'pen');
  }],
  ['once a pen is used, one finger moves the board', async (c) => {
    const { o } = c;
    const v = (await saved(c.data, () => true)).view;
    await touch(c, range(12, (t) => [[o.x + t * 150, o.y + t * 80]]));
    const b = await saved(c.data, (x, d) => near(d.view.x, v.x - 150, 8), 'moved view');
    assert(b.elements.length === 2, 'no ink from the finger');
  }],
]);
