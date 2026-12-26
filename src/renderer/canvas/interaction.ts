import type { BoardElement, LineElement, NoteElement, ShapeElement, StrokeElement, TextElement } from '../../shared/types';
import { DEFAULT_ROUTING, findBinding } from './connectors';
import { type Editor, resizeTo } from './editor';
import { center, clamp, contentBounds, dist, type Pt, type Rect, rectOf, rotatePt } from './geometry';
import { type Handle, type HandleId, handleCursor, hitHandle, selectionFrame, type SelectionFrame } from './handles';
import { base, DEFAULT_TEXT, eraseInk, fitText, hitTest, pick, strokeFrom } from './model';
import { pressurePath } from './primitives';
import type { InkDraft, Renderer } from './renderer';
import { snapBox, snapPoint, snapTargets } from './snapping';

export interface InteractionHost {
  contextMenu(p: Pt): void;
  wheelMode(): 'pan' | 'zoom';
}

type Drag =
  | { k: 'pan'; at: Pt; button: number; moved: boolean }
  | { k: 'press'; at: Pt; id: string; wasSelected: boolean; shift: boolean }
  | { k: 'marquee'; from: Pt; keep: string[] }
  | { k: 'move'; from: Pt; ids: Set<string>; box: Rect; targets: Rect[] }
  | { k: 'resize'; handle: HandleId; frame: SelectionFrame; from: Pt; ids: Set<string>; targets: Rect[] }
  | { k: 'rotate'; c: Pt; a0: number; start: number; ids: Set<string> }
  | { k: 'ink'; pts: number[]; pressure: boolean; high: boolean; line: boolean; path: Path2D }
  | { k: 'erase'; last: Pt }
  | { k: 'create'; el: ShapeElement | NoteElement; from: Pt; at: Pt; targets: Rect[] }
  | { k: 'line'; id: string; end: 'start' | 'end'; at: Pt; fresh: boolean }
  | { k: 'pinch'; ids: [number, number]; d: number; c: Pt };

const DRAG_SLOP = 4;
const HAND = 'grab';

/** Turns pointer, wheel and touch input into edits. */
export class Interaction {
  private drag: Drag | null = null;
  private pointer = -1;
  private touches = new Map<number, Pt>();
  private penSeen = false;
  private spaceDown = false;
  private suppressMenu = false;
  private lastClick = { t: 0, p: { x: 0, y: 0 } };
  /** Pointer position in the canvas, used as the paste target. */
  cursor: Pt | null = null;
  private off: (() => void)[] = [];

  constructor(private ed: Editor, private r: Renderer, private el: HTMLCanvasElement, private host: InteractionHost) {
    const on = <K extends keyof HTMLElementEventMap>(t: K, f: (e: HTMLElementEventMap[K]) => void, o?: AddEventListenerOptions) => {
      el.addEventListener(t, f as EventListener, o);
      this.off.push(() => el.removeEventListener(t, f as EventListener, o));
    };
    on('pointerdown', this.down);
    // Focus is set by hand; the default would take it away from a text box that was just opened.
    on('mousedown', (e) => e.preventDefault());
    on('pointermove', this.move);
    on('pointerup', this.up);
    on('pointercancel', this.cancelPointer);
    on('pointerleave', () => {
      this.cursor = null;
      if (!this.drag) { this.r.overlay.eraser = null; this.r.overlay.bindTo = null; this.r.request(); }
    });
    on('wheel', this.wheel, { passive: false });
    on('contextmenu', (e) => {
      e.preventDefault();
      if (this.suppressMenu) { this.suppressMenu = false; return; }
      const p = this.pos(e);
      const hit = pick(ed.state.elements, ed.toBoard(p), 6 / ed.state.view.zoom);
      if (hit && !ed.state.selected.includes(hit.id)) ed.select([hit.id]);
      if (!hit) ed.select([]);
      host.contextMenu({ x: e.clientX, y: e.clientY });
    });
    this.off.push(ed.subscribe(() => this.refreshCursor()));
  }
  destroy() { this.off.forEach((f) => f()); }

