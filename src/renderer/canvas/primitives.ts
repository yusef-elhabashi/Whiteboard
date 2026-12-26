import { getStroke } from 'perfect-freehand';
import type { ArrowHead, BoardElement, DashStyle, LineElement, StrokeElement, TextProps } from '../../shared/types';
import { inkOn } from './colors';
import { lineMiddle } from './connectors';
import { type Pt, toPts } from './geometry';
import { shapeDef } from './shapes';
import { fontCss, layoutText, type TextLayout } from './text';

/**
 * Elements are turned into a short list of drawing primitives in local coordinates.
 * The canvas and the SVG/PDF exporters both paint this list, so they always agree.
 */
export type Prim =
  | { k: 'path'; d: string; fill?: string; stroke?: string; width?: number; dash?: number[]; alpha?: number; p2d?: Path2D }
  | { k: 'text'; p: TextProps; color: string; lines: { text: string; x: number; y: number; rtl: boolean; width: number }[] }
  | { k: 'image'; assetId: string; w: number; h: number };

const f = (v: number) => (Math.round(v * 100) / 100).toString();
export const TEXT_PAD = 10;
export const NOTE_PAD = 14;

const strokeCache = new WeakMap<number[], Map<string, string>>();

function strokePath(el: StrokeElement): string {
  let byStyle = strokeCache.get(el.points);
  if (!byStyle) strokeCache.set(el.points, (byStyle = new Map()));
  const key = `${el.pressure}${el.size}`;
  let d = byStyle.get(key);
  if (d === undefined) byStyle.set(key, (d = el.pressure ? pressurePath(el.points, el.size) : smoothPath(el.points)));
  return d;
}

/** A smooth curve through the midpoints of the samples. */
export function smoothPath(pts: number[]): string {
  const n = pts.length / 3;
  const x = (i: number) => pts[i * 3];
  const y = (i: number) => pts[i * 3 + 1];
  if (n === 1) return `M${f(x(0))} ${f(y(0))}l0.01 0`;
  if (n === 2) return `M${f(x(0))} ${f(y(0))}L${f(x(1))} ${f(y(1))}`;
  let d = `M${f(x(0))} ${f(y(0))}L${f((x(0) + x(1)) / 2)} ${f((y(0) + y(1)) / 2)}`;
  for (let i = 1; i < n - 1; i++) {
    d += `Q${f(x(i))} ${f(y(i))} ${f((x(i) + x(i + 1)) / 2)} ${f((y(i) + y(i + 1)) / 2)}`;
  }
  return d + `L${f(x(n - 1))} ${f(y(n - 1))}`;
}

/** Variable-width outline for stylus input. */
export function pressurePath(pts: number[], size: number, last = true): string {
  const input: number[][] = [];
  for (let i = 0; i < pts.length; i += 3) input.push([pts[i], pts[i + 1], pts[i + 2]]);
  const o = getStroke(input, { size: size * 1.35, thinning: 0.6, smoothing: 0.5, streamline: 0.2, simulatePressure: false, last });
  if (o.length < 3) return smoothPath(pts);
  let d = `M${f(o[0][0])} ${f(o[0][1])}Q`;
  for (let i = 0; i < o.length; i++) {
    const [x0, y0] = o[i];
    const [x1, y1] = o[(i + 1) % o.length];
    d += `${f(x0)} ${f(y0)} ${f((x0 + x1) / 2)} ${f((y0 + y1) / 2)} `;
  }
  return d + 'Z';
}

export function dashArray(dash: DashStyle, w: number): number[] | undefined {
  if (dash === 'dashed') return [w * 2 + 6, w * 1.5 + 5];
  if (dash === 'dotted') return [0.01, w * 2 + 3];
  return undefined;
}

function textPrim(p: TextProps, l: TextLayout, x: number, y: number, w: number, align: TextProps['align'], color: string): Prim {
  return {
    k: 'text', p, color,
    lines: l.lines.map((line, i) => {
      const a = align === 'auto' ? (line.rtl ? 'right' : 'left') : align;
      const lx = a === 'left' ? x : a === 'right' ? x + w - line.width : x + (w - line.width) / 2;
      return { text: line.text, x: lx, y: y + i * l.lineHeight + l.ascent, rtl: line.rtl, width: line.width };
    }),
  };
}

