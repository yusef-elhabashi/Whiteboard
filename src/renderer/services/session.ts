import type { BoardDoc, BoardElement } from '../../shared/types';
import { editor, type EditorState } from '../canvas/editor';
import { cleanDoc } from '../canvas/model';
import { assets } from './assets';
import { renderThumb } from './exporter';
import { setSettings, toast, ui } from './store';

const QUIET = 500; // save this long after the last change…
const LONGEST = 2000; // …but never leave changes unsaved longer than this

const cache = new WeakMap<BoardElement, string>();
/** Unchanged elements keep their JSON, so saving a large board after a small edit stays fast. */
function serialise(st: EditorState): string {
  const b = st.board!;
  const head: Omit<BoardDoc, 'elements'> = {
    format: 'whiteboard-board', version: 1, id: b.id, name: b.name, createdAt: b.createdAt, updatedAt: b.updatedAt,
    view: st.view, settings: st.settings,
  };
  const els = st.elements.map((e) => {
    let s = cache.get(e);
    if (s === undefined) cache.set(e, (s = JSON.stringify(e)));
    return s;
  });
  return `${JSON.stringify(head).slice(0, -1)},"elements":[${els.join(',')}]}`;
}

/** Keeps the open board and its file in step. */
class Session {
  private saved: EditorState | null = null;
  private timer = 0;
  private dirtySince = 0;
  private running: Promise<boolean> | null = null;
  private thumbFor: BoardElement[] | null = null;

  constructor() { editor.subscribe(() => this.changed()); }

  private isDirty(): boolean {
    const a = this.saved, b = editor.state;
    return !!a && !!b.board && a.board?.id === b.board.id &&
      (a.elements !== b.elements || a.settings !== b.settings || a.view !== b.view || a.board.name !== b.board.name);
  }
  private changed() {
    if (!this.isDirty()) return;
    const now = Date.now();
    if (!this.dirtySince) this.dirtySince = now;
    clearTimeout(this.timer);
    this.timer = window.setTimeout(() => void this.save(), Math.max(0, Math.min(QUIET, this.dirtySince + LONGEST - now)));
  }

  /** Writes pending changes. Resolves to false if they could not be stored. */
  async save(): Promise<boolean> {
    clearTimeout(this.timer);
    while (this.running) await this.running;
    if (!this.isDirty()) return ui.state.save !== 'error';
    this.running = this.write().finally(() => (this.running = null));
    return this.running;
  }
  private async write(): Promise<boolean> {
    const before = this.saved!;
    let st = editor.state;
    const content = before.elements !== st.elements || before.settings !== st.settings;
    this.dirtySince = 0;
    if (content) {
      const board = { ...st.board!, updatedAt: Date.now() };
      // Not a user-visible change, so update in place without notifying.
      editor.state = st = { ...st, board };
      if (ui.state.save !== 'saving') ui.set({ save: 'saving' });
    }
    const r = await window.api.boards.save(st.board!.id, serialise(st), st.elements.length, st.board!.updatedAt).catch((e) => ({ ok: false as const, error: String(e) }));
    if (r.ok) {
      this.saved = st;
      if (ui.state.save !== 'saved') ui.set({ save: 'saved', saveError: '' });
      this.changed();
      return true;
    }
    ui.set({ save: 'error', saveError: r.error });
    clearTimeout(this.timer);
    this.timer = window.setTimeout(() => void this.save(), 4000);
    return false;
  }

  async open(id: string): Promise<boolean> {
    if (!(await this.leave())) return false;
    const r = await window.api.boards.load(id);
    if (!r.ok) {
      toast(r.error, 'error');
      return false;
    }
    const { doc, dropped } = cleanDoc(JSON.parse(r.value.json));
    assets.clear();
    ui.set({ toasts: [] }); // offers such as "Undo" belong to the previous screen
    this.saved = null;
    editor.open({ ...doc, id });
    this.saved = editor.state;
    this.thumbFor = doc.elements;
    ui.set({ screen: 'canvas', save: 'saved', saveError: '', symbols: false, menu: null, dialog: null });
    setSettings({ lastBoardId: id });
    if (r.value.source !== 'main') toast('The board file was damaged, so the last good copy was opened.', 'error');
    else if (dropped) toast(`${dropped} damaged ${dropped === 1 ? 'object was' : 'objects were'} skipped while opening this board.`, 'error');
    return true;
  }

  /** Saves and closes the current board. Returns false when saving failed and the board must stay open. */
  async leave(): Promise<boolean> {
    if (!editor.state.board) return true;
    if (editor.state.editing) editor.finishEdit();
    if (!(await this.save())) {
      toast('This board could not be saved, so it stays open.', 'error');
      return false;
    }
    await this.thumb();
    this.saved = null;
    editor.closeBoard();
    assets.clear();
    return true;
  }
  async thumb() {
    const st = editor.state;
    if (!st.board || this.thumbFor === st.elements) return;
    this.thumbFor = st.elements;
    const png = await renderThumb(st.elements).catch(() => null);
    if (png) await window.api.boards.saveThumb(st.board.id, png);
  }

  async toBoards() {
    if (await this.leave()) {
      ui.set({ screen: 'boards', dialog: null, menu: null, symbols: false });
      setSettings({ lastBoardId: null });
    }
  }
  async create(name = 'Untitled board') {
    if (!(await this.leave())) return;
    const r = await window.api.boards.create(name);
    if (r.ok) await this.open(r.value);
    else toast(r.error, 'error');
  }
  async importJson(json: string) {
    const r = await window.api.boards.importPortable(json);
    if (!r.ok) return toast(r.error, 'error');
    if (await this.open(r.value)) toast('Board imported into your library.');
  }
  async importFile(path: string) {
    const r = await window.api.files.readBoard(path);
    if (r.ok) await this.importJson(r.value);
    else toast(r.error, 'error');
  }
  async pickImport() {
    const r = await window.api.files.pickBoard();
    if (!r.ok) toast(r.error, 'error');
    else if (r.value) await this.importJson(r.value);
  }
  /** Before the window closes. */
  async flush(): Promise<string | null> {
    if (!editor.state.board) return null;
    if (editor.state.editing) editor.finishEdit();
    if (!(await this.save())) return ui.state.saveError || 'Unknown error';
    await this.thumb();
    return null;
  }
}
export const session = new Session();