  get active() { return !!this.drag; }
  setSpace(down: boolean) {
    this.spaceDown = down;
    this.refreshCursor();
  }
  /** Escape during a drag puts everything back. */
  cancel(): boolean {
    if (!this.drag) return false;
    this.drag = null;
    this.ed.cancelGesture();
    this.clearOverlay();
    return true;
  }

  private pos(e: MouseEvent): Pt {
    const b = this.el.getBoundingClientRect();
    return { x: e.clientX - b.left, y: e.clientY - b.top };
  }
  private clearOverlay() {
    Object.assign(this.r.overlay, { ink: null, marquee: null, guides: [], bindTo: null, busy: false });
    this.r.request();
  }
  private get tol() { return 6 / this.ed.state.view.zoom; }
  private targets(ids: Set<string>) { return snapTargets(this.ed.state.elements, this.ed.visibleRect(), ids); }
  private snap(p: Pt, e: MouseEvent, targets: Rect[] = [], use = { x: true, y: true }): Pt {
    if (e.ctrlKey) { this.r.overlay.guides = []; return p; }
    const s = snapPoint(p, use, targets, this.ed.state.settings, this.tol);
    this.r.overlay.guides = s.guides;
    return { x: s.x, y: s.y };
  }

  // ------------------------------------------------------------------ down
  private down = (e: PointerEvent) => {
    const { ed } = this;
    this.el.focus({ preventScroll: true });
    if (ed.state.editing) ed.finishEdit();
    ed.stopAnimation();
    const s = this.pos(e);
    if (e.pointerType === 'pen') this.penSeen = true;
    if (e.pointerType === 'touch') {
      if (this.drag && this.drag.k !== 'pan' && this.drag.k !== 'pinch' && !this.touches.size) return; // palm while the pen is down
      this.touches.set(e.pointerId, s);
      this.el.setPointerCapture(e.pointerId);
      if (this.touches.size === 2) {
        if (this.drag) { this.drag = null; ed.cancelGesture(); this.clearOverlay(); }
        const [a, b] = [...this.touches.entries()];
        this.drag = { k: 'pinch', ids: [a[0], b[0]], d: Math.max(1, dist(a[1], b[1])), c: { x: (a[1].x + b[1].x) / 2, y: (a[1].y + b[1].y) / 2 } };
        return;
      }
      if (this.touches.size > 2) return;
    }
    if (this.drag) return;
    this.pointer = e.pointerId;
    this.el.setPointerCapture(e.pointerId);
    this.suppressMenu = false;

    const penDraws = this.penSeen && e.pointerType === 'touch'; // with a pen around, fingers move the board
    if (e.button === 1 || e.button === 2 || this.spaceDown || ed.state.tool === 'hand' || penDraws) {
      if (e.pointerType === 'pen' && e.button === 2) return;
      e.preventDefault();
      this.drag = { k: 'pan', at: s, button: e.button, moved: false };
      this.refreshCursor();
      return;
    }
    if (e.button !== 0 && e.button !== 5) return;

    const p = ed.toBoard(s);
    const eraserEnd = e.pointerType === 'pen' && (e.button === 5 || (e.buttons & 32) !== 0);
    const tool = eraserEnd ? 'eraser' : ed.state.tool;
    const now = performance.now();
    const dbl = now - this.lastClick.t < 420 && dist(this.lastClick.p, s) < 6;
    this.lastClick = { t: dbl ? 0 : now, p: s };

    switch (tool) {
      case 'select': return dbl ? this.doubleClick(p) : this.downSelect(e, s, p);
      case 'pen':
      case 'highlighter': return this.downInk(e, p, tool === 'highlighter');
      case 'eraser':
        ed.beginGesture();
        this.drag = { k: 'erase', last: p };
        this.r.overlay.eraser = { p: s, r: ed.state.styles.eraser.size / 2 };
        return this.erase(p, p);
      case 'text': return this.placeText(this.snap(p, e));
      case 'note':
      case 'rect':
      case 'ellipse':
      case 'symbol': {
        const at = this.snap(p, e, this.targets(new Set()));
        this.drag = { k: 'create', el: this.newBox(at), from: at, at: s, targets: this.targets(new Set()) };
        this.r.overlay.busy = true;
        return;
      }
      case 'line':
      case 'arrow':
      case 'connector': return this.downLine(e, s, p, tool);
    }
  };

