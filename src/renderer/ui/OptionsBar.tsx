import {
  AlignCenter, AlignCenterHorizontal, AlignCenterVertical, AlignEndHorizontal, AlignEndVertical, AlignHorizontalSpaceAround, AlignLeft, AlignRight,
  AlignStartHorizontal, AlignStartVertical, AlignVerticalSpaceAround, Bold, ChevronDown, Copy, Group, ImageUp, Italic, Layers, Lock, Omega, Trash2, Ungroup, Unlock,
} from 'lucide-react';
import type { ReactNode } from 'react';
import type { ArrowHead, BoardElement, DashStyle, FontFamily, Routing, TextAlign } from '../../shared/types';
import { css, FILL_COLORS, HIGHLIGHT_COLORS, LINE_COLORS, NOTE_COLORS } from '../canvas/colors';
import { editor, type PropPatch, useEditor } from '../canvas/editor';
import { FONTS } from '../canvas/text';
import { shortcutFor } from '../services/commands';
import { replaceImage } from '../services/images';
import { IconButton, MenuItem, Popover, Segmented, Slider, Swatches } from './controls';

const Dash = ({ kind }: { kind: DashStyle }) => (
  <svg width="26" height="14" aria-hidden><line x1="3" y1="7" x2="23" y2="7" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeDasharray={kind === 'dashed' ? '5 5' : kind === 'dotted' ? '0.1 4.5' : undefined} /></svg>
);
const DASHES = (['solid', 'dashed', 'dotted'] as DashStyle[]).map((id) => ({ id, name: id[0].toUpperCase() + id.slice(1), icon: <Dash kind={id} /> }));

const Head = ({ kind, flip }: { kind: ArrowHead; flip?: boolean }) => (
  <svg width="26" height="14" aria-hidden style={flip ? { transform: 'scaleX(-1)' } : undefined} stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
    <line x1="3" y1="7" x2={kind === 'triangle' ? 16 : 22} y2="7" />
    {kind === 'arrow' && <path d="M17 2.5L22 7L17 11.5" fill="none" />}
    {kind === 'triangle' && <path d="M15 3L23 7L15 11Z" fill="currentColor" />}
    {kind === 'dot' && <circle cx="21" cy="7" r="3" fill="currentColor" />}
  </svg>
);
const headOptions = (flip: boolean) => (['none', 'arrow', 'triangle', 'dot'] as ArrowHead[]).map((id) => ({ id, name: { none: 'No arrowhead', arrow: 'Open arrow', triangle: 'Filled arrow', dot: 'Dot' }[id], icon: <Head kind={id} flip={flip} /> }));
const Route = ({ d }: { d: string }) => <svg width="26" height="16" aria-hidden fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d={d} /></svg>;
const ROUTES: { id: Routing; name: string; icon: ReactNode }[] = [
  { id: 'straight', name: 'Straight', icon: <Route d="M4 13L22 3" /> },
  { id: 'elbow', name: 'Right angles', icon: <Route d="M4 13H13V3H22" /> },
  { id: 'curve', name: 'Curved', icon: <Route d="M4 13C16 13 10 3 22 3" /> },
];
const ALIGNS: { id: TextAlign; name: string; icon: ReactNode }[] = [
  { id: 'left', name: 'Align left', icon: <AlignLeft size={16} /> },
  { id: 'center', name: 'Centre', icon: <AlignCenter size={16} /> },
  { id: 'right', name: 'Align right', icon: <AlignRight size={16} /> },
];
const FONT_SIZES = [12, 14, 16, 18, 20, 24, 28, 36, 48, 64, 96];
const SYMBOLS = 'Ω µ π θ ω φ α β γ δ λ τ ζ ε ρ σ η Δ Σ Φ Ψ ∫ ∂ ∞ √ ± × ÷ · ≤ ≥ ≠ ≈ ∝ ∠ ° → ← ↔ ⇒ ⁰ ¹ ² ³ ⁴ ⁿ ⁻ ⁺ ᵀ ˢ ₀ ₁ ₂ ₃ ₄ ₙ'.split(' ');

/** The shared value of a property, or null when the selected objects differ. */
function common<K extends string>(els: BoardElement[], key: K): any {
  let v: unknown;
  let seen = false;
  for (const e of els) {
    if (!(key in e)) continue;
    const x = (e as any)[key];
    if (seen && x !== v) return null;
    v = x;
    seen = true;
  }
  return seen ? v : null;
}

