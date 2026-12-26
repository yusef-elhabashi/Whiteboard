import { useEffect } from 'react';
import { DEFAULT_STYLES, editor, type ToolStyles, useEditor } from '../canvas/editor';
import { commandFor } from '../services/commands';
import { session } from '../services/session';
import { setSettings, toast, ui, useUi } from '../services/store';
import { BoardsView } from './BoardsView';
import { Canvas, live } from './Canvas';
import { TitleBar, ViewBar } from './Chrome';
import { OptionsBar } from './OptionsBar';
import { ConfirmDialog, ContextMenu, ExportDialog, ShortcutsDialog, Toasts } from './Overlays';
import { SymbolPanel } from './SymbolPanel';
import { TextEditor } from './TextEditor';
import { Toolbar } from './Toolbar';

let started = false;
async function start() {
  if (started) return;
  started = true;
  const info = await window.api.startup();
  ui.set({ settings: info.settings });
  const saved = (info.settings.tools ?? {}) as Partial<ToolStyles>;
  const styles = Object.fromEntries(Object.entries(DEFAULT_STYLES).map(([k, v]) => [k, { ...v, ...(saved as any)[k] }])) as unknown as ToolStyles;
  editor.set({ styles });
  // Remember colours and sizes between sessions.
  let known = styles;
  let timer = 0;
  editor.subscribe(() => {
    if (editor.state.styles === known) return;
    known = editor.state.styles;
    clearTimeout(timer);
    timer = window.setTimeout(() => setSettings({ tools: known as unknown as Record<string, unknown> }), 600);
  });
  window.api.onFlush(() => session.flush());
  window.api.onOpenFile((p) => void session.importFile(p));

  if (info.openFile) await session.importFile(info.openFile);
  else if (info.settings.lastBoardId) {
    const known = (await window.api.boards.list()).find((b) => b.id === info.settings.lastBoardId && b.deletedAt === null);
    if (known && (await session.open(known.id)) && info.uncleanExit) toast('Whiteboard closed unexpectedly last time. Your work has been recovered.');
  }
  ui.set({ ready: true });
}

function useTheme() {
  const setting = useUi((s) => s.settings.theme);
  useEffect(() => {
    const mq = matchMedia('(prefers-color-scheme: dark)');
    const apply = () => {
      const dark = setting === 'dark' || (setting === 'system' && mq.matches);
      document.documentElement.dataset.theme = dark ? 'dark' : 'light';
      editor.set({ theme: dark ? 'dark' : 'light' });
      void window.api.setChrome(dark);
    };
    apply();
    mq.addEventListener('change', apply);
    return () => mq.removeEventListener('change', apply);
  }, [setting]);
}

function useKeyboard() {
  useEffect(() => {
    const typing = (e: KeyboardEvent) => /^(TEXTAREA|SELECT)$/.test((e.target as HTMLElement).tagName) || (e.target instanceof HTMLInputElement && !/^(range|color)$/.test(e.target.type));
    const down = (e: KeyboardEvent) => {
      // Chromium would reload or zoom the whole window on these.
      if (e.ctrlKey && ['KeyR', 'Equal', 'Minus', 'Digit0', 'NumpadAdd', 'NumpadSubtract', 'Numpad0', 'KeyP', 'KeyF'].includes(e.code)) e.preventDefault();
      if (e.code === 'F5' || e.code === 'F3') e.preventDefault();
      if (ui.state.screen !== 'canvas' || ui.state.dialog || ui.state.confirm || typing(e)) return;
      if (e.code === 'Space') {
        e.preventDefault();
        if (!e.repeat) live.interaction?.setSpace(true);
        return;
      }
      if (e.code === 'Escape') {
        if (live.interaction?.cancel()) return;
        if (editor.state.tool !== 'select') editor.setTool('select');
        else editor.select([]);
        return;
      }
      if (live.interaction?.active) return;
      if (e.target instanceof HTMLButtonElement && e.code === 'Enter') return;
      const c = commandFor(e);
      if (!c) return;
      e.preventDefault();
      if (e.repeat && !/^(Nudge|Undo|Redo|Zoom)/.test(c.label)) return;
      c.run();
    };
    const up = (e: KeyboardEvent) => { if (e.code === 'Space') live.interaction?.setSpace(false); };
    const blur = () => live.interaction?.setSpace(false);
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    window.addEventListener('blur', blur);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
      window.removeEventListener('blur', blur);
    };
  }, []);
}

export function App() {
  const ready = useUi((s) => s.ready);
  const screen = useUi((s) => s.screen);
  const dialog = useUi((s) => s.dialog);
  const symbols = useUi((s) => s.symbols);
  const board = useEditor((s) => s.board?.id);
  useEffect(() => void start(), []);
  useTheme();
  useKeyboard();
  if (!ready) return null;
  return (
    <>
      {screen === 'boards' || !board ? <BoardsView /> : (
        <div className="workspace" key={board}>
          <TitleBar />
          <div className="stage">
            <Canvas />
            <TextEditor />
            <Toolbar />
            {symbols && <SymbolPanel />}
            <OptionsBar />
            <ViewBar />
          </div>
          <ContextMenu />
        </div>
      )}
      {dialog === 'export' && <ExportDialog />}
      {dialog === 'shortcuts' && <ShortcutsDialog />}
      <ConfirmDialog />
      <Toasts />
    </>
  );
}
