import { ArrowDownToLine, ArrowUpToLine, ClipboardPaste, Copy, CopyPlus, Download, Group, ImageDown, ImageUp, Lock, Maximize, Pencil, RotateCw, Scissors, SquareDashedMousePointer, Trash2, Ungroup, Unlock, X } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { editor } from '../canvas/editor';
import { COMMANDS, EXTRA_KEYS, keyLabel, openExport, shortcutFor } from '../services/commands';
import { copyAsImage, type ExportOptions, type PageSize, runExport } from '../services/exporter';
import { replaceImage } from '../services/images';
import { dismissToast, ui, useUi } from '../services/store';
import { MenuItem, Modal, Segmented, Toggle } from './controls';

export function ContextMenu() {
  const at = useUi((s) => s.menu);
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ x: 0, y: 0 });
  useLayoutEffect(() => {
    if (!at || !ref.current) return;
    const b = ref.current.getBoundingClientRect();
    setPos({ x: Math.min(at.x, innerWidth - b.width - 8), y: Math.max(48, Math.min(at.y, innerHeight - b.height - 8)) });
  }, [at]);
  useEffect(() => {
    if (!at) return;
    const close = (e: Event) => {
      if (e instanceof KeyboardEvent ? e.key === 'Escape' : !ref.current?.contains(e.target as Node)) ui.set({ menu: null });
    };
    window.addEventListener('pointerdown', close, true);
    window.addEventListener('wheel', close, true);
    window.addEventListener('keydown', close, true);
    window.addEventListener('blur', close);
    return () => {
      window.removeEventListener('pointerdown', close, true);
      window.removeEventListener('wheel', close, true);
      window.removeEventListener('keydown', close, true);
      window.removeEventListener('blur', close);
    };
  }, [at]);
  if (!at) return null;
  const els = editor.selection();
  const one = els.length === 1 ? els[0] : null;
  const locked = els.length > 0 && els.every((e) => e.locked);
  const go = (f: () => void) => () => { ui.set({ menu: null }); f(); };
  const clip = (c: 'copy' | 'cut' | 'paste') => go(() => void window.api.clipboard.exec(c));
  const S = 16;
  return (
    <div ref={ref} className="panel menu" role="menu" style={{ left: pos.x, top: pos.y }} onContextMenu={(e) => e.preventDefault()}>
      {els.length > 0 ? (
        <>
          {!locked && <MenuItem icon={<Scissors size={S} />} label="Cut" keys="Ctrl+X" onClick={clip('cut')} />}
          <MenuItem icon={<Copy size={S} />} label="Copy" keys="Ctrl+C" onClick={clip('copy')} />
          <MenuItem icon={<ClipboardPaste size={S} />} label="Paste" keys="Ctrl+V" onClick={clip('paste')} />
          <MenuItem icon={<CopyPlus size={S} />} label="Duplicate" keys="Ctrl+D" onClick={go(() => editor.duplicate())} />
          <MenuItem icon={<ImageDown size={S} />} label="Copy as image" keys={shortcutFor('Copy as image')} onClick={go(() => void copyAsImage())} />
          <MenuItem icon={<Download size={S} />} label="Export selection" onClick={go(openExport)} />
          {!locked && (
            <>
              <hr />
              {one && 'text' in one && <MenuItem icon={<Pencil size={S} />} label="Edit text" keys="Enter" onClick={go(() => editor.startEdit(one.id))} />}
              {one?.type === 'image' && <MenuItem icon={<ImageUp size={S} />} label="Replace image" onClick={go(() => void replaceImage(one.id))} />}
              {one?.type !== 'line' && <MenuItem icon={<RotateCw size={S} />} label="Rotate 90°" keys="Ctrl+R" onClick={go(() => editor.rotateSelection(Math.PI / 2))} />}
              <MenuItem icon={<ArrowUpToLine size={S} />} label="Bring to front" keys={shortcutFor('Bring to front')} onClick={go(() => editor.order('front'))} />
              <MenuItem icon={<ArrowDownToLine size={S} />} label="Send to back" keys={shortcutFor('Send to back')} onClick={go(() => editor.order('back'))} />
              {els.length > 1 && <MenuItem icon={<Group size={S} />} label="Group" keys="Ctrl+G" onClick={go(() => editor.group())} />}
              {els.some((e) => e.groups.length) && <MenuItem icon={<Ungroup size={S} />} label="Ungroup" keys="Ctrl+Shift+G" onClick={go(() => editor.ungroup())} />}
            </>
          )}
          <MenuItem icon={locked ? <Unlock size={S} /> : <Lock size={S} />} label={locked ? 'Unlock' : 'Lock'} keys="Ctrl+L" onClick={go(() => editor.setLocked(!locked))} />
          {!locked && <><hr /><MenuItem danger icon={<Trash2 size={S} />} label="Delete" keys="Del" onClick={go(() => editor.remove())} /></>}
        </>
      ) : (
        <>
          <MenuItem icon={<ClipboardPaste size={S} />} label="Paste" keys="Ctrl+V" onClick={clip('paste')} />
          <MenuItem icon={<SquareDashedMousePointer size={S} />} label="Select all" keys="Ctrl+A" onClick={go(() => editor.selectAll())} />
          <MenuItem icon={<Maximize size={S} />} label="Fit everything" keys="Ctrl+1" onClick={go(() => editor.zoomToFit())} />
          <hr />
          <MenuItem icon={<Download size={S} />} label="Export" keys="Ctrl+E" onClick={go(openExport)} />
        </>
      )}
    </div>
  );
}

