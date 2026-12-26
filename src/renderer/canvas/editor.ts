import { useSyncExternalStore } from 'react';
import type {
  ArrowHead, BoardDoc, BoardElement, BoardSettings, DashStyle, LineElement, Routing, TextAlign, TextProps, View,
} from '../../shared/types';
import type { ThemeName } from './colors';
import { updateLines } from './connectors';
import { boundsOf, center, clamp, contains, contentBounds, inflate, intersects, type Pt, type Rect, rotatePt, unionRects } from './geometry';
import { DEFAULT_SETTINGS, fitText, newId } from './model';
import type { LibraryItem } from './shapes';

export type ToolId =
  | 'select' | 'hand' | 'pen' | 'highlighter' | 'eraser' | 'rect' | 'ellipse' | 'symbol'
  | 'line' | 'arrow' | 'connector' | 'text' | 'note';

export interface ToolStyles {
  pen: { color: string; size: number };
  highlighter: { color: string; size: number; opacity: number };
  eraser: { size: number; mode: 'object' | 'ink' };
  shape: { color: string; fill: string; strokeWidth: number; dash: DashStyle };
  line: { color: string; strokeWidth: number; dash: DashStyle };
  text: { textColor: string; fontSize: number; fontFamily: TextProps['fontFamily']; bold: boolean; italic: boolean; align: TextAlign };
  note: { noteColor: string; fontSize: number };
}
export const DEFAULT_STYLES: ToolStyles = {
  pen: { color: 'ink', size: 3 },
  highlighter: { color: '#ffd60a', size: 22, opacity: 0.4 },
  eraser: { size: 24, mode: 'object' },
  shape: { color: 'ink', fill: 'none', strokeWidth: 2, dash: 'solid' },
  line: { color: 'ink', strokeWidth: 2, dash: 'solid' },
  text: { textColor: 'ink', fontSize: 24, fontFamily: 'sans', bold: false, italic: false, align: 'auto' },
  note: { noteColor: '#ffe88a', fontSize: 18 },
};

export interface EditorState {
  board: { id: string; name: string; createdAt: number; updatedAt: number } | null;
  elements: BoardElement[];
  selected: string[];
  view: View;
  settings: BoardSettings;
  tool: ToolId;
  symbol: LibraryItem | null;
  styles: ToolStyles;
  theme: ThemeName;
  editing: string | null;
  canUndo: boolean;
  canRedo: boolean;
}

interface Snapshot { elements: BoardElement[]; selected: string[] }
export interface PropPatch {
  color?: string; fill?: string; strokeWidth?: number; dash?: DashStyle; opacity?: number;
  textColor?: string; fontSize?: number; fontFamily?: TextProps['fontFamily']; bold?: boolean; italic?: boolean; align?: TextAlign;
  noteColor?: string; routing?: Routing; headStart?: ArrowHead; headEnd?: ArrowHead;
}

export const MIN_ZOOM = 0.05;
export const MAX_ZOOM = 16;
const HISTORY_LIMIT = 300;

