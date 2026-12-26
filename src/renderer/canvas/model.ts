import type {
  ArrowHead, BoardDoc, BoardElement, BoardSettings, DashStyle, FontFamily, LineEnd, TextAlign, TextProps,
} from '../../shared/types';
import { isHex, NOTE_COLORS } from './colors';
import { lineMiddle, linePolyline, outlineOf, resolveLine } from './connectors';
import { boundsOf, center, distToSegment, inflate, inPolygon, inRect, type Pt, rotatePt } from './geometry';
import { NOTE_PAD } from './primitives';
import { SHAPES } from './shapes';
import { FONTS, layoutText } from './text';

export const newId = () => crypto.randomUUID().slice(0, 13);

export const DEFAULT_TEXT: TextProps = {
  text: '', fontSize: 20, fontFamily: 'sans', bold: false, italic: false, align: 'auto', textColor: 'ink',
};
export const DEFAULT_SETTINGS: BoardSettings = { grid: 'dots', gridSize: 20, snapToGrid: false, guides: true };
export const base = (x: number, y: number, w: number, h: number) => ({
  id: newId(), x, y, w, h, rotation: 0, opacity: 1, locked: false, groups: [] as string[],
});

/** Text boxes hug their text; notes grow so that nothing is cut off. */
export function fitText<T extends BoardElement>(el: T): T {
  if (el.type === 'text') {
    const l = layoutText(el, el.autoWidth ? null : el.w);
    const w = el.autoWidth ? Math.max(l.width + 1, el.fontSize * 0.4) : el.w;
    if (Math.abs(w - el.w) < 0.01 && Math.abs(l.height - el.h) < 0.01) return el;
    // Keep the aligned edge in place while the width changes.
    const a = el.align === 'auto' ? (l.lines[0]?.rtl ? 'right' : 'left') : el.align;
    const dx = a === 'left' ? 0 : a === 'right' ? el.w - w : (el.w - w) / 2;
    const c0 = rotatePt({ x: el.x + dx, y: el.y }, center(el), el.rotation);
    const n = { ...el, x: el.x + dx, w, h: l.height };
    const c1 = rotatePt({ x: n.x, y: n.y }, center(n), n.rotation);
    return { ...n, x: n.x + c0.x - c1.x, y: n.y + c0.y - c1.y };
  }
  if (el.type === 'note' && el.text) {
    const need = layoutText(el, el.w - 2 * NOTE_PAD).height + 2 * NOTE_PAD;
    if (need > el.h) return { ...el, h: need };
  }
  return el;
}

/** 'body' hits win over 'inside' hits (the empty middle of an unfilled shape). */
export function hitTest(el: BoardElement, p: Pt, tol: number): 'body' | 'inside' | null {
  if (!inRect(p, inflate(boundsOf(el), tol + ('strokeWidth' in el ? el.strokeWidth : el.type === 'stroke' ? el.size / 2 : 0) + 2))) {
    if (!(el.type === 'line' && el.text)) return null;
  }
  switch (el.type) {
    case 'stroke': {
      const q = rotatePt(p, center(el), -el.rotation);
      const s = el.points;
      const r = el.size / 2 + tol;
      const x = q.x - el.x, y = q.y - el.y;
      if (s.length === 3) return Math.hypot(s[0] - x, s[1] - y) <= r ? 'body' : null;
      for (let i = 3; i < s.length; i += 3) {
        if (distToSegment({ x, y }, { x: s[i - 3], y: s[i - 2] }, { x: s[i], y: s[i + 1] }) <= r) return 'body';
      }
      return null;
    }
    case 'line': {
      const pts = linePolyline(el);
      for (let i = 1; i < pts.length; i++) if (distToSegment(p, pts[i - 1], pts[i]) <= tol + el.strokeWidth / 2 + 2) return 'body';
      if (el.text) {
        const l = layoutText(el, 180);
        const m = lineMiddle(el);
        if (Math.abs(p.x - m.x) < l.width / 2 + 5 && Math.abs(p.y - m.y) < l.height / 2) return 'body';
      }
      return null;
    }
    case 'shape': {
      const o = outlineOf(el);
      if (inPolygon(p, o)) {
        if (el.fill !== 'none' || SHAPES[el.shape]?.symbol) return 'body';
      }
      for (let i = 0; i < o.length; i++) if (distToSegment(p, o[i], o[(i + 1) % o.length]) <= tol + el.strokeWidth / 2) return 'body';
      if (el.text) {
        const q = rotatePt(p, center(el), -el.rotation);
        const l = layoutText(el, el.w);
        const c = center(el);
        if (Math.abs(q.x - c.x) < l.width / 2 && Math.abs(q.y - c.y) < l.height / 2) return 'body';
      }
      return inPolygon(p, o) ? 'inside' : null;
    }
    default:
      return inRect(rotatePt(p, center(el), -el.rotation), inflate(el, tol * 0.5)) ? 'body' : null;
  }
}