/** 'ink' text on a coloured shape or note must stay readable in both themes. */
export function textColorOf(el: BoardElement & TextProps): string {
  if (el.textColor !== 'ink') return el.textColor;
  return el.type === 'note' ? inkOn(el.noteColor) : el.type === 'shape' ? inkOn(el.fill) : 'ink';
}

/** The rectangle text occupies inside an element, in local coordinates. */
export function textBox(el: BoardElement): { x: number; y: number; w: number; h: number; middle: boolean } | null {
  switch (el.type) {
    case 'text': return { x: 0, y: 0, w: el.w, h: el.h, middle: false };
    case 'note': return { x: NOTE_PAD, y: NOTE_PAD, w: el.w - 2 * NOTE_PAD, h: el.h - 2 * NOTE_PAD, middle: false };
    case 'shape': {
      const [l, t, r, b] = shapeDef(el.shape).inset ?? [0, 0, 0, 0];
      const pad = Math.min(TEXT_PAD, el.w * 0.08);
      return { x: l * el.w + pad, y: t * el.h, w: Math.max(8, el.w * (1 - l - r) - 2 * pad), h: el.h * (1 - t - b), middle: true };
    }
    case 'line': {
      const m = lineMiddle(el);
      const w = 180;
      return { x: m.x - el.x - w / 2, y: m.y - el.y, w, h: 0, middle: true };
    }
    default: return null;
  }
}

export const headLength = (w: number) => 9 + w * 2.6;

function heads(el: LineElement, pts: Pt[]): { prims: Prim[]; pts: Pt[] } {
  const prims: Prim[] = [];
  const out = pts.map((p) => ({ ...p }));
  const make = (kind: ArrowHead, tipI: number, step: number) => {
    if (kind === 'none') return;
    const tip = pts[tipI];
    let i = tipI + step;
    while (pts[i] && Math.hypot(pts[i].x - tip.x, pts[i].y - tip.y) < 0.5) i += step;
    const from = pts[i];
    if (!from) return;
    const l = Math.hypot(tip.x - from.x, tip.y - from.y);
    const ux = (tip.x - from.x) / l, uy = (tip.y - from.y) / l;
    const s = Math.min(headLength(el.strokeWidth), Math.max(6, l * 0.8));
    const pt = (b: number, side: number) => `${f(tip.x - ux * b - uy * side)} ${f(tip.y - uy * b + ux * side)}`;
    if (kind === 'triangle') {
      prims.push({ k: 'path', d: `M${f(tip.x)} ${f(tip.y)}L${pt(s, s * 0.42)}L${pt(s, -s * 0.42)}Z`, fill: el.color });
      out[tipI] = { x: tip.x - ux * s * 0.8, y: tip.y - uy * s * 0.8 };
    } else if (kind === 'arrow') {
      prims.push({ k: 'path', d: `M${pt(s, s * 0.5)}L${f(tip.x)} ${f(tip.y)}L${pt(s, -s * 0.5)}`, stroke: el.color, width: el.strokeWidth });
    } else {
      const r = 2 + el.strokeWidth * 1.4;
      prims.push({ k: 'path', d: `M${f(tip.x - r)} ${f(tip.y)}a${f(r)} ${f(r)} 0 1 0 ${f(2 * r)} 0a${f(r)} ${f(r)} 0 1 0 ${f(-2 * r)} 0Z`, fill: el.color });
    }
  };
  make(el.headStart, 0, 1);
  make(el.headEnd, pts.length - 1, -1);
  return { prims, pts: out };
}

const primCache = new WeakMap<BoardElement, Prim[]>();

export function primsOf(el: BoardElement): Prim[] {
  let p = primCache.get(el);
  if (!p) primCache.set(el, (p = build(el)));
  return p;
}