  private downSelect(e: PointerEvent, s: Pt, p: Pt) {
    const { ed } = this;
    const frame = selectionFrame(ed);
    const h = hitHandle(frame, s, e.pointerType === 'touch');
    if (frame && h) {
      const ids = new Set(ed.selection().filter((x) => !x.locked).map((x) => x.id));
      if (h === 'start' || h === 'end') {
        ed.beginGesture();
        this.drag = { k: 'line', id: frame.single!.id, end: h, at: s, fresh: false };
      } else if (h.startsWith('link')) return this.startLink(frame.single!, Number(h[4]), s, p);
      else if (h === 'rotate') {
        const c = center(frame.box);
        ed.beginGesture();
        this.drag = { k: 'rotate', c, a0: Math.atan2(p.y - c.y, p.x - c.x), start: frame.rotation, ids };
      } else {
        ed.beginGesture();
        this.drag = { k: 'resize', handle: h, frame, from: p, ids, targets: this.targets(ids) };
      }
      this.r.overlay.busy = true;
      return;
    }
    const hit = pick(ed.state.elements, p, this.tol);
    if (hit && !hit.locked) {
      const was = ed.state.selected.includes(hit.id);
      if (e.shiftKey) {
        const group = ed.expand([hit.id]);
        ed.select(was ? ed.state.selected.filter((i) => !group.includes(i)) : [...ed.state.selected, ...group], false);
        if (was) return;
      } else if (!was) ed.select([hit.id]);
      this.drag = { k: 'press', at: s, id: hit.id, wasSelected: was, shift: e.shiftKey };
      return;
    }
    // Locked objects behave like the background until they are clicked without dragging.
    this.drag = { k: 'marquee', from: p, keep: e.shiftKey ? ed.state.selected : [] };
    if (!e.shiftKey) ed.select(hit ? [hit.id] : []);
  }

  private doubleClick(p: Pt) {
    const { ed } = this;
    const hit = pick(ed.state.elements, p, this.tol);
    if (!hit) return this.placeText(p);
    if (hit.locked) return ed.select([hit.id]);
    if (hit.groups.length && ed.state.selected.length > 1) return ed.select([hit.id], false);
    ed.startEdit(hit.id);
  }

  private placeText(p: Pt) {
    const { ed } = this;
    const st = ed.state.styles.text;
    const el = fitText<TextElement>({ ...base(p.x, p.y - st.fontSize * 0.68, 1, 1), ...DEFAULT_TEXT, ...st, type: 'text', autoWidth: true });
    ed.beginGesture();
    ed.set({ tool: 'select', elements: [...ed.state.elements, el] });
    ed.startEdit(el.id);
  }

  private newBox(at: Pt): ShapeElement | NoteElement {
    const { tool, symbol, styles } = this.ed.state;
    if (tool === 'note') {
      return { ...base(at.x, at.y, 0, 0), ...DEFAULT_TEXT, type: 'note', noteColor: styles.note.noteColor, fontSize: styles.note.fontSize };
    }
    return this.shapeFor(at, tool === 'symbol' && symbol ? symbol.shape : tool === 'ellipse' ? 'ellipse' : 'rect', symbol?.text);
  }
  private shapeFor(at: Pt, shape: string, text = ''): ShapeElement {
    const { shape: st, text: t } = this.ed.state.styles;
    return { ...base(at.x, at.y, 0, 0), ...DEFAULT_TEXT, fontFamily: t.fontFamily, fontSize: 18, ...st, type: 'shape', shape, text };
  }
  private defaultSize(): { w: number; h: number } {
    const { tool, symbol } = this.ed.state;
    if (tool === 'symbol' && symbol) return { w: symbol.w, h: symbol.h };
    return tool === 'note' ? { w: 200, h: 200 } : tool === 'ellipse' ? { w: 120, h: 120 } : { w: 160, h: 100 };
  }
  /** Places the current symbol centred at a screen point (drag and drop from the library). */
  dropSymbol(s: Pt) {
    const p = this.ed.toBoard(s);
    this.finishCreate(this.newBox(p), p, null);
  }
  private finishCreate(el: ShapeElement | NoteElement, at: Pt, box: Rect | null) {
    const d = this.defaultSize();
    let b = box ?? { x: at.x - d.w / 2, y: at.y - d.h / 2, ...d };
    const g = this.ed.state.settings;
    if (!box && g.snapToGrid) b = { ...b, x: Math.round(b.x / g.gridSize) * g.gridSize, y: Math.round(b.y / g.gridSize) * g.gridSize };
    const done = { ...el, ...b };
    this.ed.set({ tool: 'select', symbol: null });
    this.ed.add([done]);
    if (done.type === 'note') this.ed.startEdit(done.id);
  }

