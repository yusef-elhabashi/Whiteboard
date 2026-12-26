import { app, BrowserWindow, dialog, Menu, nativeTheme, screen, session } from 'electron';
import { existsSync, readFileSync } from 'node:fs';
import * as path from 'node:path';
import { registerIpc } from './ipc';
import { atomicWrite, Library } from './storage';

// Tests and portable setups can point the app at another data folder.
const customData = process.env.WHITEBOARD_DATA;
if (customData) app.setPath('userData', path.resolve(customData));

const TITLEBAR = 44;
let win: BrowserWindow | null = null;
let library: Library;
let closing = false;
let pendingFile: string | null = findBoardArg(process.argv);

function findBoardArg(argv: string[]): string | null {
  return argv.slice(1).find((a) => /\.wboard$/i.test(a) && existsSync(a)) ?? null;
}

const chrome = (dark: boolean) => ({
  color: dark ? '#1b211f' : '#ffffff',
  symbolColor: dark ? '#dfe7e3' : '#26312d',
  height: TITLEBAR,
});

interface Bounds { x?: number; y?: number; width: number; height: number; maximized?: boolean }
const boundsFile = () => path.join(app.getPath('userData'), 'window.json');

function readBounds(): Bounds {
  try {
    const b = JSON.parse(readFileSync(boundsFile(), 'utf8'));
    if (b.width >= 400 && b.height >= 300) {
      // The screen it was on may be gone: only reuse a position whose title bar can be reached.
      const seen = screen.getAllDisplays().some(({ workArea: a }) =>
        b.x + b.width > a.x + 80 && b.x < a.x + a.width - 80 && b.y >= a.y - 10 && b.y < a.y + a.height - 40);
      return seen ? b : { width: b.width, height: b.height, maximized: b.maximized };
    }
  } catch {
    /* first run */
  }
  return { width: 1360, height: 860, maximized: true };
}

function createWindow() {
  const b = readBounds();
  const dark = nativeTheme.shouldUseDarkColors;
  win = new BrowserWindow({
    width: b.width,
    height: b.height,
    x: b.x,
    y: b.y,
    minWidth: 640,
    minHeight: 520,
    show: false,
    title: 'Whiteboard',
    backgroundColor: dark ? '#151a18' : '#fbfcfb',
    titleBarStyle: 'hidden',
    titleBarOverlay: chrome(dark),
    webPreferences: {
      preload: path.join(__dirname, '../preload/preload.js'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      spellcheck: false, // the built-in checker would download dictionaries
      backgroundThrottling: false,
    },
  });
  if (b.maximized) win.maximize();
  win.once('ready-to-show', () => win?.show());
  win.on('page-title-updated', (e) => e.preventDefault());

  const contents = win.webContents;
  contents.setWindowOpenHandler(() => ({ action: 'deny' }));
  contents.on('will-navigate', (e) => e.preventDefault());
  contents.on('render-process-gone', (_e, d) => {
    // Work is autosaved, so a reload brings the board back.
    if (d.reason !== 'clean-exit' && !closing) contents.reload();
  });

  // Ask the page to save before the window goes away.
  win.on('close', (e) => {
    if (closing || !win) return;
    e.preventDefault();
    closing = true;
    const { x, y, width, height } = win.getNormalBounds();
    const state: Bounds = { x, y, width, height, maximized: win.isMaximized() };
    const finish = async () => {
      clearTimeout(timer);
      await atomicWrite(boundsFile(), JSON.stringify(state)).catch(() => {});
      await library.close().catch(() => {});
      win?.destroy();
    };
    let done = false;
    const once = (error: string | null) => {
      if (done || !win) return;
      done = true;
      if (error) {
        const choice = dialog.showMessageBoxSync(win, {
          type: 'warning',
          title: 'Whiteboard',
          message: 'Your latest changes could not be saved.',
          detail: error,
          buttons: ['Keep Whiteboard open', 'Close without saving'],
          defaultId: 0,
          cancelId: 0,
        });
        if (choice === 0) {
          clearTimeout(timer);
          closing = false;
          return;
        }
      }
      void finish();
    };
    const timer = setTimeout(() => once('Whiteboard did not respond in time.'), 10000);
    contents.ipc.removeAllListeners('flushed');
    contents.ipc.once('flushed', (_e, error) => once(typeof error === 'string' ? error : null));
    contents.send('flush');
  });
  win.on('closed', () => (win = null));
  void win.loadFile(path.join(__dirname, '../renderer/index.html'));
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', (_e, argv) => {
    if (!win) return;
    if (win.isMinimized()) win.restore();
    win.focus();
    const f = findBoardArg(argv);
    if (f) win.webContents.send('open-file', f);
  });

  void app.whenReady().then(async () => {
    app.setAppUserModelId('local.whiteboard.app');
    Menu.setApplicationMenu(null);
    // The app is offline by design: anything that is not a local resource is refused.
    session.defaultSession.webRequest.onBeforeRequest((d, cb) =>
      cb({ cancel: !/^(file|data|blob|devtools|chrome-extension):/i.test(d.url) }),
    );
    session.defaultSession.setPermissionRequestHandler((_wc, perm, cb) =>
      cb(perm === 'clipboard-sanitized-write'),
    );
    library = new Library(path.join(app.getPath('userData'), 'library'));
    await library.open();
    nativeTheme.themeSource = library.getSettings().theme;
    registerIpc(library, {
      window: () => win,
      chrome: (dark) => win?.setTitleBarOverlay(chrome(dark)),
      takeOpenFile: () => {
        const f = pendingFile;
        pendingFile = null;
        return f;
      },
    });
    createWindow();
  });
  app.on('window-all-closed', () => app.quit());
}
