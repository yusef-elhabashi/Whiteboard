// Drives the real application with mouse and keyboard and checks what ends up on disk.
import { _electron } from 'playwright-core';
import { createRequire } from 'node:module';
import { promises as fs, existsSync } from 'node:fs';
import * as path from 'node:path';
import * as os from 'node:os';

export const root = path.resolve(import.meta.dirname, '../..');
export const shots = path.join(root, 'test-results');
const exe = process.env.WB_EXE; // set to test a packaged or installed build

/** Functional suites run in a window outside the desktop, so real mouse movements cannot interfere. */
export async function launch(data, { visible = false, args = [] } = {}) {
  const env = { ...process.env, WHITEBOARD_DATA: data };
  delete env.ELECTRON_RUN_AS_NODE;
  const app = await _electron.launch(exe
    ? { executablePath: exe, args, env, timeout: 40000 }
    : { executablePath: createRequire(import.meta.url)('electron'), args: [root, ...args], env, timeout: 40000 });
  const page = await app.firstWindow();
  if (!visible) {
    let placed = false;
    for (let i = 0; i < 30 && !placed; i++) {
      placed = await app.evaluate(({ BrowserWindow }) => {
        const w = BrowserWindow.getAllWindows()[0];
        if (!w.isVisible()) return false;
        if (w.isMaximized()) w.unmaximize();
        else if (w.getBounds().x < -9000) return true;
        w.setBounds({ x: -12000, y: 0, width: 1536, height: 816 });
        return false;
      });
      await new Promise((r) => setTimeout(r, 80));
    }
    if (!placed) throw new Error('Could not move the test window off-screen');
  }
  page.setDefaultTimeout(8000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e.stack ?? e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  const requests = [];
  page.on('request', (r) => { if (!/^(file|blob|data):/.test(r.url())) requests.push(r.url()); });
  await page.waitForSelector('.boards, .workspace');
  // On Windows the launched process hands over to a second one, which is the real app.
  const pid = await app.evaluate(() => process.pid);
  return { app, page, errors, requests, data, pid };
}

export const tempData = () => fs.mkdtemp(path.join(os.tmpdir(), 'wb-e2e-'));
export const boardsDir = (data) => path.join(data, 'library', 'boards');
export async function readBoard(data, id) {
  const files = (await fs.readdir(boardsDir(data))).filter((f) => /^[\w-]+\.json$/.test(f));
  const f = id ? `${id}.json` : files[0];
  return JSON.parse(await fs.readFile(path.join(boardsDir(data), f), 'utf8'));
}
/** Waits until the saved board satisfies `ok`, i.e. until autosave has written it. */
export async function saved(data, ok, what = 'saved state', id) {
  const end = Date.now() + 6000;
  let last;
  while (Date.now() < end) {
    try { last = await readBoard(data, id); if (ok(last.elements, last)) return last; } catch { /* being replaced */ }
    await new Promise((r) => setTimeout(r, 60));
  }
  throw new Error(`Timed out waiting for: ${what}\nLast: ${JSON.stringify(last?.elements?.map(({ points, ...e }) => e))?.slice(0, 1500)}`);
}
export function assert(ok, msg) { if (!ok) throw new Error(msg); }
export const near = (a, b, tol = 2) => Math.abs(a - b) <= tol;

export async function drag(page, a, b, { steps = 8, mods = [] } = {}) {
  await page.mouse.move(a[0], a[1]);
  await page.mouse.down();
  for (const m of mods) await page.keyboard.down(m);
  await page.mouse.move((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, { steps });
  await page.mouse.move(b[0], b[1], { steps });
  await page.mouse.up();
  for (const m of mods) await page.keyboard.up(m);
}
export const tool = (page, name) => page.locator(`.toolbar button[aria-label="${name}"]`).click();
export const newBoard = async (page) => {
  await page.locator('.boards-head .primary').click();
  await page.waitForSelector('.workspace');
};
/** Centre of the canvas in window coordinates; it is the board's origin on a new board. */
export async function origin(page) {
  const b = await page.locator('canvas.top').boundingBox();
  return { x: b.x + b.width / 2, y: b.y + b.height / 2, w: b.width, h: b.height };
}
export async function shot(page, name) {
  await fs.mkdir(shots, { recursive: true });
  await page.screenshot({ path: path.join(shots, `${name}.png`) });
}
export const stubSave = (app, file) => app.evaluate(({ dialog }, f) => { dialog.showSaveDialog = async () => ({ canceled: false, filePath: f }); }, file);
export const stubOpen = (app, files) => app.evaluate(({ dialog }, f) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: f }); }, files);

/** Runs `act` and waits until the process has really ended. */
export async function exits(app, act) {
  const p = app.process();
  const gone = new Promise((r) => p.once('exit', r));
  await act(p);
  await gone;
}
/** Closes the window the way its close button does. */
export const closeWindow = (app) => exits(app, () => app.evaluate(({ BrowserWindow }) => { setTimeout(() => BrowserWindow.getAllWindows()[0].close()); }));

export async function suite(name, tests) {
  const results = [];
  const ctx = {};
  for (const [title, fn] of tests) {
    const t = Date.now();
    try {
      let timer;
      await Promise.race([fn(ctx), new Promise((_, no) => { timer = setTimeout(() => no(new Error('test took longer than 20 s')), 20000); })]);
      clearTimeout(timer);
      results.push({ suite: name, title, ok: true, ms: Date.now() - t });
    } catch (e) {
      results.push({ suite: name, title, ok: false, ms: Date.now() - t, error: String(e.stack ?? e).slice(0, 2500) });
      if (!ctx.page) break; // nothing to test without a window
      try { if (ctx.page) await shot(ctx.page, `FAIL-${name}-${results.length}`); } catch { /* window gone */ }
    }
  }
  if (ctx.errors?.length) results.push({ suite: name, title: 'no runtime errors', ok: false, ms: 0, error: ctx.errors.join('\n').slice(0, 2500) });
  else results.push({ suite: name, title: 'no runtime errors', ok: true, ms: 0 });
  try { await Promise.race([ctx.app?.close(), new Promise((r) => setTimeout(r, 4000))]); } catch { /* already closed */ }
  try { if (ctx.pid) process.kill(ctx.pid, 'SIGKILL'); } catch { /* already gone */ }
  if (ctx.data && existsSync(ctx.data)) await fs.rm(ctx.data, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => {});
  console.log(JSON.stringify(results));
  process.exit(0);
}