  private startLink(from: BoardElement, side: number, s: Pt, p: Pt) {
    const { ed } = this;
    const st = ed.state.styles.line;
    const line: LineElement = {
      ...base(p.x, p.y, 0, 0), ...DEFAULT_TEXT, fontSize: 16, type: 'line', routing: 'elbow', path: [], headStart: 'none', headEnd: 'triangle', ...st,
      start: { x: p.x, y: p.y, bind: { id: from.id, port: this.nearestPort(from, side) } }, end: { x: p.x, y: p.y, bind: null },
    };
    this.addLine(line, s);
  }
  /** Translates a side of the box (top, right, bottom, left) into the closest port of the shape. */
  private nearestPort(el: BoardElement, side: number): number {
    const c = findBinding(rotatePt({ x: el.x + [0.5, 1, 0.5, 0][side] * el.w, y: el.y + [0, 0.5, 1, 0.5][side] * el.h }, center(el), el.rotation), [el], Math.max(el.w, el.h) * 0.45, new Set());
    return c?.bind.port ?? -1;
  }
  private downLine(e: PointerEvent, s: Pt, p: Pt, tool: 'line' | 'arrow' | 'connector') {
    const { ed } = this;
    const b = e.ctrlKey ? null : findBinding(p, ed.state.elements, 10 / ed.state.view.zoom, new Set());
    const at = b ? p : this.snap(p, e);
    const line: LineElement = {
      ...base(at.x, at.y, 0, 0), ...DEFAULT_TEXT, fontSize: 16, type: 'line', routing: DEFAULT_ROUTING[tool], path: [],
      headStart: 'none', headEnd: tool === 'line' ? 'none' : 'triangle', ...ed.state.styles.line,
      start: { ...at, bind: b?.bind ?? null }, end: { ...at, bind: null },
    };
    this.addLine(line, s);
  }
  private addLine(line: LineElement, s: Pt) {
    const { ed } = this;
    ed.beginGesture();
    ed.set({ elements: ed.mapped([...ed.state.elements, line], new Set([line.id]), (x) => ({ ...x })) });
    this.drag = { k: 'line', id: line.id, end: 'end', at: s, fresh: true };
    this.r.overlay.busy = true;
  }

  private downInk(e: PointerEvent, p: Pt, high: boolean) {
    const pressure = e.pointerType === 'pen' && !high;
    this.drag = { k: 'ink', pts: [p.x, p.y, e.pressure || 0.5], pressure, high, line: false, path: new Path2D() };
    this.drag.path.moveTo(p.x, p.y);
    this.showInk();
  }