/** Topmost element at a point; the smallest unfilled shape wins if nothing solid was hit. */
export function pick(els: readonly BoardElement[], p: Pt, tol: number): BoardElement | null {
  let weak: BoardElement | null = null;
  for (let i = els.length - 1; i >= 0; i--) {
    const h = hitTest(els[i], p, tol);
    if (h === 'body') return weak && weak.w * weak.h < els[i].w * els[i].h ? weak : els[i];
    if (h && (!weak || els[i].w * els[i].h < weak.w * weak.h)) weak = els[i];
  }
  return weak;
}

/** Removes the part of an ink stroke under a round eraser moving from a to b. Returns the remaining pieces. */
export function eraseInk(el: Extract<BoardElement, { type: 'stroke' }>, a: Pt, b: Pt, radius: number): BoardElement[] | null {
  const c = center(el);
  const la = rotatePt(a, c, -el.rotation), lb = rotatePt(b, c, -el.rotation);
  const p0 = { x: la.x - el.x, y: la.y - el.y }, p1 = { x: lb.x - el.x, y: lb.y - el.y };
  const r = radius + el.size / 2;
  const gone = (x: number, y: number) => distToSegment({ x, y }, p0, p1) < r;
  const s = el.points;
  const runs: number[][] = [];
  let run: number[] = [];
  let hit = false;
  const visit = (x: number, y: number, pr: number, sample: boolean) => {
    if (gone(x, y)) {
      hit = true;
      if (run.length) runs.push(run);
      run = [];
    } else if (sample || !run.length) run.push(x, y, pr);
  };
  visit(s[0], s[1], s[2], true);
  for (let i = 3; i < s.length; i += 3) {
    const dx = s[i] - s[i - 3], dy = s[i + 1] - s[i - 2];
    // Subdivide long segments so the cut follows the eraser instead of the samples.
    const near = distToSegment(p0, { x: s[i - 3], y: s[i - 2] }, { x: s[i], y: s[i + 1] }) < r + Math.hypot(p1.x - p0.x, p1.y - p0.y);
    const steps = near ? Math.max(1, Math.ceil(Math.hypot(dx, dy) / Math.max(0.5, r / 4))) : 1;
    for (let k = 1; k <= steps; k++) {
      const t = k / steps;
      const x = s[i - 3] + dx * t, y = s[i - 2] + dy * t;
      if (gone(x, y) && run.length && k > 1) {
        const u = (k - 1) / steps;
        run.push(s[i - 3] + dx * u, s[i - 2] + dy * u, s[i - 1] + (s[i + 2] - s[i - 1]) * u);
      }
      visit(x, y, s[i - 1] + (s[i + 2] - s[i - 1]) * t, k === steps);
    }
  }
  if (!hit) return null;
  if (run.length) runs.push(run);
  return runs
    .filter((q) => q.length >= 6)
    .map((q) => {
      const n = strokeFrom(q.map((v, i) => (i % 3 === 0 ? v + el.x : i % 3 === 1 ? v + el.y : v)));
      const piece = { ...el, ...n, id: newId() };
      // The new box has another centre; shift it so rotated ink stays where it was.
      const want = rotatePt(center(piece), c, el.rotation);
      return { ...piece, x: want.x - piece.w / 2, y: want.y - piece.h / 2 };
    });
}

/** Box and relative points from absolute samples. */
export function strokeFrom(abs: number[]): { x: number; y: number; w: number; h: number; points: number[] } {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let i = 0; i < abs.length; i += 3) {
    x0 = Math.min(x0, abs[i]); x1 = Math.max(x1, abs[i]);
    y0 = Math.min(y0, abs[i + 1]); y1 = Math.max(y1, abs[i + 1]);
  }
  const r = (v: number) => Math.round(v * 100) / 100;
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0, points: abs.map((v, i) => r(i % 3 === 0 ? v - x0 : i % 3 === 1 ? v - y0 : v)) };
}

// ---------------------------------------------------------------- validation

const num = (v: unknown, d: number, lo = -1e9, hi = 1e9) =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d;
const oneOf = <T extends string>(v: unknown, list: readonly T[], d: T): T => (list.includes(v as T) ? (v as T) : d);
const color = (v: unknown, d: string, extra: string[] = []) => (v === 'ink' || isHex(v) || extra.includes(v as string) ? (v as string) : d);

function textProps(e: Record<string, unknown>): TextProps {
  return {
    text: typeof e.text === 'string' ? e.text : '',
    fontSize: num(e.fontSize, 20, 4, 800),
    fontFamily: oneOf(e.fontFamily, Object.keys(FONTS) as FontFamily[], 'sans'),
    bold: e.bold === true,
    italic: e.italic === true,
    align: oneOf<TextAlign>(e.align, ['auto', 'left', 'center', 'right'], 'auto'),
    textColor: color(e.textColor, 'ink'),
  };
}
const DASH: DashStyle[] = ['solid', 'dashed', 'dotted'];
const HEADS: ArrowHead[] = ['none', 'arrow', 'triangle', 'dot'];

