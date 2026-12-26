import { describe, expect, it } from 'vitest';
import type { BoardElement, StrokeElement } from '../../src/shared/types';
import { findBinding, resolveLine, routeElbow } from '../../src/renderer/canvas/connectors';
import { cleanDoc, eraseInk, fitText, hitTest, pick } from '../../src/renderer/canvas/model';
import { primsOf } from '../../src/renderer/canvas/primitives';
import { LIBRARY, SHAPES } from '../../src/renderer/canvas/shapes';
import { snapBox, snapPoint } from '../../src/renderer/canvas/snapping';
import { toSvg } from '../../src/renderer/canvas/svg';
import { isRtl, layoutText } from '../../src/renderer/canvas/text';
import { doc, line, shape, stroke, text } from './helpers';

describe('elbow routing', () => {
  const box = (x: number, y: number) => ({ x, y, w: 100, h: 60 });
  const crosses = (pts: { x: number; y: number }[], r: { x: number; y: number; w: number; h: number }) =>
    pts.slice(1).some((q, i) => {
      const p = pts[i];
      return Math.min(p.x, q.x) < r.x + r.w - 1 && Math.max(p.x, q.x) > r.x + 1 && Math.min(p.y, q.y) < r.y + r.h - 1 && Math.max(p.y, q.y) > r.y + 1;
    });
  it('is axis-aligned and avoids both shapes in every direction', () => {
    for (let ang = 0; ang < 360; ang += 15) {
      const a = box(0, 0);
      const b = box(Math.round(Math.cos((ang * Math.PI) / 180) * 260), Math.round(Math.sin((ang * Math.PI) / 180) * 220));
      const { pts } = routeElbow({ p: { x: 100, y: 30 }, dir: { x: 1, y: 0 }, box: a }, { p: { x: b.x, y: b.y + 30 }, dir: { x: -1, y: 0 }, box: b });
      for (let i = 1; i < pts.length; i++) expect(Math.min(Math.abs(pts[i].x - pts[i - 1].x), Math.abs(pts[i].y - pts[i - 1].y))).toBeLessThan(0.02);
      expect(crosses(pts, a), `leaves first shape at ${ang}`).toBe(false);
      expect(crosses(pts, b), `reaches second shape at ${ang}`).toBe(false);
    }
  });
  it('draws a feedback loop below the blocks', () => {
    const { pts } = routeElbow({ p: { x: 450, y: 60 }, dir: { x: 0, y: 1 }, box: box(400, 0) }, { p: { x: 50, y: 60 }, dir: { x: 0, y: 1 }, box: box(0, 0) });
    expect(pts).toHaveLength(4);
    expect(Math.max(...pts.map((p) => p.y))).toBeGreaterThan(60);
  });
});

describe('attaching lines', () => {
  it('prefers a port, then the outline, and the small open shape inside a big one', () => {
    const big = shape(0, 0, 600, 400), small = shape(100, 100);
    const f = findBinding({ x: 201, y: 131 }, [small, big], 10, new Set())!;
    expect(f.bind).toEqual({ id: small.id, port: 1 });
    expect(findBinding({ x: 130, y: 120 }, [small, big], 10, new Set())!.bind).toEqual({ id: small.id, port: -1 });
  });
  it('ends exactly on the outline of an ellipse', () => {
    const e = shape(0, 0, 100, 100, { shape: 'ellipse' });
    const l = resolveLine(line({ start: { x: 0, y: 0, bind: { id: e.id, port: -1 } }, end: { x: 300, y: 50, bind: null } }), () => e);
    expect(l.start.x).toBeCloseTo(100, 0);
    expect(l.start.y).toBeCloseTo(50, 0);
  });
});

describe('picking', () => {
  it('finds solid objects, outlines and the smallest open shape', () => {
    const outer = shape(0, 0, 400, 400), inner = shape(100, 100, 100, 100), solid = shape(300, 300, 50, 50, { fill: '#ffffff' });
    const els = [outer, inner, solid];
    expect(pick(els, { x: 150, y: 150 }, 3)).toBe(inner);
    expect(pick(els, { x: 320, y: 320 }, 3)).toBe(solid);
    expect(pick(els, { x: 50, y: 250 }, 3)).toBe(outer);
    expect(pick(els, { x: 500, y: 500 }, 3)).toBeNull();
  });
  it('respects rotation', () => {
    const s = shape(0, 0, 200, 20, { rotation: Math.PI / 2, fill: '#ffffff' });
    expect(hitTest(s, { x: 100, y: 100 }, 1)).toBe('body');
    expect(hitTest(s, { x: 10, y: 10 }, 1)).toBeNull();
  });
});

describe('ink eraser', () => {
  const long = stroke([0, 0, 0.5, 100, 0, 0.5, 200, 0, 0.5]);
  it('cuts a stroke in two and leaves the rest in place', () => {
    const parts = eraseInk(long, { x: 100, y: -20 }, { x: 100, y: 20 }, 8) as StrokeElement[];
    expect(parts).toHaveLength(2);
    expect(parts[0].x).toBeCloseTo(0);
    expect(parts[0].x + parts[0].w).toBeGreaterThan(80);
    expect(parts[0].x + parts[0].w).toBeLessThan(92);
    expect(parts[1].x + parts[1].w).toBeCloseTo(200);
  });
  it('ignores misses and removes fully covered strokes', () => {
    expect(eraseInk(long, { x: 100, y: 80 }, { x: 120, y: 80 }, 8)).toBeNull();
    expect(eraseInk(long, { x: 0, y: 0 }, { x: 200, y: 0 }, 8)).toEqual([]);
  });
});