  // ------------------------------------------------------------------ move
  private move = (e: PointerEvent): void => {
    const { ed, r } = this;
    const s = this.pos(e);
    if (e.pointerType !== 'touch') this.cursor = s;
    if (this.touches.has(e.pointerId)) this.touches.set(e.pointerId, s);
    const d = this.drag;
    if (d?.k === 'pinch') {
      const a = this.touches.get(d.ids[0]), b = this.touches.get(d.ids[1]);
      if (!a || !b) return;
      const c = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      const n = Math.max(1, dist(a, b));
      ed.pan(d.c.x - c.x, d.c.y - c.y);
      ed.zoomAt((ed.state.view.zoom * n) / d.d, c);
      d.d = n;
      d.c = c;
      return;
    }
    if (d && e.pointerId !== this.pointer) return;
    if (ed.state.tool === 'eraser' && e.pointerType !== 'touch') {
      r.overlay.eraser = { p: s, r: ed.state.styles.eraser.size / 2 };
      r.request();
    }
    if (!d) return this.hover(e, s);
    const p = ed.toBoard(s);

    switch (d.k) {
      case 'pan':
        if (!d.moved && dist(s, d.at) < 3) return;
        d.moved = true;
        ed.pan(d.at.x - s.x, d.at.y - s.y);
        d.at = s;
        return;
      case 'press': {
        if (dist(s, d.at) < DRAG_SLOP) return;
        if (e.altKey) ed.add(ed.cloned(ed.inOrder(), 0, 0));
        const ids = new Set(ed.selection().filter((x) => !x.locked).map((x) => x.id));
        const box = contentBounds(ed.selection().filter((x) => ids.has(x.id)));
        if (!box) return;
        ed.beginGesture();
        this.drag = { k: 'move', from: ed.toBoard(d.at), ids, box, targets: this.targets(ids) };
        r.overlay.busy = true;
        return this.move(e);
      }
      case 'marquee':
        r.overlay.marquee = rectOf(d.from, p);
        ed.selectIn(r.overlay.marquee, d.keep);
        r.request();
        return;
      case 'move': {
        let dx = p.x - d.from.x, dy = p.y - d.from.y;
        if (e.shiftKey) { if (Math.abs(dx) > Math.abs(dy)) dy = 0; else dx = 0; }
        r.overlay.guides = [];
        if (!e.ctrlKey) {
          const n = snapBox({ ...d.box, x: d.box.x + dx, y: d.box.y + dy }, d.targets, ed.state.settings, this.tol);
          if (!(e.shiftKey && dx === 0)) dx += n.dx;
          if (!(e.shiftKey && dy === 0)) dy += n.dy;
          r.overlay.guides = n.guides;
        }
        ed.set({ elements: ed.moved(ed.gestureBase, d.ids, dx, dy) });
        return;
      }
      case 'resize': return this.resize(d, p, e);
      case 'rotate': {
        let a = Math.atan2(p.y - d.c.y, p.x - d.c.x) - d.a0;
        const step = Math.PI / 12;
        const total = d.start + a;
        const near = Math.round(total / step) * step;
        // 15° steps with Shift, otherwise a light pull towards the right angles.
        if (e.shiftKey) a = near - d.start;
        else {
          const q = Math.round(total / (Math.PI / 2)) * (Math.PI / 2);
          if (Math.abs(total - q) < 0.045) a = q - d.start;
        }
        ed.set({ elements: ed.rotated(ed.gestureBase, d.ids, d.c, a) });
        return;
      }
      case 'ink': return this.moveInk(d, e);
      case 'erase': {
        for (const q of e.getCoalescedEvents?.() ?? [e]) {
          const n = ed.toBoard(this.pos(q));
          this.erase(d.last, n);
          d.last = n;
        }
        return;
      }
      case 'create': {
        if (dist(s, d.at) < DRAG_SLOP) return;
        const box = this.createBox(d, p, e);
        const el = { ...d.el, ...box };
        ed.beginGesture();
        ed.set({ elements: [...ed.gestureBase, el] });
        return;
      }
      case 'line': return this.moveLine(d, p, e);
    }
  };

  private createBox(d: Extract<Drag, { k: 'create' }>, p: Pt, e: MouseEvent): Rect {
    const q = this.snap(p, e, d.targets);
    if (e.shiftKey) {
      const def = this.defaultSize();
      const ratio = this.ed.state.tool === 'symbol' ? def.h / def.w : 1;
      const w = Math.max(Math.abs(q.x - d.from.x), Math.abs(q.y - d.from.y) / ratio);
      q.x = d.from.x + w * (Math.sign(q.x - d.from.x) || 1);
      q.y = d.from.y + w * ratio * (Math.sign(q.y - d.from.y) || 1);
    }
    const b = rectOf(d.from, q);
    return { ...b, w: Math.max(2, b.w), h: Math.max(2, b.h) };
  }

