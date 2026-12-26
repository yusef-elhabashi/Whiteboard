import type { BoardElement, TextElement } from '../../shared/types';
import { editor } from '../canvas/editor';
import { center, contentBounds, type Pt } from '../canvas/geometry';
import { base, cleanElement, DEFAULT_TEXT, fitText } from '../canvas/model';
import { filesToImages, insertImages } from './images';

const MIME = 'application/x-whiteboard-elements';
const typing = () => /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName ?? '');
let pasteCount = 0;
let lastPaste = '';

/** Connects Ctrl+C / X / V to the board. `cursor` gives the pointer position on the canvas, if any. */
export function installClipboard(cursor: () => Pt | null): () => void {
  const copy = (e: ClipboardEvent) => {
    if (typing() || !editor.state.board) return;
    const els = editor.inOrder();
    if (!els.length) return;
    e.preventDefault();
    e.clipboardData!.setData(MIME, JSON.stringify(els));
    const text = els.flatMap((x) => ('text' in x && x.text ? [x.text] : [])).join('\n');
    if (text) e.clipboardData!.setData('text/plain', text);
    lastPaste = '';
    if (e.type === 'cut') editor.remove();
  };
  const paste = async (e: ClipboardEvent) => {
    if (typing() || !editor.state.board) return;
    e.preventDefault();
    const d = e.clipboardData!;
    const own = d.getData(MIME);
    const files = [...d.files];
    const text = d.getData('text/plain');
    const s = cursor();
    const at = s ? editor.toBoard(s) : undefined;
    if (own) return pasteElements(own, at);
    if (files.length) return insertImages(await filesToImages(files), at);
    if (text.trim()) pasteText(text, at);
  };
  document.addEventListener('copy', copy);
  document.addEventListener('cut', copy);
  document.addEventListener('paste', paste);
  return () => {
    document.removeEventListener('copy', copy);
    document.removeEventListener('cut', copy);
    document.removeEventListener('paste', paste);
  };
}

function pasteElements(json: string, at?: Pt) {
  let raw: unknown;
  try { raw = JSON.parse(json); } catch { return; }
  const els = Array.isArray(raw) ? raw.map(cleanElement).filter((x): x is BoardElement => !!x) : [];
  const box = contentBounds(els);
  if (!box) return;
  const v = editor.visibleRect();
  const c = center(box);
  const target = at ?? center(v);
  // Repeated pastes at the same spot fan out instead of stacking invisibly.
  const key = `${json.length}:${Math.round(target.x)}:${Math.round(target.y)}`;
  pasteCount = key === lastPaste ? pasteCount + 1 : 0;
  lastPaste = key;
  const o = pasteCount * 20;
  editor.set({ tool: 'select' });
  editor.add(editor.cloned(els, target.x - c.x + o, target.y - c.y + o));
}

function pasteText(text: string, at?: Pt) {
  const v = editor.visibleRect();
  const p = at ?? center(v);
  let el = fitText<TextElement>({ ...base(p.x, p.y, 1, 1), ...DEFAULT_TEXT, ...editor.state.styles.text, type: 'text', autoWidth: true, text: text.replace(/\r\n?/g, '\n').replace(/\t/g, '    ').slice(0, 50000) });
  if (el.w > 640) el = fitText({ ...el, autoWidth: false, w: 640 });
  editor.set({ tool: 'select' });
  editor.add([el]);
}