describe('text', () => {
  it('detects direction per paragraph', () => {
    expect(isRtl('مرحبا world')).toBe(true);
    expect(isRtl('Hello مرحبا')).toBe(false);
    expect(isRtl('123 - نظام')).toBe(true);
    const l = layoutText(text('Control system\nنظام التحكم'), null);
    expect(l.lines.map((x) => x.rtl)).toEqual([false, true]);
  });
  it('wraps words and breaks long ones without losing characters', () => {
    const t = text('one two three Supercalifragilistic', { fontSize: 20 });
    const l = layoutText(t, 80);
    expect(l.lines.every((x) => x.width <= 80)).toBe(true);
    expect(l.lines.map((x) => x.text).join('').replace(/\s/g, '')).toBe(t.text.replace(/\s/g, ''));
  });
  it('keeps the right edge fixed for right-to-left text', () => {
    const a = fitText(text('نظام', { x: 100, w: 41, h: 27 }));
    const b = fitText({ ...a, text: 'نظام التحكم' });
    expect(b.x + b.w).toBeCloseTo(a.x + a.w);
  });
});

describe('snapping', () => {
  const s = { grid: 'dots' as const, gridSize: 20, snapToGrid: false, guides: true };
  it('aligns with neighbours and shows guides', () => {
    const r = snapBox({ x: 103, y: 300, w: 50, h: 50 }, [{ x: 100, y: 0, w: 80, h: 40 }], s, 6);
    expect(r.dx).toBe(-3);
    expect(r.guides.length).toBeGreaterThan(0);
  });
  it('falls back to the grid', () => {
    expect(snapBox({ x: 33, y: 47, w: 10, h: 10 }, [], { ...s, snapToGrid: true }, 6)).toMatchObject({ dx: 7, dy: -7 });
    expect(snapPoint({ x: 33, y: 47 }, { x: true, y: false }, [], { ...s, snapToGrid: true }, 6)).toMatchObject({ x: 40, y: 47 });
  });
});

describe('symbol library', () => {
  it('every item draws valid paths and has ports on its box', () => {
    const keys = new Set<string>();
    for (const i of LIBRARY.flatMap((g) => g.items)) {
      expect(keys.has(i.key), i.key).toBe(false);
      keys.add(i.key);
      expect(SHAPES[i.shape], i.shape).toBeDefined();
      for (const p of SHAPES[i.shape].parts(i.w, i.h)) if (p.d) expect(p.d, i.name).toMatch(/^M[-\d.\sA-Za-z]*$/);
      for (const p of SHAPES[i.shape].parts(i.w, i.h)) expect(p.d, i.name).not.toMatch(/NaN|undefined|Infinity|e-/);
      for (const [x, y] of SHAPES[i.shape].ports ?? []) expect(x >= 0 && x <= 1 && y >= 0 && y <= 1, i.name).toBe(true);
    }
  });
});

describe('damaged files', () => {
  it('keeps good objects, repairs properties and drops the rest', () => {
    const good = shape(0, 0);
    const raw = { ...doc([good]), elements: [good, null, 5, { type: 'shape' }, { ...good, id: 'b', color: 'javascript:1', strokeWidth: 'x', shape: '__proto__' }, good, { ...stroke([0, 0, 1]), points: [1, 2] }] };
    const { doc: d, dropped } = cleanDoc(raw);
    expect(d.elements.map((e) => e.id)).toEqual([good.id, 'b']);
    expect(dropped).toBe(5);
    expect(d.elements[1]).toMatchObject({ color: 'ink', strokeWidth: 2, shape: 'rect' });
  });
  it('detaches lines whose shape is missing', () => {
    const l = line({ start: { x: 5, y: 5, bind: { id: 'gone', port: 0 } } });
    expect((cleanDoc(doc([l])).doc.elements[0] as any).start.bind).toBeNull();
  });
  it('round-trips a full document unchanged', () => {
    const a = shape(0, 0, 100, 60, { text: 'مرحبا', groups: ['g'] });
    const els: BoardElement[] = [a, stroke([1, 2, 0.5, 3, 4, 0.6]), fitText(text('x'))];
    const d = doc(els);
    expect(cleanDoc(JSON.parse(JSON.stringify(d))).doc).toEqual(d);
  });
});

describe('svg', () => {
  it('escapes text, marks direction and keeps opacity', () => {
    const els = [shape(0, 0, 200, 60, { text: '<b>&"', opacity: 0.5 }), fitText(text('نظام'))];
    const svg = toSvg(els, { x: 0, y: 0, w: 300, h: 100 }, 'light', null, new Map());
    expect(svg).toContain('&lt;b&gt;&amp;&quot;');
    expect(svg).toContain('direction="rtl"');
    expect(svg).toContain('opacity="0.5"');
    expect(svg).not.toMatch(/NaN|undefined/);
    expect(primsOf(els[0]).length).toBeGreaterThan(1);
  });
});

describe('line labels', () => {
  it('keep an opaque background when the line is transparent', () => {
    const l = resolveLine(line({ text: 'x', opacity: 0.4, end: { x: 200, y: 0, bind: null } }), () => undefined);
    const patch = toSvg([l], { x: 0, y: 0, w: 200, h: 20 }, 'light', '#fbfcfb', new Map()).split('\n').find((s) => s.includes('fill="#fbfcfb"') && s.startsWith('<path'));
    expect(patch).toBeDefined();
    expect(patch).not.toContain('opacity');
  });
});