export class Editor {
  state: EditorState = {
    board: null, elements: [], selected: [], view: { x: 0, y: 0, zoom: 1 }, settings: DEFAULT_SETTINGS,
    tool: 'select', symbol: null, styles: DEFAULT_STYLES, theme: 'light', editing: null, canUndo: false, canRedo: false,
  };
  /** Canvas size in CSS pixels. */
  viewport = { w: 1200, h: 800 };
  private listeners = new Set<() => void>();
  private past: Snapshot[] = [];
  private future: Snapshot[] = [];
  private lastKey = '';
  private lastTime = 0;
  private gesture: Snapshot | null = null;
  private map: { els: BoardElement[]; m: Map<string, BoardElement> } | null = null;

  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => void this.listeners.delete(fn);
  };
  set(patch: Partial<EditorState>) {
    this.state = { ...this.state, ...patch };
    for (const l of this.listeners) l();
  }

  // ---- lookups
  get(id: string): BoardElement | undefined {
    if (this.map?.els !== this.state.elements) this.map = { els: this.state.elements, m: new Map(this.state.elements.map((e) => [e.id, e])) };
    return this.map!.m.get(id);
  }
  selection(): BoardElement[] {
    const out: BoardElement[] = [];
    for (const id of this.state.selected) { const e = this.get(id); if (e) out.push(e); }
    return out;
  }
  toBoard(p: Pt): Pt {
    const { x, y, zoom } = this.state.view;
    return { x: p.x / zoom + x, y: p.y / zoom + y };
  }
  toScreen(p: Pt): Pt {
    const { x, y, zoom } = this.state.view;
    return { x: (p.x - x) * zoom, y: (p.y - y) * zoom };
  }
  visibleRect(): Rect {
    const { x, y, zoom } = this.state.view;
    return { x, y, w: this.viewport.w / zoom, h: this.viewport.h / zoom };
  }

  // ---- documents
  open(doc: BoardDoc) {
    this.past = [];
    this.future = [];
    this.gesture = null;
    this.lastKey = '';
    this.set({
      board: { id: doc.id, name: doc.name, createdAt: doc.createdAt, updatedAt: doc.updatedAt },
      elements: doc.elements, view: doc.view, settings: doc.settings,
      selected: [], editing: null, canUndo: false, canRedo: false, tool: 'select', symbol: null,
    });
  }
  closeBoard() {
    this.past = [];
    this.future = [];
    this.gesture = null;
    this.set({ board: null, elements: [], selected: [], editing: null, canUndo: false, canRedo: false });
  }

  // ---- history
  private push(s: Snapshot) {
    this.past.push(s);
    if (this.past.length > HISTORY_LIMIT) this.past.shift();
    this.future = [];
  }
  /** Replaces the elements as one undoable step. Steps with the same key in quick succession are merged. */
  commit(elements: BoardElement[], selected = this.state.selected, key = '') {
    if (this.gesture) return this.set({ elements, selected });
    if (elements === this.state.elements) return this.set({ selected });
    const now = Date.now();
    if (!key || key !== this.lastKey || now - this.lastTime > 900) this.push({ elements: this.state.elements, selected: this.state.selected });
    this.lastKey = key;
    this.lastTime = now;
    this.set({ elements, selected, canUndo: true, canRedo: false });
  }
  /** Starts a drag: intermediate states are shown but only the end result becomes a step. */
  beginGesture() {
    if (!this.gesture) this.gesture = { elements: this.state.elements, selected: this.state.selected };
  }
  get inGesture() { return !!this.gesture; }
  get gestureBase(): BoardElement[] { return this.gesture?.elements ?? this.state.elements; }
  endGesture() {
    const g = this.gesture;
    this.gesture = null;
    this.lastKey = '';
    if (g && g.elements !== this.state.elements) {
      this.push(g);
      this.set({ canUndo: true, canRedo: false });
    }
  }
  cancelGesture() {
    const g = this.gesture;
    this.gesture = null;
    if (g) this.set({ elements: g.elements, selected: g.selected });
  }
  private travel(from: Snapshot[], to: Snapshot[]) {
    if (this.state.editing) this.finishEdit();
    if (this.gesture) this.endGesture();
    const s = from.pop();
    if (!s) return;
    to.push({ elements: this.state.elements, selected: this.state.selected });
    this.lastKey = '';
    this.set({ elements: s.elements, selected: s.selected, editing: null, canUndo: this.past.length > 0, canRedo: this.future.length > 0 });
  }
  undo() { this.travel(this.past, this.future); }
  redo() { this.travel(this.future, this.past); }

  // ---- text editing
  startEdit(id: string) {
    const e = this.get(id);
    if (!e || e.locked || e.type === 'stroke' || e.type === 'image') return;
    this.beginGesture();
    this.set({ editing: id, selected: [id] });
  }
  setText(id: string, text: string) {
    const e = this.get(id);
    if (e && 'text' in e) this.set({ elements: this.mapped(this.state.elements, new Set([id]), () => fitText({ ...e, text })) });
  }
  finishEdit() {
    const id = this.state.editing;
    if (!id) return;
    const e = this.get(id);
    this.set({ editing: null });
    if (e?.type === 'text' && !e.text.trim()) {
      if (!this.gesture?.elements.some((x) => x.id === id)) return this.cancelGesture();
      this.set({ elements: this.state.elements.filter((x) => x.id !== id), selected: [] });
    }
    this.endGesture();
  }

  // ---- selection
  /** Adds the other members of each element's outermost group. */
  expand(ids: Iterable<string>): string[] {
    const out = new Set(ids);
    const groups = new Set<string>();
    for (const id of out) { const g = this.get(id)?.groups.at(-1); if (g) groups.add(g); }
    if (groups.size) for (const e of this.state.elements) { const g = e.groups.at(-1); if (g && groups.has(g)) out.add(e.id); }
    return [...out];
  }
  select(ids: string[], expand = true) { this.set({ selected: expand ? this.expand(ids) : ids }); }
  selectAll() { this.set({ tool: 'select', selected: this.state.elements.filter((e) => !e.locked).map((e) => e.id) }); }
  selectIn(r: Rect, keep: string[] = []) {
    const ids = this.state.elements.filter((e) => !e.locked && contains(r, boundsOf(e))).map((e) => e.id);
    this.select([...new Set([...keep, ...ids])]);
  }
  setTool(tool: ToolId, symbol: LibraryItem | null = null) {
    this.finishEdit();
    this.set({ tool, symbol, selected: tool === 'select' || tool === 'hand' ? this.state.selected : [], editing: null });
  }
  setStyle<K extends keyof ToolStyles>(k: K, patch: Partial<ToolStyles[K]>) {
    this.set({ styles: { ...this.state.styles, [k]: { ...this.state.styles[k], ...patch } } });
  }

  // ---- editing
  /** Maps the given elements and refreshes attached lines. */
  mapped(els: BoardElement[], ids: Set<string>, fn: (e: BoardElement) => BoardElement): BoardElement[] {
    const changed = new Set<string>();
    const out = els.map((e) => {
      if (!ids.has(e.id)) return e;
      const n = fn(e);
      if (n !== e) changed.add(e.id);
      return n;
    });
    return changed.size ? updateLines(out, changed) : els;
  }
  add(els: BoardElement[], select = true) {
    const all = [...this.state.elements, ...els];
    this.commit(updateLines(all, new Set(els.map((e) => e.id))), select ? els.map((e) => e.id) : this.state.selected);
  }
  private movable(): Set<string> {
    return new Set(this.selection().filter((e) => !e.locked).map((e) => e.id));
  }
  remove(ids = this.movable()) {
    if (!ids.size) return;
    this.commit(updateLines(this.state.elements.filter((e) => !ids.has(e.id)), ids), this.state.selected.filter((i) => !ids.has(i)));
  }
  replace(id: string, el: BoardElement) {
    this.commit(this.mapped(this.state.elements, new Set([id]), () => el));
  }
  applyProps(patch: PropPatch) {
    const keys = Object.keys(patch) as (keyof PropPatch)[];
    const ids = this.movable();
    const next = this.mapped(this.state.elements, ids, (e) => {
      const p: Record<string, unknown> = {};
      for (const k of keys) {
        if (k === 'strokeWidth' && e.type === 'stroke') p.size = patch.strokeWidth;
        else if (k in e && !(k === 'fill' && e.type !== 'shape')) p[k] = patch[k];
      }
      return Object.keys(p).length ? fitText({ ...e, ...p } as BoardElement) : e;
    });
    this.commit(next, this.state.selected, `props:${keys.join()}:${this.state.selected.join()}`);
  }
  nudge(dx: number, dy: number) {
    const ids = this.movable();
    if (ids.size) this.commit(this.moved(this.state.elements, ids, dx, dy), this.state.selected, 'nudge');
  }

  moved(els: BoardElement[], ids: Set<string>, dx: number, dy: number): BoardElement[] {
    if (!dx && !dy) return els;
    const onlyLines = els.every((e) => !ids.has(e.id) || e.type === 'line');
    const end = (v: LineElement['start']) => ({ x: v.x + dx, y: v.y + dy, bind: v.bind && onlyLines && !ids.has(v.bind.id) ? null : v.bind });
    return this.mapped(els, ids, (e) =>
      e.type === 'line' ? { ...e, start: end(e.start), end: end(e.end) } : { ...e, x: e.x + dx, y: e.y + dy });
  }
  rotated(els: BoardElement[], ids: Set<string>, c: Pt, a: number): BoardElement[] {
    if (!a) return els;
    return this.mapped(els, ids, (e) => {
      if (e.type === 'line') return { ...e, start: { ...e.start, ...rotatePt(e.start, c, a) }, end: { ...e.end, ...rotatePt(e.end, c, a) } };
      const m = rotatePt(center(e), c, a);
      let r = (e.rotation + a) % (2 * Math.PI);
      if (r > Math.PI) r -= 2 * Math.PI;
      if (r <= -Math.PI) r += 2 * Math.PI;
      return { ...e, x: m.x - e.w / 2, y: m.y - e.h / 2, rotation: Math.abs(r) < 1e-6 ? 0 : r };
    });
  }
  rotateSelection(a: number) {
    const ids = this.movable();
    const box = contentBounds(this.selection().filter((e) => ids.has(e.id)));
    if (box) this.commit(this.rotated(this.state.elements, ids, center(box), a));
  }
  /** Scales elements from one box to another (multi-selection resize). */
  scaled(els: BoardElement[], ids: Set<string>, from: Rect, to: Rect): BoardElement[] {
    const sx = from.w ? to.w / from.w : 1;
    const sy = from.h ? to.h / from.h : 1;
    const map = (p: Pt) => ({ x: to.x + (p.x - from.x) * sx, y: to.y + (p.y - from.y) * sy });
    return this.mapped(els, ids, (e) => {
      if (e.type === 'line') return { ...e, start: { ...e.start, ...map(e.start) }, end: { ...e.end, ...map(e.end) } };
      const c = map(center(e));
      const quarter = Math.abs(Math.sin(e.rotation)) > 0.707;
      const w = Math.max(1, e.w * (quarter ? sy : sx)), h = Math.max(1, e.h * (quarter ? sx : sy));
      return resizeTo(e, { x: c.x - w / 2, y: c.y - h / 2, w, h }, true);
    });
  }

  // ---- clipboard helpers
  cloned(els: BoardElement[], dx: number, dy: number): BoardElement[] {
    const ids = new Map(els.map((e) => [e.id, newId()]));
    const groups = new Map<string, string>();
    const g = (id: string) => groups.get(id) ?? (groups.set(id, newId()), groups.get(id)!);
    const end = (v: LineElement['start']) => ({ x: v.x + dx, y: v.y + dy, bind: v.bind && ids.has(v.bind.id) ? { ...v.bind, id: ids.get(v.bind.id)! } : null });
    return els.map((e) => {
      const b = { ...e, id: ids.get(e.id)!, groups: e.groups.map(g), locked: false, x: e.x + dx, y: e.y + dy };
      return b.type === 'line' ? { ...b, start: end(b.start), end: end(b.end) } : b;
    });
  }
  duplicate() {
    const sel = this.inOrder();
    if (sel.length) this.add(this.cloned(sel, 20, 20));
  }
  /** Selected elements in drawing order. */
  inOrder(): BoardElement[] {
    const s = new Set(this.state.selected);
    return this.state.elements.filter((e) => s.has(e.id));
  }

  // ---- arrange
  group() {
    const ids = this.movable();
    if (ids.size < 2) return;
    const gid = newId();
    this.commit(this.state.elements.map((e) => (ids.has(e.id) ? { ...e, groups: [...e.groups, gid] } : e)));
  }
  ungroup() {
    const tops = new Set(this.selection().map((e) => e.groups.at(-1)).filter(Boolean));
    if (tops.size) this.commit(this.state.elements.map((e) => (tops.has(e.groups.at(-1)) ? { ...e, groups: e.groups.slice(0, -1) } : e)));
  }
  setLocked(locked: boolean) {
    const ids = new Set(this.state.selected);
    this.commit(this.state.elements.map((e) => (ids.has(e.id) && e.locked !== locked ? { ...e, locked } : e)));
  }
  order(to: 'front' | 'back' | 'forward' | 'backward') {
    const ids = new Set(this.state.selected);
    const all = this.state.elements;
    const sel = all.filter((e) => ids.has(e.id));
    const rest = all.filter((e) => !ids.has(e.id));
    if (!sel.length || !rest.length) return;
    let at = to === 'front' ? rest.length : 0;
    if (to === 'forward' || to === 'backward') {
      const up = to === 'forward';
      const edge = up ? all.lastIndexOf(sel[sel.length - 1]) : all.indexOf(sel[0]);
      const below = all.slice(0, edge).filter((e) => !ids.has(e.id)).length;
      const area = inflate(contentBounds(sel)!, 1);
      // Step over the next element that actually overlaps, so every click is visible.
      const range = up ? rest.slice(below) : rest.slice(0, below).reverse();
      const k = Math.max(0, range.findIndex((e) => intersects(area, boundsOf(e))));
      if (!range.length) at = up ? rest.length : 0;
      else at = up ? below + k + 1 : below - k - 1;
    }
    const next = [...rest.slice(0, at), ...sel, ...rest.slice(at)];
    if (next.some((e, i) => e !== all[i])) this.commit(next);
  }
  /** Groups count as one block; lines attached to shapes follow along instead of being aligned. */
  private blocks(): { ids: string[]; box: Rect }[] {
    const by = new Map<string, BoardElement[]>();
    for (const e of this.selection()) {
      if (e.locked || (e.type === 'line' && (e.start.bind || e.end.bind))) continue;
      const k = e.groups.at(-1) ?? e.id;
      by.set(k, [...(by.get(k) ?? []), e]);
    }
    return [...by.values()].map((l) => ({ ids: l.map((e) => e.id), box: contentBounds(l)! }));
  }
  get blockCount() { return this.blocks().length; }
  private shift(moves: { ids: string[]; dx: number; dy: number }[]) {
    let els = this.state.elements;
    for (const m of moves) els = this.moved(els, new Set(m.ids), m.dx, m.dy);
    this.commit(els);
  }
  align(how: 'left' | 'center' | 'right' | 'top' | 'middle' | 'bottom') {
    const b = this.blocks();
    const all = unionRects(b.map((x) => x.box));
    if (!all || b.length < 2) return;
    this.shift(b.map(({ ids, box }) => ({
      ids,
      dx: how === 'left' ? all.x - box.x : how === 'right' ? all.x + all.w - box.x - box.w : how === 'center' ? all.x + all.w / 2 - box.x - box.w / 2 : 0,
      dy: how === 'top' ? all.y - box.y : how === 'bottom' ? all.y + all.h - box.y - box.h : how === 'middle' ? all.y + all.h / 2 - box.y - box.h / 2 : 0,
    })));
  }
  /** Equal gaps between neighbours, first and last stay put. */
  distribute(dir: 'x' | 'y') {
    const size = dir === 'x' ? 'w' : 'h';
    const b = this.blocks().sort((p, q) => p.box[dir] + p.box[size] / 2 - q.box[dir] - q.box[size] / 2);
    if (b.length < 3) return;
    const first = b[0].box, last = b[b.length - 1].box;
    const gap = (last[dir] + last[size] - first[dir] - b.reduce((s, x) => s + x.box[size], 0)) / (b.length - 1);
    let at = first[dir];
    this.shift(b.map(({ ids, box }) => {
      const d = at - box[dir];
      at += box[size] + gap;
      return { ids, dx: dir === 'x' ? d : 0, dy: dir === 'y' ? d : 0 };
    }));
  }

  // ---- view
  zoomAt(zoom: number, at: Pt = { x: this.viewport.w / 2, y: this.viewport.h / 2 }) {
    const z = clamp(zoom, MIN_ZOOM, MAX_ZOOM);
    const p = this.toBoard(at);
    this.set({ view: { x: p.x - at.x / z, y: p.y - at.y / z, zoom: z } });
  }
  pan(dx: number, dy: number) {
    const v = this.state.view;
    this.set({ view: { ...v, x: v.x + dx / v.zoom, y: v.y + dy / v.zoom } });
  }
  viewFor(r: Rect, max = 2): View {
    const pad = Math.min(90, this.viewport.w * 0.1);
    const zoom = clamp(Math.min((this.viewport.w - 2 * pad) / Math.max(1, r.w), (this.viewport.h - 2 * pad) / Math.max(1, r.h)), MIN_ZOOM, max);
    const c = center(r);
    return { x: c.x - this.viewport.w / 2 / zoom, y: c.y - this.viewport.h / 2 / zoom, zoom };
  }
  private anim = 0;
  /** Glides to a view; jumps if animations are turned off in Windows. */
  animateTo(to: View) {
    cancelAnimationFrame(this.anim);
    const from = this.state.view;
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return this.set({ view: to });
    const t0 = performance.now();
    const cx = (v: View) => ({ x: v.x + this.viewport.w / 2 / v.zoom, y: v.y + this.viewport.h / 2 / v.zoom });
    const a = cx(from), b = cx(to);
    const step = (now: number) => {
      const t = clamp((now - t0) / 220, 0, 1);
      const k = 1 - (1 - t) ** 3;
      const zoom = from.zoom * (to.zoom / from.zoom) ** k;
      const c = { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k };
      this.set({ view: t === 1 ? to : { x: c.x - this.viewport.w / 2 / zoom, y: c.y - this.viewport.h / 2 / zoom, zoom } });
      if (t < 1) this.anim = requestAnimationFrame(step);
    };
    this.anim = requestAnimationFrame(step);
  }
  stopAnimation() { cancelAnimationFrame(this.anim); }
  zoomToFit() {
    const b = contentBounds(this.state.elements, true);
    this.animateTo(b ? this.viewFor(b) : { x: -this.viewport.w / 2, y: -this.viewport.h / 2, zoom: 1 });
  }
  zoomToSelection() {
    const b = contentBounds(this.selection(), true);
    if (b) this.animateTo(this.viewFor(b, 4));
  }
  resetZoom() {
    const v = this.visibleRect();
    const c = center(v);
    this.animateTo({ x: c.x - this.viewport.w / 2, y: c.y - this.viewport.h / 2, zoom: 1 });
  }
}

/** Gives an element a new box. `scaleText` is true for corner drags. */
export function resizeTo(e: BoardElement, box: Rect, scaleText: boolean): BoardElement {
  switch (e.type) {
    case 'stroke': {
      const sx = e.w ? box.w / e.w : 1, sy = e.h ? box.h / e.h : 1;
      return { ...e, ...box, points: e.points.map((v, i) => (i % 3 === 0 ? v * sx : i % 3 === 1 ? v * sy : v)) };
    }
    case 'text':
      if (scaleText) {
        const fontSize = clamp(Math.round(e.fontSize * (box.h / e.h) * 10) / 10, 4, 800);
        const n = fitText({ ...e, fontSize, w: e.autoWidth ? e.w : box.w });
        return { ...n, x: box.x, y: box.y };
      }
      return fitText({ ...e, ...box, h: e.h, autoWidth: false });
    case 'note':
      return fitText({ ...e, ...box });
    case 'line':
      return e;
    default:
      return { ...e, ...box };
  }
}

export const editor = new Editor();

export function useEditor<T>(pick: (s: EditorState) => T): T {
  return useSyncExternalStore(editor.subscribe, () => pick(editor.state));
}