const FORMATS: { id: ExportOptions['format']; name: string; hint: string }[] = [
  { id: 'png', name: 'PNG', hint: 'Picture for reports, slides and chats.' },
  { id: 'pdf', name: 'PDF', hint: 'Document for printing and handing in. Lines and text stay sharp.' },
  { id: 'svg', name: 'SVG', hint: 'Vector drawing for other design tools.' },
  { id: 'wboard', name: 'Board file', hint: 'Editable copy with everything in it, for backup or another computer.' },
];
let remembered: ExportOptions = { format: 'png', scope: 'board', theme: 'light', background: true, scale: 2, page: 'fit' };

export function ExportDialog() {
  const scope = useUi((s) => s.exportScope);
  const any = editor.state.selected.length > 0;
  const [o, setO] = useState<ExportOptions>({ ...remembered, scope: any ? scope : 'board' });
  const [busy, setBusy] = useState(false);
  const set = (p: Partial<ExportOptions>) => setO((x) => (remembered = { ...x, ...p }));
  const close = () => ui.set({ dialog: null });
  const draw = o.format !== 'wboard';
  return (
    <Modal title="Export" onClose={close}>
      <div className="form">
        <Segmented label="Format" value={o.format} options={FORMATS} onChange={(format) => set({ format })} />
        <p className="hint">{FORMATS.find((f) => f.id === o.format)!.hint}</p>
        {draw && (
          <>
            <div className="field">What
              <Segmented label="What to export" value={any ? o.scope : 'board'} options={any ? [{ id: 'board', name: 'Entire board' }, { id: 'selection', name: 'Selection' }] : [{ id: 'board', name: 'Entire board' }]} onChange={(s) => set({ scope: s })} />
            </div>
            <div className="field">Colours
              <Segmented label="Colours" value={o.theme} options={[{ id: 'light', name: 'Light' }, { id: 'dark', name: 'Dark' }]} onChange={(theme) => set({ theme })} />
            </div>
          </>
        )}
        {o.format === 'png' && (
          <div className="field">Size
            <Segmented label="Size" value={String(o.scale)} options={['1', '2', '3', '4'].map((s) => ({ id: s, name: `${s}×` }))} onChange={(s) => set({ scale: Number(s) })} />
          </div>
        )}
        {o.format === 'pdf' && (
          <div className="field">Page
            <Segmented<PageSize> label="Page size" value={o.page} options={[{ id: 'fit', name: 'Fit drawing' }, { id: 'A4', name: 'A4' }, { id: 'A3', name: 'A3' }, { id: 'Letter', name: 'Letter' }]} onChange={(page) => set({ page })} />
          </div>
        )}
        {draw && <Toggle label="Include board background" value={o.background} onChange={(background) => set({ background })} />}
      </div>
      <div className="actions">
        <button type="button" onClick={close}>Cancel</button>
        <button type="button" className="primary" disabled={busy} onClick={async () => {
          setBusy(true);
          const ok = await runExport({ ...o, scope: any ? o.scope : 'board' });
          setBusy(false);
          if (ok) close();
        }}>{busy ? 'Exporting…' : 'Export'}</button>
      </div>
    </Modal>
  );
}

export function ShortcutsDialog() {
  const rows = [
    ...COMMANDS.filter((c) => !c.label.startsWith('Nudge')).map((c) => ({ keys: c.keys.filter((k) => !k.includes('Numpad')).map(keyLabel).join(' / '), label: c.label, group: c.group })),
    { keys: '← → ↑ ↓', label: 'Nudge (Shift: ×10)', group: 'Arrange' },
    ...EXTRA_KEYS,
  ];
  const groups = [...new Set(rows.map((r) => r.group))];
  return (
    <Modal title="Keyboard shortcuts" wide onClose={() => ui.set({ dialog: null })}>
      <div className="shortcuts">
        {groups.map((g) => (
          <section key={g}>
            <h3>{g}</h3>
            {rows.filter((r) => r.group === g).map((r) => <div key={r.label + r.keys}><span>{r.label}</span><kbd>{r.keys}</kbd></div>)}
          </section>
        ))}
      </div>
      <div className="actions"><button type="button" className="primary" onClick={() => ui.set({ dialog: null })}>Close</button></div>
    </Modal>
  );
}

export function ConfirmDialog() {
  const c = useUi((s) => s.confirm);
  if (!c) return null;
  return (
    <Modal title={c.title} onClose={() => c.done(false)}>
      <p>{c.body}</p>
      <div className="actions">
        <button type="button" onClick={() => c.done(false)}>Cancel</button>
        <button type="button" className={`primary ${c.danger ? 'danger' : ''}`} onClick={() => c.done(true)}>{c.action}</button>
      </div>
    </Modal>
  );
}

export function Toasts() {
  const list = useUi((s) => s.toasts);
  return (
    <div className="toasts" aria-live="polite">
      {list.map((t) => (
        <div key={t.id} className={`toast ${t.kind}`} role={t.kind === 'error' ? 'alert' : 'status'}>
          <span dir="auto">{t.text}</span>
          {t.action && <button type="button" onClick={() => { t.action!.run(); dismissToast(t.id); }}>{t.action.label}</button>}
          <button type="button" className="x" aria-label="Dismiss" onClick={() => dismissToast(t.id)}><X size={14} /></button>
        </div>
      ))}
    </div>
  );
}