function ColorButton({ label, value, colors, onPick, ring }: { label: string; value: string | null; colors: [string, string][]; onPick: (c: string) => void; ring?: boolean }) {
  const theme = useEditor((s) => s.theme);
  const style = value && value !== 'none' ? (ring ? { borderColor: css(value, theme) } : { background: css(value, theme) }) : undefined;
  return (
    <Popover label={label} className="color-trigger" trigger={<i className={`chip ${ring ? 'ring' : ''} ${value === 'none' ? 'none' : value === null ? 'mixed' : ''}`} style={style} />}>
      <div className="pop-title">{label}</div>
      <Swatches colors={colors} value={value} onPick={onPick} />
    </Popover>
  );
}

function WidthPopover({ width, dash, max, onChange, children }: { width: number | null; dash: DashStyle | null | undefined; max: number; onChange: (p: PropPatch) => void; children?: ReactNode }) {
  return (
    <Popover label="Line style" className="wide" trigger={<><svg width="24" height="16" aria-hidden><line x1="3" y1="8" x2="21" y2="8" stroke="currentColor" strokeLinecap="round" strokeWidth={Math.min(9, Math.max(1.2, width ?? 2))} /></svg><ChevronDown size={13} /></>}>
      <Slider label="Thickness" min={1} max={max} step={max > 40 ? 1 : 0.5} value={width ?? 2} unit=" px" onChange={(strokeWidth) => onChange({ strokeWidth })} />
      {dash !== undefined && <Segmented label="Dash style" value={dash} options={DASHES} onChange={(d) => onChange({ dash: d })} />}
      {children}
    </Popover>
  );
}

function FontControls({ v, set, align = true }: { v: { fontSize: number | null; fontFamily: FontFamily | null; bold: boolean | null; italic: boolean | null; align: TextAlign | null }; set: (p: PropPatch) => void; align?: boolean }) {
  const size = v.fontSize ?? 0;
  return (
    <>
      <select aria-label="Font" title="Font" value={v.fontFamily ?? ''} onChange={(e) => set({ fontFamily: e.target.value as FontFamily })}>
        {v.fontFamily === null && <option value="">Mixed</option>}
        {(Object.keys(FONTS) as FontFamily[]).map((f) => <option key={f} value={f}>{FONTS[f].name}</option>)}
      </select>
      <select aria-label="Font size" title="Font size" className="num" value={size || ''} onChange={(e) => set({ fontSize: Number(e.target.value) })}>
        {!FONT_SIZES.includes(size) && <option value={size || ''}>{size ? Math.round(size * 10) / 10 : '–'}</option>}
        {FONT_SIZES.map((s) => <option key={s} value={s}>{s}</option>)}
      </select>
      <IconButton label="Bold" keys="Ctrl+B" active={v.bold === true} onClick={() => set({ bold: v.bold !== true })}><Bold size={16} /></IconButton>
      <IconButton label="Italic" keys="Ctrl+I" active={v.italic === true} onClick={() => set({ italic: v.italic !== true })}><Italic size={16} /></IconButton>
      {align && <Segmented label="Text alignment" value={v.align} options={ALIGNS} onChange={(a) => set({ align: v.align === a ? 'auto' : a })} />}
    </>
  );
}

function ToolOptions() {
  const tool = useEditor((s) => s.tool);
  const st = useEditor((s) => s.styles);
  switch (tool) {
    case 'pen': return (
      <>
        <Swatches colors={LINE_COLORS} value={st.pen.color} onPick={(color) => editor.setStyle('pen', { color })} />
        <Slider label="Thickness" min={1} max={30} step={0.5} unit=" px" value={st.pen.size} onChange={(size) => editor.setStyle('pen', { size })} />
      </>);
    case 'highlighter': return (
      <>
        <Swatches colors={HIGHLIGHT_COLORS} value={st.highlighter.color} onPick={(color) => editor.setStyle('highlighter', { color })} />
        <Slider label="Thickness" min={6} max={80} unit=" px" value={st.highlighter.size} onChange={(size) => editor.setStyle('highlighter', { size })} />
        <Slider label="Opacity" min={10} max={90} unit="%" value={Math.round(st.highlighter.opacity * 100)} onChange={(o) => editor.setStyle('highlighter', { opacity: o / 100 })} />
      </>);
    case 'eraser': return (
      <>
        <Segmented label="Eraser mode" value={st.eraser.mode} options={[{ id: 'object', name: 'Whole objects' }, { id: 'ink', name: 'Parts of ink' }]} onChange={(mode) => editor.setStyle('eraser', { mode })} />
        <Slider label="Size" min={6} max={120} unit=" px" value={st.eraser.size} onChange={(size) => editor.setStyle('eraser', { size })} />
      </>);
    case 'rect': case 'ellipse': case 'symbol': return (
      <>
        <ColorButton label="Line colour" ring value={st.shape.color} colors={LINE_COLORS} onPick={(color) => editor.setStyle('shape', { color })} />
        <ColorButton label="Fill" value={st.shape.fill} colors={FILL_COLORS} onPick={(fill) => editor.setStyle('shape', { fill })} />
        <WidthPopover width={st.shape.strokeWidth} dash={st.shape.dash} max={20} onChange={(p) => editor.setStyle('shape', p as object)} />
      </>);
    case 'line': case 'arrow': case 'connector': return (
      <>
        <ColorButton label="Line colour" ring value={st.line.color} colors={LINE_COLORS} onPick={(color) => editor.setStyle('line', { color })} />
        <WidthPopover width={st.line.strokeWidth} dash={st.line.dash} max={20} onChange={(p) => editor.setStyle('line', p as object)} />
      </>);
    case 'text': return (
      <>
        <ColorButton label="Text colour" value={st.text.textColor} colors={LINE_COLORS} onPick={(textColor) => editor.setStyle('text', { textColor })} />
        <FontControls v={st.text} set={(p) => editor.setStyle('text', p as object)} />
      </>);
    case 'note': return <Swatches colors={NOTE_COLORS} value={st.note.noteColor} onPick={(noteColor) => editor.setStyle('note', { noteColor })} />;
    default: return null;
  }
}

