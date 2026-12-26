import type { BoardElement } from '../../shared/types';
import { center, contentBounds, type Pt, type Rect, rotatePt } from './geometry';
import type { Editor } from './editor';

export type HandleId = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w' | 'rotate' | 'start' | 'end' | `link${0 | 1 | 2 | 3}`;
export interface Handle extends Pt { id: HandleId }
export interface SelectionFrame {
  box: Rect;
  rotation: number;
  /** The selected element when there is exactly one. */
  single: BoardElement | null;
  locked: boolean;
  /** Screen positions. */
  handles: Handle[];
}

const LINK_GAP = 24;

/** The box around the selection with its handles in screen coordinates. */
export function selectionFrame(ed: Editor): SelectionFrame | null {
  const sel = ed.selection();
  if (!sel.length) return null;
  const single = sel.length === 1 ? sel[0] : null;
  const locked = sel.every((e) => e.locked);
  const box: Rect = single ? { x: single.x, y: single.y, w: single.w, h: single.h } : contentBounds(sel)!;
  const rotation = single?.rotation ?? 0;
  const frame: SelectionFrame = { box, rotation, single, locked, handles: [] };
  if (locked || ed.state.editing) return frame;

  if (single?.type === 'line') {
    frame.handles = [{ id: 'start', ...ed.toScreen(single.start) }, { id: 'end', ...ed.toScreen(single.end) }];
    return frame;
  }
  const c = center(box);
  const z = ed.state.view.zoom;
  const w = box.w * z, h = box.h * z;
  const at = (nx: number, ny: number, ox = 0, oy = 0): Pt =>
    ed.toScreen(rotatePt({ x: box.x + nx * box.w + ox / z, y: box.y + ny * box.h + oy / z }, c, rotation));
  const add = (id: HandleId, p: Pt) => frame.handles.push({ id, ...p });
  const isText = single?.type === 'text';
  // Tiny boxes get their handles pushed outwards so they can still be moved.
  const o = Math.min(w, h) < 24 ? 5 : 0;
  add('nw', at(0, 0, -o, -o));
  add('ne', at(1, 0, o, -o));
  add('se', at(1, 1, o, o));
  add('sw', at(0, 1, -o, o));
  if (h > 34 || isText) { add('e', at(1, 0.5)); add('w', at(0, 0.5)); }
  if (w > 34 && !isText) { add('n', at(0.5, 0)); add('s', at(0.5, 1)); }
  add('rotate', at(1, 0, 20, -20));
  if (single && (single.type === 'shape' || single.type === 'note' || single.type === 'image')) {
    add('link0', at(0.5, 0, 0, -LINK_GAP));
    add('link1', at(1, 0.5, LINK_GAP, 0));
    add('link2', at(0.5, 1, 0, LINK_GAP));
    add('link3', at(0, 0.5, -LINK_GAP, 0));
  }
  return frame;
}

export function hitHandle(f: SelectionFrame | null, p: Pt, touch: boolean): HandleId | null {
  if (!f) return null;
  const tol = touch ? 18 : 9;
  let best: HandleId | null = null;
  let d = tol;
  for (const h of f.handles) {
    const e = Math.hypot(h.x - p.x, h.y - p.y);
    if (e < d) [best, d] = [h.id, e];
  }
  return best;
}

const ANGLE: Partial<Record<HandleId, number>> = { e: 0, se: 45, s: 90, sw: 135, w: 180, nw: 225, n: 270, ne: 315 };
export function handleCursor(id: HandleId, rotation: number): string {
  if (id === 'rotate') return 'grab';
  if (id.startsWith('link')) return 'crosshair';
  const a = ANGLE[id];
  if (a === undefined) return 'move';
  const k = Math.round((((a + (rotation * 180) / Math.PI) % 180) + 180) % 180 / 45) % 4;
  return ['ew-resize', 'nwse-resize', 'ns-resize', 'nesw-resize'][k];
}
