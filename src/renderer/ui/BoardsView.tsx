import { ArrowLeft, CopyPlus, FolderInput, History, MoreHorizontal, Pencil, Plus, RotateCcw, Search, Trash2 } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { BackupInfo, BoardMeta, Result } from '../../shared/types';
import { session } from '../services/session';
import { ask, toast, ui } from '../services/store';
import { SettingsMenu } from './Chrome';
import { MenuItem, Modal, Popover } from './controls';

const rel = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });
export function ago(t: number): string {
  const s = (t - Date.now()) / 1000;
  if (s > -60) return 'just now';
  if (s > -3600) return rel.format(Math.round(s / 60), 'minute');
  if (s > -86400) return rel.format(Math.round(s / 3600), 'hour');
  if (s > -86400 * 7) return rel.format(Math.round(s / 86400), 'day');
  return new Date(t).toLocaleDateString('en', { day: 'numeric', month: 'short', year: 'numeric' });
}

function Thumb({ id, stamp }: { id: string; stamp: number }) {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    let url: string | null = null;
    let gone = false;
    void window.api.boards.thumb(id).then((b) => {
      if (gone || !b) return;
      url = URL.createObjectURL(new Blob([b as BlobPart], { type: 'image/png' }));
      setSrc(url);
    });
    return () => { gone = true; if (url) URL.revokeObjectURL(url); };
  }, [id, stamp]);
  return <div className="thumb">{src && <img src={src} alt="" draggable={false} />}</div>;
}

