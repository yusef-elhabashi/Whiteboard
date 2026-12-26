import { app, BrowserWindow, dialog, ipcMain, nativeTheme, shell } from 'electron';
import { promises as fs } from 'node:fs';
import * as path from 'node:path';
import type { PdfRequest, PickedImage, Result, SaveRequest, StartupInfo } from '../shared/types';
import { renderPdf } from './pdf';
import { atomicWrite, EXT_MIME, Library } from './storage';

interface Host {
  window(): BrowserWindow | null;
  chrome(dark: boolean): void;
  takeOpenFile(): string | null;
}

const FILTERS = {
  png: { name: 'PNG image', extensions: ['png'] },
  svg: { name: 'SVG drawing', extensions: ['svg'] },
  pdf: { name: 'PDF document', extensions: ['pdf'] },
  wboard: { name: 'Whiteboard board', extensions: ['wboard'] },
};
const IMAGE_EXT = Object.keys(EXT_MIME);

function message(e: unknown): string {
  const code = (e as NodeJS.ErrnoException)?.code;
  if (code === 'ENOSPC') return 'The disk is full.';
  if (code === 'EPERM' || code === 'EACCES' || code === 'EBUSY') {
    return 'Windows refused access to the file. It may be open in another program.';
  }
  if (code === 'ENOENT') return 'The file could not be found.';
  return e instanceof Error ? e.message : String(e);
}

async function attempt<T>(fn: () => Promise<T>): Promise<Result<T>> {
  try {
    return { ok: true, value: await fn() };
  } catch (e) {
    return { ok: false, error: message(e) };
  }
}

const safeName = (n: string) => n.replace(/[<>:"/\\|?*\u0000-\u001f]/g, ' ').trim().slice(0, 100) || 'Board';

export function registerIpc(lib: Library, host: Host) {
  const on = (ch: string, fn: (...a: any[]) => unknown) =>
    ipcMain.handle(ch, (e, ...a) => {
      if (e.sender !== host.window()?.webContents) throw new Error('Unknown sender');
      return fn(...a);
    });

  on('startup', (): StartupInfo => ({
    settings: lib.getSettings(),
    uncleanExit: lib.uncleanExit.value,
    openFile: host.takeOpenFile(),
    version: app.getVersion(),
  }));
  on('settings:set', async (patch) => {
    await lib.setSettings(patch);
    if (patch.theme) nativeTheme.themeSource = patch.theme;
  });

  on('boards:list', () => lib.list());
  on('boards:create', (name) => attempt(() => lib.create(name)));
  on('boards:load', (id) => attempt(() => lib.load(id)));
  on('boards:save', (id, json, count, updatedAt) =>
    attempt(async () => (await lib.save(id, json, count, updatedAt), null)),
  );
  on('boards:saveThumb', (id, bytes) => lib.saveThumb(id, bytes).catch(() => {}));
  on('boards:thumb', (id) => lib.thumb(id));
  on('boards:rename', (id, name) => attempt(async () => (await lib.rename(id, name), null)));
  on('boards:duplicate', (id) => attempt(() => lib.duplicate(id)));
  on('boards:trash', (id) => attempt(async () => (await lib.setDeleted(id, true), null)));
  on('boards:restore', (id) => attempt(async () => (await lib.setDeleted(id, false), null)));
  on('boards:deleteForever', (id) => attempt(async () => (await lib.deleteForever(id), null)));
  on('boards:backups', (id) => lib.backups(id));
  on('boards:restoreBackup', (id, file) => attempt(async () => (await lib.restoreBackup(id, file), null)));
  on('boards:import', (json) => attempt(() => lib.importPortable(json)));

  on('assets:put', (bytes, mime) => attempt(() => lib.putAsset(bytes, mime)));
  on('assets:get', (id) => lib.getAsset(id));

  async function askPath(kind: keyof typeof FILTERS, name: string): Promise<string | null> {
    const r = await dialog.showSaveDialog(host.window()!, {
      defaultPath: path.join(app.getPath('documents'), `${safeName(name)}.${kind}`),
      filters: [FILTERS[kind]],
    });
    return r.canceled || !r.filePath ? null : r.filePath;
  }

  on('files:save', (req: SaveRequest) =>
    attempt(async () => {
      const file = await askPath(req.kind, req.name);
      if (file) await atomicWrite(file, req.data);
      return file;
    }),
  );
  on('files:savePdf', (req: PdfRequest) =>
    attempt(async () => {
      const file = await askPath('pdf', req.name);
      if (file) await atomicWrite(file, await renderPdf(req));
      return file;
    }),
  );
  on('files:pickImages', (multiple: boolean) =>
    attempt(async () => {
      const r = await dialog.showOpenDialog(host.window()!, {
        filters: [{ name: 'Images', extensions: IMAGE_EXT }],
        properties: multiple ? ['openFile', 'multiSelections'] : ['openFile'],
      });
      const out: PickedImage[] = [];
      for (const f of r.canceled ? [] : r.filePaths) {
        const mime = EXT_MIME[path.extname(f).slice(1).toLowerCase()];
        if (mime) out.push({ name: path.basename(f), mime, bytes: await fs.readFile(f) });
      }
      return out;
    }),
  );
  on('files:pickBoard', () =>
    attempt(async () => {
      const r = await dialog.showOpenDialog(host.window()!, {
        filters: [FILTERS.wboard],
        properties: ['openFile'],
      });
      return r.canceled || !r.filePaths[0] ? null : fs.readFile(r.filePaths[0], 'utf8');
    }),
  );
  on('files:readBoard', (file: string) =>
    attempt(async () => {
      if (!/\.wboard$/i.test(file)) throw new Error('This is not a Whiteboard board file.');
      return fs.readFile(file, 'utf8');
    }),
  );
  on('files:reveal', (file: string) => shell.showItemInFolder(path.normalize(file)));

  on('clipboard:exec', (cmd: 'copy' | 'cut' | 'paste') => host.window()?.webContents[cmd]());
  on('chrome', (dark: boolean) => host.chrome(dark));
}