/** Checks one stored element. Returns null when it cannot be used. */
export function cleanElement(raw: unknown): BoardElement | null {
  if (!raw || typeof raw !== 'object') return null;
  const e = raw as Record<string, any>;
  if (typeof e.id !== 'string' || !e.id) return null;
  if (![e.x, e.y, e.w, e.h].every((v) => typeof v === 'number' && Number.isFinite(v))) return null;
  const b = {
    id: e.id,
    x: num(e.x, 0), y: num(e.y, 0), w: num(e.w, 1, 0), h: num(e.h, 1, 0),
    rotation: num(e.rotation, 0), opacity: num(e.opacity, 1, 0.05, 1),
    locked: e.locked === true,
    groups: Array.isArray(e.groups) ? e.groups.filter((g: unknown) => typeof g === 'string') : [],
  };
  switch (e.type) {
    case 'stroke':
      if (!Array.isArray(e.points) || e.points.length < 3 || e.points.length % 3 || !e.points.every(Number.isFinite)) return null;
      return { ...b, type: 'stroke', points: e.points, color: color(e.color, 'ink'), size: num(e.size, 3, 0.2, 400), highlighter: e.highlighter === true, pressure: e.pressure === true };
    case 'shape':
      return { ...b, ...textProps(e), type: 'shape', shape: typeof e.shape === 'string' && Object.hasOwn(SHAPES, e.shape) ? e.shape : 'rect', color: color(e.color, 'ink'), fill: color(e.fill, 'none', ['none', 'paper']), strokeWidth: num(e.strokeWidth, 2, 0, 100), dash: oneOf(e.dash, DASH, 'solid') };
    case 'text':
      return { ...b, ...textProps(e), type: 'text', autoWidth: e.autoWidth !== false };
    case 'note':
      return { ...b, ...textProps(e), type: 'note', noteColor: isHex(e.noteColor) ? e.noteColor : NOTE_COLORS[0][0] };
    case 'image':
      return typeof e.assetId === 'string' ? { ...b, type: 'image', assetId: e.assetId } : null;
    case 'line': {
      const end = (v: any): LineEnd | null =>
        v && Number.isFinite(v.x) && Number.isFinite(v.y)
          ? { x: v.x, y: v.y, bind: v.bind && typeof v.bind.id === 'string' ? { id: v.bind.id, port: Number.isInteger(v.bind.port) ? v.bind.port : -1 } : null }
          : null;
      const start = end(e.start), stop = end(e.end);
      if (!start || !stop) return null;
      return {
        ...b, ...textProps(e), type: 'line', start, end: stop, rotation: 0,
        routing: oneOf(e.routing, ['straight', 'elbow', 'curve'] as const, 'straight'),
        path: Array.isArray(e.path) && e.path.length >= 4 && e.path.length % 2 === 0 && e.path.every(Number.isFinite) ? e.path : [start.x, start.y, stop.x, stop.y],
        headStart: oneOf(e.headStart, HEADS, 'none'), headEnd: oneOf(e.headEnd, HEADS, 'none'),
        color: color(e.color, 'ink'), strokeWidth: num(e.strokeWidth, 2, 0.2, 100), dash: oneOf(e.dash, DASH, 'solid'),
      };
    }
    default:
      return null;
  }
}

/** Repairs a loaded document; `dropped` counts elements that could not be read. */
export function cleanDoc(raw: any): { doc: BoardDoc; dropped: number } {
  const els: BoardElement[] = [];
  const seen = new Set<string>();
  let dropped = 0;
  for (const r of raw.elements as unknown[]) {
    const e = cleanElement(r);
    if (!e || seen.has(e.id)) { dropped++; continue; }
    seen.add(e.id);
    els.push(e);
  }
  const byId = new Map(els.map((e) => [e.id, e]));
  for (let i = 0; i < els.length; i++) {
    const e = els[i];
    if (e.type === 'line' && ((e.start.bind && !byId.has(e.start.bind.id)) || (e.end.bind && !byId.has(e.end.bind.id)))) {
      els[i] = resolveLine(e, (id) => byId.get(id));
    }
  }
  const s = raw.settings ?? {};
  const v = raw.view ?? {};
  return {
    dropped,
    doc: {
      format: 'whiteboard-board', version: 1, id: String(raw.id), name: String(raw.name || 'Untitled board'),
      createdAt: num(raw.createdAt, Date.now(), 0, 1e15), updatedAt: num(raw.updatedAt, Date.now(), 0, 1e15),
      view: { x: num(v.x, 0), y: num(v.y, 0), zoom: num(v.zoom, 1, 0.02, 40) },
      settings: {
        grid: oneOf(s.grid, ['none', 'dots', 'lines'] as const, 'dots'),
        gridSize: num(s.gridSize, 20, 5, 200), snapToGrid: s.snapToGrid === true, guides: s.guides !== false,
      },
      elements: els,
    },
  };
}
