import { Search, X } from 'lucide-react';
import { memo, useMemo, useState } from 'react';
import { editor, useEditor } from '../canvas/editor';
import { LIBRARY, type LibraryItem, shapeDef } from '../canvas/shapes';
import { ui } from '../services/store';
import { IconButton } from './controls';

export const SYMBOL_MIME = 'application/x-whiteboard-symbol';

const Preview = memo(function Preview({ item }: { item: LibraryItem }) {
  const parts = useMemo(() => shapeDef(item.shape).parts(item.w, item.h), [item]);
  const s = Math.min(46 / item.w, 34 / item.h, 1);
  const pad = 2 / s;
  return (
    <svg width={52} height={38} viewBox={`${-pad - (50 / s - item.w) / 2} ${-pad - (34 / s - item.h) / 2} ${52 / s + pad} ${38 / s}`} aria-hidden>
      <g strokeWidth={1.4 / s} stroke="currentColor" strokeLinejoin="round" strokeLinecap="round">
        {parts.map((p, i) => <path key={i} d={p.d} fill={p.fill === 'solid' ? 'currentColor' : 'none'} />)}
      </g>
      {item.text && item.text.length <= 5 && (
        <text x={item.w / 2} y={item.h / 2} fontSize={Math.min(13 / s, item.h * 0.5)} textAnchor="middle" dominantBaseline="central" fill="currentColor">{item.text}</text>
      )}
    </svg>
  );
});

export function SymbolPanel() {
  const [query, setQuery] = useState('');
  const current = useEditor((s) => (s.tool === 'symbol' ? s.symbol?.key : undefined));
  const q = query.trim().toLowerCase();
  const groups = LIBRARY.map((g) => ({ ...g, items: q && !g.name.toLowerCase().includes(q) ? g.items.filter((i) => i.name.toLowerCase().includes(q)) : g.items })).filter((g) => g.items.length);
  return (
    <aside className="panel symbols" aria-label="Shapes and symbols">
      <header>
        <label className="search">
          <Search size={15} />
          <input placeholder="Search shapes" value={query} onChange={(e) => setQuery(e.target.value)} spellCheck={false} />
        </label>
        <IconButton label="Close" onClick={() => ui.set({ symbols: false })}><X size={17} /></IconButton>
      </header>
      <div className="symbol-list">
        {groups.map((g) => (
          <section key={g.name}>
            <h3>{g.name}</h3>
            <div className="symbol-grid">
              {g.items.map((i) => (
                <button
                  key={i.key}
                  type="button"
                  title={i.name}
                  aria-label={i.name}
                  className={current === i.key ? 'on' : ''}
                  draggable
                  onDragStart={(e) => {
                    editor.setTool('symbol', i);
                    e.dataTransfer.setData(SYMBOL_MIME, i.key);
                    e.dataTransfer.effectAllowed = 'copy';
                  }}
                  onDragEnd={() => { if (editor.state.tool === 'symbol') editor.setTool('select'); }}
                  onClick={() => editor.setTool('symbol', i)}
                >
                  <Preview item={i} />
                </button>
              ))}
            </div>
          </section>
        ))}
        {!groups.length && <p className="hint">No shape matches “{query}”.</p>}
      </div>
      <footer className="hint">Click a shape, then click or drag on the board. You can also drag it there.</footer>
    </aside>
  );
}
