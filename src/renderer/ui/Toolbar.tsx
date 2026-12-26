import { ArrowUpRight, Circle, Eraser, Hand, Highlighter, Image, MousePointer2, Pen, Shapes, Slash, Square, StickyNote, Type, Workflow } from 'lucide-react';
import type { ReactNode } from 'react';
import { css } from '../canvas/colors';
import { editor, type ToolId, useEditor } from '../canvas/editor';
import { shortcutFor } from '../services/commands';
import { pickImages } from '../services/images';
import { ui, useUi } from '../services/store';
import { IconButton } from './controls';

const S = 20;
const TOOLS: ({ id: ToolId; name: string; icon: ReactNode; key?: string } | null)[] = [
  { id: 'select', name: 'Select', icon: <MousePointer2 size={S} /> },
  { id: 'hand', name: 'Hand', key: 'Hand (move around)', icon: <Hand size={S} /> },
  null,
  { id: 'pen', name: 'Pen', icon: <Pen size={S} /> },
  { id: 'highlighter', name: 'Highlighter', icon: <Highlighter size={S} /> },
  { id: 'eraser', name: 'Eraser', icon: <Eraser size={S} /> },
  null,
  { id: 'rect', name: 'Rectangle', icon: <Square size={S} /> },
  { id: 'ellipse', name: 'Ellipse', icon: <Circle size={S} /> },
  { id: 'line', name: 'Line', icon: <Slash size={S} /> },
  { id: 'arrow', name: 'Arrow', icon: <ArrowUpRight size={S} /> },
  { id: 'connector', name: 'Connector', icon: <Workflow size={S} /> },
  null,
  { id: 'text', name: 'Text', icon: <Type size={S} /> },
  { id: 'note', name: 'Sticky note', icon: <StickyNote size={S} /> },
];

export function Toolbar() {
  const tool = useEditor((s) => s.tool);
  const theme = useEditor((s) => s.theme);
  const pen = useEditor((s) => s.styles.pen.color);
  const high = useEditor((s) => s.styles.highlighter.color);
  const open = useUi((s) => s.symbols);
  return (
    <nav className="panel toolbar" aria-label="Tools">
      {TOOLS.map((t, i) => t ? (
        <IconButton key={t.id} label={t.name} keys={shortcutFor(t.key ?? t.name)} active={tool === t.id} onClick={() => editor.setTool(t.id)}>
          {t.icon}
          {(t.id === 'pen' || t.id === 'highlighter') && <i className="ink-mark" style={{ background: css(t.id === 'pen' ? pen : high, theme) }} />}
        </IconButton>
      ) : <hr key={i} />)}
      <IconButton label="Add image" keys={shortcutFor('Add image')} onClick={() => void pickImages()}><Image size={S} /></IconButton>
      <IconButton label="Shapes and symbols" keys={shortcutFor('Shapes and symbols')} active={open || tool === 'symbol'} onClick={() => ui.set({ symbols: !open })}><Shapes size={S} /></IconButton>
    </nav>
  );
}