function build(el: BoardElement): Prim[] {
  switch (el.type) {
    case 'stroke': {
      const d = strokePath(el);
      return [el.pressure ? { k: 'path', d, fill: el.color } : { k: 'path', d, stroke: el.color, width: el.size }];
    }
    case 'image':
      return [{ k: 'image', assetId: el.assetId, w: el.w, h: el.h }];
    case 'text':
      return [textPrim(el, layoutText(el, el.autoWidth ? null : el.w), 0, 0, el.w, el.align, el.textColor)];
    case 'note': {
      const { w, h } = el;
      const out: Prim[] = [
        { k: 'path', d: `M3 5H${f(w - 1)}L${f(w + 1)} ${f(h + 4)}H1Z`, fill: '#0b1512', alpha: 0.12 },
        { k: 'path', d: `M0 2Q0 0 2 0H${f(w - 2)}Q${f(w)} 0 ${f(w)} 2V${f(h - 2)}Q${f(w)} ${f(h)} ${f(w - 2)} ${f(h)}H2Q0 ${f(h)} 0 ${f(h - 2)}Z`, fill: el.noteColor },
      ];
      if (el.text) out.push(textPrim(el, layoutText(el, w - 2 * NOTE_PAD), NOTE_PAD, NOTE_PAD, w - 2 * NOTE_PAD, el.align, textColorOf(el)));
      return out;
    }
    case 'shape': {
      const dash = dashArray(el.dash, el.strokeWidth);
      const out: Prim[] = shapeDef(el.shape).parts(el.w, el.h).map((part) => ({
        k: 'path',
        d: part.d,
        fill: part.fill === 'solid' ? el.color : part.fill === 'shape' && el.fill !== 'none' ? el.fill : undefined,
        stroke: el.strokeWidth ? el.color : undefined,
        width: el.strokeWidth,
        dash: part.fill === 'solid' ? undefined : dash,
      }));
      if (el.text) {
        const box = textBox(el)!;
        const l = layoutText(el, box.w);
        const align = el.align === 'auto' ? 'center' : el.align;
        out.push(textPrim(el, l, box.x, box.y + (box.h - l.height) / 2, box.w, align, textColorOf(el)));
      }
      return out;
    }
    case 'line': {
      const abs = toPts(el.path).map((p) => ({ x: p.x - el.x, y: p.y - el.y }));
      if (abs.length < 2) return [];
      const h = heads(el, abs);
      const q = h.pts;
      const d = el.routing === 'curve' && q.length === 4
        ? `M${f(q[0].x)} ${f(q[0].y)}C${q.slice(1).map((p) => `${f(p.x)} ${f(p.y)}`).join(' ')}`
        : elbowPath(q, el.routing === 'elbow' ? 7 : 0);
      const out: Prim[] = [{ k: 'path', d, stroke: el.color, width: el.strokeWidth, dash: dashArray(el.dash, el.strokeWidth) }, ...h.prims];
      if (el.text) {
        const l = layoutText(el, 180);
        const box = textBox(el)!;
        const cx = box.x + box.w / 2;
        const bw = l.width + 10, bh = l.height + 2;
        out.push({ k: 'path', d: `M${f(cx - bw / 2)} ${f(box.y - bh / 2)}h${f(bw)}v${f(bh)}h${f(-bw)}Z`, fill: 'board' });
        out.push(textPrim(el, l, cx - l.width / 2, box.y - l.height / 2, l.width, el.align === 'auto' ? 'center' : el.align, el.textColor));
      }
      return out;
    }
  }
}

function elbowPath(q: Pt[], r: number): string {
  let d = `M${f(q[0].x)} ${f(q[0].y)}`;
  for (let i = 1; i < q.length; i++) {
    const p = q[i], a = q[i - 1], b = q[i + 1];
    if (!b || !r) { d += `L${f(p.x)} ${f(p.y)}`; continue; }
    const la = Math.hypot(p.x - a.x, p.y - a.y), lb = Math.hypot(b.x - p.x, b.y - p.y);
    const k = Math.min(r, la / 2, lb / 2);
    if (k < 0.5) { d += `L${f(p.x)} ${f(p.y)}`; continue; }
    d += `L${f(p.x + ((a.x - p.x) / la) * k)} ${f(p.y + ((a.y - p.y) / la) * k)}Q${f(p.x)} ${f(p.y)} ${f(p.x + ((b.x - p.x) / lb) * k)} ${f(p.y + ((b.y - p.y) / lb) * k)}`;
  }
  return d;
}

export const primFont = (p: TextProps) => fontCss(p);
