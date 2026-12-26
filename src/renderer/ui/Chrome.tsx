import { AlertTriangle, Check, Download, LayoutGrid, Loader2, Maximize, Minus, Plus, Redo2, Settings, Undo2 } from 'lucide-react';
import { useState } from 'react';
import type { GridStyle, ThemeSetting } from '../../shared/types';
import { editor, useEditor } from '../canvas/editor';
import { openExport } from '../services/commands';
import { session } from '../services/session';
import { setSettings, ui, useUi } from '../services/store';
import { IconButton, MenuItem, Popover, Segmented, Toggle } from './controls';

function BoardName() {
  const name = useEditor((s) => s.board?.name ?? '');
  const [draft, setDraft] = useState<string | null>(null);
  const done = () => {
    const n = draft?.trim();
    if (n && n !== name) editor.set({ board: { ...editor.state.board!, name: n.slice(0, 120) } });
    setDraft(null);
  };
  return (
    <input
      className="board-name" aria-label="Board name" title="Rename board" spellCheck={false} dir="auto" maxLength={120}
      value={draft ?? name}
      size={Math.min(48, Math.max(8, (draft ?? name).length + 1))}
      onFocus={(e) => { editor.finishEdit(); setDraft(name); e.target.select(); }}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={done}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur();
        if (e.key === 'Escape') { setDraft(null); const t = e.currentTarget; setTimeout(() => t.blur()); }
      }}
    />
  );
}

function SaveState() {
  const save = useUi((s) => s.save);
  const error = useUi((s) => s.saveError);
  if (save === 'error') return <span className="save error" role="alert" title={error}><AlertTriangle size={14} />Not saved: {error} Trying again…</span>;
  return <span className="save" title="Changes are saved on this computer automatically">{save === 'saving' ? <Loader2 size={13} className="spin" /> : <Check size={13} />}{save === 'saving' ? 'Saving' : 'Saved'}</span>;
}

export function SettingsMenu({ board }: { board: boolean }) {
  const st = useEditor((s) => s.settings);
  const app = useUi((s) => s.settings);
  const set = (p: Partial<typeof st>) => editor.set({ settings: { ...editor.state.settings, ...p } });
  return (
    <Popover label="Settings" align="end" className="bar-btn" trigger={<Settings size={18} />}>
      {(close) => (
        <div className="settings">
          <div className="pop-title">Appearance</div>
          <Segmented<ThemeSetting> label="Theme" value={app.theme} options={[{ id: 'light', name: 'Light' }, { id: 'dark', name: 'Dark' }, { id: 'system', name: 'Windows' }]} onChange={(theme) => setSettings({ theme })} />
          {board && (
            <>
              <div className="pop-title">Grid</div>
              <Segmented<GridStyle> label="Grid" value={st.grid} options={[{ id: 'none', name: 'None' }, { id: 'dots', name: 'Dots' }, { id: 'lines', name: 'Lines' }]} onChange={(grid) => set({ grid })} />
              <label className="field">Grid spacing
                <select value={st.gridSize} onChange={(e) => set({ gridSize: Number(e.target.value) })}>
                  {[10, 20, 25, 40, 50, 100].map((n) => <option key={n} value={n}>{n} px</option>)}
                </select>
              </label>
              <Toggle label="Snap to grid" value={st.snapToGrid} onChange={(snapToGrid) => set({ snapToGrid })} />
              <Toggle label="Alignment guides" value={st.guides} onChange={(guides) => set({ guides })} />
            </>
          )}
          <div className="pop-title">Mouse wheel</div>
          <Segmented label="Mouse wheel" value={app.wheel} options={[{ id: 'pan', name: 'Scrolls' }, { id: 'zoom', name: 'Zooms' }]} onChange={(wheel) => setSettings({ wheel })} />
          <hr />
          <MenuItem label="Keyboard shortcuts" keys="F1" onClick={() => { close(); ui.set({ dialog: 'shortcuts' }); }} />
        </div>
      )}
    </Popover>
  );
}

export function TitleBar() {
  return (
    <header className="titlebar">
      <button type="button" className="bar-btn labelled" title="All boards  (Ctrl+O)" onClick={() => void session.toBoards()}><LayoutGrid size={17} /><span>Boards</span></button>
      <BoardName />
      <SaveState />
      <div className="drag" />
      <button type="button" className="bar-btn labelled" title="Export  (Ctrl+E)" onClick={openExport}><Download size={17} /><span>Export</span></button>
      <SettingsMenu board />
    </header>
  );
}

export function ViewBar() {
  const zoom = useEditor((s) => s.view.zoom);
  const canUndo = useEditor((s) => s.canUndo);
  const canRedo = useEditor((s) => s.canRedo);
  const pct = zoom * 100;
  return (
    <div className="viewbar">
      <div className="panel">
        <IconButton label="Undo" keys="Ctrl+Z" disabled={!canUndo} onClick={() => editor.undo()}><Undo2 size={18} /></IconButton>
        <IconButton label="Redo" keys="Ctrl+Y" disabled={!canRedo} onClick={() => editor.redo()}><Redo2 size={18} /></IconButton>
      </div>
      <div className="panel">
        <IconButton label="Zoom out" keys="Ctrl+−" onClick={() => editor.zoomAt(zoom / 1.25)}><Minus size={18} /></IconButton>
        <button type="button" className="zoom" title="Reset to 100%  (Ctrl+0)" onClick={() => editor.resetZoom()}>{pct < 10 ? pct.toFixed(1) : Math.round(pct)}%</button>
        <IconButton label="Zoom in" keys="Ctrl++" onClick={() => editor.zoomAt(zoom * 1.25)}><Plus size={18} /></IconButton>
        <IconButton label="Fit everything" keys="Ctrl+1" onClick={() => editor.zoomToFit()}><Maximize size={16} /></IconButton>
      </div>
    </div>
  );
}