/** Remembers the choice for the next object of the same kind as well. */
function apply(els: BoardElement[], p: PropPatch) {
  editor.applyProps(p);
  if (els.length !== 1) return;
  const t = els[0].type;
  const pickKeys = (keys: string[]) => Object.fromEntries(Object.entries(p).filter(([k]) => keys.includes(k)));
  if (t === 'shape') editor.setStyle('shape', pickKeys(['color', 'fill', 'strokeWidth', 'dash']));
  else if (t === 'line') editor.setStyle('line', pickKeys(['color', 'strokeWidth', 'dash']));
  else if (t === 'text') editor.setStyle('text', pickKeys(['textColor', 'fontSize', 'fontFamily', 'bold', 'italic', 'align']));
  else if (t === 'note') editor.setStyle('note', pickKeys(['noteColor', 'fontSize']));
}

function SelectionOptions() {
  useEditor((s) => s.elements);
  useEditor((s) => s.selected);
  const editing = useEditor((s) => s.editing);
  const els = editor.selection();
  if (!els.length) return null;
  const set = (p: PropPatch) => apply(els, p);
  const has = (...t: BoardElement['type'][]) => els.some((e) => t.includes(e.type));
  const locked = els.every((e) => e.locked);
  const lockButton = (
    <IconButton label={locked ? 'Unlock' : 'Lock'} keys="Ctrl+L" active={locked} onClick={() => editor.setLocked(!locked)}>{locked ? <Lock size={17} /> : <Unlock size={17} />}</IconButton>
  );
  if (locked) return <><span className="hint">Locked</span>{lockButton}</>;
  const lines = els.filter((e) => e.type === 'line');
  const widths = els.flatMap((e) => (e.type === 'stroke' ? [e.size] : e.type === 'shape' || e.type === 'line' ? [e.strokeWidth] : []));
  const width = widths.every((w) => w === widths[0]) ? widths[0] ?? null : null;
  const onlyInk = els.every((e) => e.type === 'stroke');
  const withText = els.filter((e) => e.type === 'text' || e.type === 'note' || ((e.type === 'shape' || e.type === 'line') && (e.text || editing === e.id)));
  const blocks = editor.blockCount;
  const grouped = els.some((e) => e.groups.length);
  return (
    <>
      {has('stroke', 'shape', 'line') && <ColorButton label="Line colour" ring value={common(els, 'color')} colors={els.every((e) => e.type === 'stroke' && e.highlighter) ? HIGHLIGHT_COLORS : LINE_COLORS} onPick={(color) => set({ color })} />}
      {has('shape') && <ColorButton label="Fill" value={common(els, 'fill')} colors={FILL_COLORS} onPick={(fill) => set({ fill })} />}
      {has('note') && <ColorButton label="Note colour" value={common(els, 'noteColor')} colors={NOTE_COLORS} onPick={(noteColor) => set({ noteColor })} />}
      {widths.length > 0 && (
        <WidthPopover width={width} dash={has('shape', 'line') ? common(els, 'dash') : undefined} max={onlyInk ? 80 : 20} onChange={set}>
          <Slider label="Opacity" min={10} max={100} unit="%" value={Math.round((common(els, 'opacity') ?? 1) * 100)} onChange={(o) => set({ opacity: o / 100 })} />
        </WidthPopover>
      )}
      {lines.length > 0 && (
        <Popover label="Connector style" className="wide" trigger={<>{ROUTES.find((r) => r.id === common(lines, 'routing'))?.icon ?? ROUTES[0].icon}<ChevronDown size={13} /></>}>
          <div className="pop-title">Path</div>
          <Segmented label="Path" value={common(lines, 'routing')} options={ROUTES} onChange={(routing) => set({ routing })} />
          <div className="pop-title">Start</div>
          <Segmented label="Start" value={common(lines, 'headStart')} options={headOptions(true)} onChange={(headStart) => set({ headStart })} />
          <div className="pop-title">End</div>
          <Segmented label="End" value={common(lines, 'headEnd')} options={headOptions(false)} onChange={(headEnd) => set({ headEnd })} />
        </Popover>
      )}
      {withText.length > 0 && (
        <>
          <hr />
          <ColorButton label="Text colour" value={common(withText, 'textColor')} colors={LINE_COLORS} onPick={(textColor) => set({ textColor })} />
          <FontControls v={{ fontSize: common(withText, 'fontSize'), fontFamily: common(withText, 'fontFamily'), bold: common(withText, 'bold'), italic: common(withText, 'italic'), align: common(withText, 'align') }} set={set} />
          {editing && (
            <Popover label="Insert symbol" trigger={<Omega size={17} />}>
              <div className="glyphs">
                {SYMBOLS.map((c) => <button key={c} type="button" aria-label={`Insert ${c}`} onMouseDown={(e) => e.preventDefault()} onClick={() => document.execCommand('insertText', false, c)}>{c}</button>)}
              </div>
            </Popover>
          )}
        </>
      )}
      <hr />
      {els.length === 1 && els[0].type === 'image' && <IconButton label="Replace image" onClick={() => void replaceImage(els[0].id)}><ImageUp size={17} /></IconButton>}
      {blocks > 1 && (
        <Popover label="Align and distribute" className="wide" trigger={<><AlignStartVertical size={17} /><ChevronDown size={13} /></>}>
          <div className="pop-title">Align</div>
          <div className="row">
            <IconButton label="Align left edges" onClick={() => editor.align('left')}><AlignStartVertical size={18} /></IconButton>
            <IconButton label="Align centres horizontally" onClick={() => editor.align('center')}><AlignCenterVertical size={18} /></IconButton>
            <IconButton label="Align right edges" onClick={() => editor.align('right')}><AlignEndVertical size={18} /></IconButton>
            <IconButton label="Align top edges" onClick={() => editor.align('top')}><AlignStartHorizontal size={18} /></IconButton>
            <IconButton label="Align centres vertically" onClick={() => editor.align('middle')}><AlignCenterHorizontal size={18} /></IconButton>
            <IconButton label="Align bottom edges" onClick={() => editor.align('bottom')}><AlignEndHorizontal size={18} /></IconButton>
          </div>
          <div className="pop-title">Distribute {blocks < 3 && '(3 or more objects)'}</div>
          <div className="row">
            <IconButton label="Equal horizontal gaps" disabled={blocks < 3} onClick={() => editor.distribute('x')}><AlignHorizontalSpaceAround size={18} /></IconButton>
            <IconButton label="Equal vertical gaps" disabled={blocks < 3} onClick={() => editor.distribute('y')}><AlignVerticalSpaceAround size={18} /></IconButton>
          </div>
        </Popover>
      )}
      <Popover label="Order" trigger={<Layers size={17} />}>
        {(close) => (['front', 'forward', 'backward', 'back'] as const).map((o) => {
          const label = { front: 'Bring to front', forward: 'Bring forward', backward: 'Send backward', back: 'Send to back' }[o];
          return <MenuItem key={o} label={label} keys={shortcutFor(label)} onClick={() => { editor.order(o); close(); }} />;
        })}
      </Popover>
      {els.length > 1 && !grouped && <IconButton label="Group" keys="Ctrl+G" onClick={() => editor.group()}><Group size={17} /></IconButton>}
      {grouped && <IconButton label="Ungroup" keys="Ctrl+Shift+G" onClick={() => editor.ungroup()}><Ungroup size={17} /></IconButton>}
      {lockButton}
      <IconButton label="Duplicate" keys="Ctrl+D" onClick={() => editor.duplicate()}><Copy size={16} /></IconButton>
      <IconButton label="Delete" keys="Del" danger onClick={() => editor.remove()}><Trash2 size={16} /></IconButton>
    </>
  );
}

export function OptionsBar() {
  const tool = useEditor((s) => s.tool);
  const any = useEditor((s) => s.selected.length > 0);
  if (tool === 'hand' || (tool === 'select' && !any)) return null;
  return (
    <div className="options-wrap">
      <div className="panel options" role="toolbar" aria-label="Options">{tool === 'select' ? <SelectionOptions /> : <ToolOptions />}</div>
    </div>
  );
}