  private resize(d: Extract<Drag, { k: 'resize' }>, p: Pt, e: MouseEvent) {
    const { ed } = this;
    const { box, rotation, single } = d.frame;
    const h = d.handle;
    const left = h.includes('w'), right = h.includes('e'), top = h.startsWith('n'), bottom = h.startsWith('s');
    const cornerDrag = (left || right) && (top || bottom);
    const q = rotation ? p : this.snap(p, e, d.targets, { x: left || right, y: top || bottom });
    const c = center(box);
    const l = rotatePt(q, c, -rotation);
    const MIN = 4;
    let x0 = box.x, y0 = box.y, x1 = box.x + box.w, y1 = box.y + box.h;
    if (left) x0 = Math.min(l.x, x1 - MIN);
    if (right) x1 = Math.max(l.x, x0 + MIN);
    if (top) y0 = Math.min(l.y, y1 - MIN);
    if (bottom) y1 = Math.max(l.y, y0 + MIN);
    const keepByDefault = !single || single.type === 'image' || single.type === 'text' || single.type === 'stroke';
    if (cornerDrag && box.w > 0 && box.h > 0 && keepByDefault !== e.shiftKey) {
      this.r.overlay.guides = [];
      const k = Math.max((x1 - x0) / box.w, (y1 - y0) / box.h);
      if (left) x0 = x1 - box.w * k; else x1 = x0 + box.w * k;
      if (top) y0 = y1 - box.h * k; else y1 = y0 + box.h * k;
    }
    const to: Rect = { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
    const src = ed.gestureBase;
    if (!single) return ed.set({ elements: ed.scaled(src, d.ids, box, to) });
    const from = src.find((x) => x.id === single.id)!;
    let n = resizeTo(from, to, cornerDrag);
    // Text and notes may choose their own height, so anchor the opposite corner, also when rotated.
    const ax = left ? 1 : 0, ay = top ? 1 : 0;
    const want = rotatePt({ x: box.x + ax * box.w, y: box.y + ay * box.h }, c, rotation);
    const got = rotatePt({ x: n.x + ax * n.w, y: n.y + ay * n.h }, center(n), rotation);
    n = { ...n, x: n.x + want.x - got.x, y: n.y + want.y - got.y };
    ed.set({ elements: ed.mapped(src, d.ids, () => n) });
  }

  private moveLine(d: Extract<Drag, { k: 'line' }>, p: Pt, e: MouseEvent) {
    const { ed, r } = this;
    const line = ed.get(d.id) as LineElement;
    const other = d.end === 'end' ? line.start : line.end;
    // An end cannot attach to the shape the other end is already on.
    const b = e.ctrlKey ? null : findBinding(p, ed.state.elements, 10 / ed.state.view.zoom, new Set(other.bind ? [d.id, other.bind.id] : [d.id]));
    r.overlay.guides = [];
    r.overlay.bindTo = b && { el: b.el, port: b.bind.port };
    let q = p;
    if (!b) {
      if (e.shiftKey) {
        const a = Math.round(Math.atan2(p.y - other.y, p.x - other.x) / (Math.PI / 12)) * (Math.PI / 12);
        const l = Math.hypot(p.x - other.x, p.y - other.y);
        q = { x: other.x + Math.cos(a) * l, y: other.y + Math.sin(a) * l };
      } else q = this.snap(p, e, this.targets(new Set([d.id])));
    }
    ed.set({ elements: ed.mapped(ed.state.elements, new Set([d.id]), () => ({ ...line, [d.end]: { ...q, bind: b?.bind ?? null } })) });
  }

  private moveInk(d: Extract<Drag, { k: 'ink' }>, e: PointerEvent) {
    const { ed } = this;
    const z = ed.state.view.zoom;
    const n = d.pts;
    d.line = e.shiftKey;
    if (d.line) {
      const p = ed.toBoard(this.pos(e));
      const a = Math.round(Math.atan2(p.y - n[1], p.x - n[0]) / (Math.PI / 12)) * (Math.PI / 12);
      const l = Math.hypot(p.x - n[0], p.y - n[1]);
      d.pts = [n[0], n[1], 0.5, n[0] + Math.cos(a) * l, n[1] + Math.sin(a) * l, 0.5];
      d.path = new Path2D();
      d.path.moveTo(d.pts[0], d.pts[1]);
      d.path.lineTo(d.pts[3], d.pts[4]);
      return this.showInk();
    }
    const events = e.getCoalescedEvents?.() ?? [];
    for (const q of events.length ? events : [e]) {
      const p = ed.toBoard(this.pos(q));
      const i = n.length - 3;
      // Light smoothing removes mouse jitter without visible lag.
      const k = d.pressure ? 0.75 : 0.6;
      const x = n[i] + (p.x - n[i]) * k, y = n[i + 1] + (p.y - n[i + 1]) * k;
      if (Math.hypot(x - n[i], y - n[i + 1]) < 1.1 / z) continue;
      if (i > 0) d.path.quadraticCurveTo(n[i], n[i + 1], (n[i] + x) / 2, (n[i + 1] + y) / 2);
      else d.path.lineTo((n[i] + x) / 2, (n[i + 1] + y) / 2);
      n.push(x, y, q.pressure || 0.5);
    }
    this.showInk();
  }
  private inkStyle(high: boolean) {
    const { pen, highlighter } = this.ed.state.styles;
    return high ? highlighter : { ...pen, opacity: 1 };
  }
  private showInk() {
    const d = this.drag;
    if (d?.k !== 'ink') return;
    const st = this.inkStyle(d.high);
    const ink: InkDraft = { path: d.path, fill: false, color: st.color, width: st.size, opacity: st.opacity };
    if (d.pressure && !d.line) {
      ink.path = new Path2D(pressurePath(d.pts, st.size, false));
      ink.fill = d.pts.length > 6;
    } else if (d.pts.length === 3) {
      ink.path = new Path2D(d.path);
      ink.path.lineTo(d.pts[0] + 0.01, d.pts[1]);
    }
    this.r.overlay.ink = ink;
    this.r.request();
  }

  private erase(a: Pt, b: Pt) {
    const { ed } = this;
    const { size, mode } = ed.state.styles.eraser;
    const radius = size / 2 / ed.state.view.zoom;
    if (mode === 'ink') {
      let out: BoardElement[] | null = null;
      const area = rectOf(a, b);
      ed.state.elements.forEach((e, i) => {
        const near = e.type === 'stroke' && !e.locked && e.x - radius - e.size <= area.x + area.w && e.x + e.w + radius + e.size >= area.x &&
          (e.rotation !== 0 || (e.y - radius - e.size <= area.y + area.h && e.y + e.h + radius + e.size >= area.y));
        const parts = near ? eraseInk(e as StrokeElement, a, b, radius) : null;
        if (parts && !out) out = ed.state.elements.slice(0, i);
        if (out) out.push(...(parts ?? [e]));
      });
      if (out) ed.set({ elements: out, selected: [] });
      return;
    }
    const gone = new Set<string>();
    const steps = Math.max(1, Math.ceil(dist(a, b) / Math.max(1, radius)));
    for (let i = 0; i <= steps; i++) {
      const p = { x: a.x + ((b.x - a.x) * i) / steps, y: a.y + ((b.y - a.y) * i) / steps };
      for (const e of ed.state.elements) {
        // Notes and images are only removed on purpose, with Delete.
        if (e.locked || e.type === 'image' || e.type === 'note' || gone.has(e.id)) continue;
        if (hitTest(e, p, radius) === 'body') gone.add(e.id);
      }
    }
    if (gone.size) ed.remove(gone);
  }

  private hover(e: PointerEvent, s: Pt) {
    const { ed, r } = this;
    const t = ed.state.tool;
    if (t === 'line' || t === 'arrow' || t === 'connector') {
      const b = e.ctrlKey ? null : findBinding(ed.toBoard(s), ed.state.elements, 10 / ed.state.view.zoom, new Set());
      r.overlay.bindTo = b && { el: b.el, port: b.bind.port };
      r.request();
    } else if (r.overlay.bindTo) {
      r.overlay.bindTo = null;
      r.request();
    }
    this.refreshCursor(s);
  }

  // ------------------------------------------------------------------ up
  private up = (e: PointerEvent) => {
    const { ed, r } = this;
    this.touches.delete(e.pointerId);
    const d = this.drag;
    if (!d) return;
    if (d.k === 'pinch') {
      if (!this.touches.size) this.drag = null;
      return;
    }
    if (e.pointerId !== this.pointer) return;
    const s = this.pos(e);
    const p = ed.toBoard(s);
    this.drag = null;
    // A drag is not the first half of a double click.
    if (dist(s, this.lastClick.p) >= DRAG_SLOP) this.lastClick.t = 0;
    switch (d.k) {
      case 'pan':
        this.suppressMenu = d.button === 2 && d.moved;
        break;
      case 'press':
        // A plain click on one member of a larger selection narrows it down.
        if (d.wasSelected && !d.shift) ed.select([d.id]);
        break;
      case 'ink': {
        const st = this.inkStyle(d.high);
        const el: StrokeElement = { ...base(0, 0, 0, 0), ...strokeFrom(d.pts), type: 'stroke', color: st.color, size: st.size, opacity: st.opacity, highlighter: d.high, pressure: d.pressure && !d.line };
        ed.add([el], false);
        break;
      }
      case 'create': {
        ed.cancelGesture();
        this.finishCreate(d.el, d.from, dist(s, d.at) < DRAG_SLOP ? null : this.createBox(d, p, e));
        break;
      }
      case 'line':
        if (d.fresh && dist(s, d.at) < DRAG_SLOP) ed.cancelGesture();
        else {
          ed.endGesture();
          ed.set({ tool: 'select', selected: [d.id] });
        }
        break;
      default:
        ed.endGesture();
    }
    if (e.pointerType === 'pen' || e.pointerType === 'touch') r.overlay.eraser = null;
    this.clearOverlay();
    this.refreshCursor(s);
  };

  private cancelPointer = (e: PointerEvent) => {
    this.touches.delete(e.pointerId);
    if (this.drag && (e.pointerId === this.pointer || this.drag.k === 'pinch')) {
      const ink = this.drag.k === 'ink' && this.drag.pts.length > 30;
      if (ink) return this.up(e); // keep a stroke that was interrupted by the system
      this.cancel();
    }
  };

  private wheel = (e: WheelEvent) => {
    e.preventDefault();
    const { ed } = this;
    if (ed.state.editing) return;
    ed.stopAnimation();
    const unit = e.deltaMode === 1 ? 32 : e.deltaMode === 2 ? this.ed.viewport.h : 1;
    const dx = e.deltaX * unit, dy = e.deltaY * unit;
    const s = this.pos(e);
    if (e.ctrlKey || (this.host.wheelMode() === 'zoom' && !e.shiftKey && !dx)) {
      ed.zoomAt(ed.state.view.zoom * Math.exp(-clamp(dy, -22, 22) * 0.01), s);
    } else if (e.shiftKey && !dx) ed.pan(dy, 0);
    else ed.pan(dx, dy);
    if (this.drag && this.drag.k !== 'pan') this.r.request();
  };

  // ------------------------------------------------------------------ cursor
  private shown = '';
  private refreshCursor(s: Pt | null = this.cursor) {
    let c = 'default';
    const { ed } = this;
    const t = ed.state.tool;
    if (this.drag?.k === 'pan') c = 'grabbing';
    else if (this.spaceDown || t === 'hand') c = HAND;
    else if (t === 'eraser') c = 'none';
    else if (t === 'text') c = 'text';
    else if (t !== 'select') c = 'crosshair';
    else if (this.drag?.k === 'move') c = 'move';
    else if (this.drag?.k === 'rotate') c = 'grabbing';
    else if (this.drag) return;
    else if (s) {
      const f = selectionFrame(ed);
      const h: Handle['id'] | null = hitHandle(f, s, false);
      if (h) c = handleCursor(h, f!.rotation);
      else {
        const hit = pick(ed.state.elements, ed.toBoard(s), this.tol);
        c = hit && !hit.locked ? 'move' : 'default';
      }
    }
    if (c !== this.shown) this.el.style.cursor = this.shown = c;
    if (t !== 'eraser' && this.r.overlay.eraser && !this.drag) { this.r.overlay.eraser = null; this.r.request(); }
  }
}