export function BoardsView() {
  const [list, setList] = useState<BoardMeta[] | null>(null);
  const [query, setQuery] = useState('');
  const [bin, setBin] = useState(false);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [versions, setVersions] = useState<BoardMeta | null>(null);
  const opening = useRef(false);
  const load = useCallback(() => void window.api.boards.list().then(setList), []);
  useEffect(load, [load]);

  const run = async (p: Promise<Result<unknown>>) => {
    const r = await p;
    if (!r.ok) toast(r.error, 'error');
    load();
    return r.ok;
  };
  const open = async (id: string) => {
    if (opening.current) return;
    opening.current = true;
    if (!(await session.open(id))) load();
    opening.current = false;
  };
  const toBin = async (b: BoardMeta) => {
    if (await run(window.api.boards.trash(b.id))) toast(`“${b.name}” moved to the bin.`, 'info', { label: 'Undo', run: () => void run(window.api.boards.restore(b.id)) });
  };
  const forever = async (b: BoardMeta) => {
    if (await ask({ title: 'Delete forever?', body: `“${b.name}” and its earlier versions will be removed from this computer. This cannot be undone.`, action: 'Delete forever', danger: true })) {
      ui.set({ toasts: [] });
      await run(window.api.boards.deleteForever(b.id));
    }
  };
  const rename = async (b: BoardMeta, name: string) => {
    setRenaming(null);
    const n = name.trim();
    if (n && n !== b.name) await run(window.api.boards.rename(b.id, n));
  };

  const all = list ?? [];
  const deleted = all.filter((b) => b.deletedAt !== null);
  const q = query.trim().toLowerCase();
  const shown = (bin ? deleted : all.filter((b) => b.deletedAt === null))
    .filter((b) => b.name.toLowerCase().includes(q))
    .sort((a, b) => (bin ? b.deletedAt! - a.deletedAt! : b.openedAt - a.openedAt));

  return (
    <div className="boards">
      <header className="titlebar">
        <strong className="app-name">Whiteboard</strong>
        <div className="drag" />
        <SettingsMenu board={false} />
      </header>
      <main>
        <div className="boards-head">
          {bin && <button type="button" className="bar-btn" aria-label="Back to boards" title="Back to boards" onClick={() => setBin(false)}><ArrowLeft size={18} /></button>}
          <h1>{bin ? 'Bin' : 'Recent boards'}</h1>
          <label className="search">
            <Search size={15} />
            <input placeholder="Search boards" value={query} onChange={(e) => setQuery(e.target.value)} spellCheck={false} />
          </label>
          {!bin && (
            <>
              <button type="button" onClick={() => void session.pickImport()}><FolderInput size={16} />Open file</button>
              <button type="button" className="primary" onClick={() => void session.create()}><Plus size={16} />New board</button>
            </>
          )}
        </div>
        {list && !shown.length && (
          <div className="empty">
            <p>{q ? `No board is called “${query}”.` : bin ? 'The bin is empty.' : 'Nothing here yet. Create a board and start drawing.'}</p>
            {!q && !bin && <button type="button" className="primary" onClick={() => void session.create()}><Plus size={16} />New board</button>}
          </div>
        )}
        <div className="cards">
          {shown.map((b) => (
            <article key={b.id} className="card">
              <button type="button" className="card-open" aria-label={bin ? b.name : `Open ${b.name}`} disabled={bin} onClick={() => void open(b.id)}><Thumb id={b.id} stamp={b.updatedAt} /></button>
              <div className="card-foot">
                <div>
                  {renaming === b.id ? (
                    <input autoFocus aria-label="Board name" defaultValue={b.name} maxLength={120} dir="auto" spellCheck={false} onFocus={(e) => e.target.select()} onBlur={(e) => void rename(b, e.target.value)}
                      onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') { e.currentTarget.value = b.name; e.currentTarget.blur(); } }} />
                  ) : <strong dir="auto" title={b.name}>{b.name}</strong>}
                  <small>{bin ? `Deleted ${ago(b.deletedAt!)}` : `Edited ${ago(b.updatedAt)}`} · {b.count} {b.count === 1 ? 'object' : 'objects'}</small>
                </div>
                {bin ? (
                  <div className="row">
                    <button type="button" className="icon-btn" title="Restore" aria-label="Restore" onClick={() => void run(window.api.boards.restore(b.id))}><RotateCcw size={16} /></button>
                    <button type="button" className="icon-btn danger" title="Delete forever" aria-label="Delete forever" onClick={() => void forever(b)}><Trash2 size={16} /></button>
                  </div>
                ) : (
                  <Popover label="Board options" align="end" className="icon-btn" trigger={<MoreHorizontal size={18} />}>
                    {(close) => (
                      <>
                        <MenuItem icon={<Pencil size={16} />} label="Rename" onClick={() => { close(); setRenaming(b.id); }} />
                        <MenuItem icon={<CopyPlus size={16} />} label="Duplicate" onClick={() => { close(); void run(window.api.boards.duplicate(b.id)); }} />
                        <MenuItem icon={<History size={16} />} label="Earlier versions" onClick={() => { close(); setVersions(b); }} />
                        <hr />
                        <MenuItem danger icon={<Trash2 size={16} />} label="Delete" onClick={() => { close(); void toBin(b); }} />
                      </>
                    )}
                  </Popover>
                )}
              </div>
            </article>
          ))}
        </div>
        {!bin && deleted.length > 0 && <button type="button" className="bin-link" onClick={() => setBin(true)}><Trash2 size={15} />Bin ({deleted.length})</button>}
      </main>
      {versions && <Versions board={versions} onClose={() => { setVersions(null); load(); }} />}
    </div>
  );
}

function Versions({ board, onClose }: { board: BoardMeta; onClose: () => void }) {
  const [list, setList] = useState<BackupInfo[] | null>(null);
  useEffect(() => void window.api.boards.backups(board.id).then(setList), [board.id]);
  return (
    <Modal title="Earlier versions" onClose={onClose}>
      <p className="hint">Whiteboard keeps up to 12 copies of each board while you work. Restoring one saves the current content as a version first.</p>
      <div className="versions">
        {list?.map((v) => (
          <div key={v.file}>
            <span>{new Date(v.savedAt).toLocaleString('en', { dateStyle: 'medium', timeStyle: 'short' })}<small>{Math.max(1, Math.round(v.size / 1024))} KB</small></span>
            <button type="button" onClick={async () => {
              const r = await window.api.boards.restoreBackup(board.id, v.file);
              if (r.ok) { toast('Version restored.'); onClose(); } else toast(r.error, 'error');
            }}>Restore</button>
          </div>
        ))}
        {list && !list.length && <p>No earlier versions yet.</p>}
      </div>
      <div className="actions"><button type="button" onClick={onClose}>Close</button></div>
    </Modal>
  );
}
