import type { BoardElement, BoardSettings } from '../../shared/types';
import { boundsOf, intersects, type Pt, type Rect } from './geometry';

export interface Guide { x1: number; y1: number; x2: number; y2: number }

/** Boxes worth aligning to: visible shapes, notes, images and text that are not being moved. */
export function snapTargets(els: readonly BoardElement[], view: Rect, moving: Set<string>): Rect[] {
  const out: Rect[] = [];
  for (let i = els.length - 1; i >= 0 && out.length < 400; i--) {
    const e = els[i];
    if (moving.has(e.id) || e.type === 'line' || e.type === 'stroke') continue;
    const b = boundsOf(e);
    if (intersects(b, view)) out.push(b);
  }
  return out;
}

const stops = (r: Rect, axis: 'x' | 'y') => {
  const s = axis === 'x' ? r.w : r.h;
  return [r[axis], r[axis] + s / 2, r[axis] + s];
};

/** Finds the smallest shift that lines up one of `mine` with an edge or centre of a target. */
function nearest(mine: number[], targets: Rect[], axis: 'x' | 'y', tol: number): number | null {
  let best: number | null = null;
  for (const t of targets) for (const s of stops(t, axis)) for (const m of mine) {
    const d = s - m;
    if (Math.abs(d) <= tol && (best === null || Math.abs(d) < Math.abs(best))) best = d;
  }
  return best;
}

function guidesFor(box: Rect, mine: (axis: 'x' | 'y') => number[], targets: Rect[], hit: { x: boolean; y: boolean }): Guide[] {
  const out: Guide[] = [];
  for (const axis of ['x', 'y'] as const) {
    if (!hit[axis]) continue;
    const o = axis === 'x' ? 'y' : 'x';
    const os = o === 'x' ? 'w' : 'h';
    const lines = new Map<number, [number, number]>();
    for (const t of targets) for (const s of stops(t, axis)) for (const m of mine(axis)) {
      if (Math.abs(s - m) > 0.05) continue;
      const k = Math.round(s * 10) / 10;
      const l = lines.get(k) ?? [box[o], box[o] + box[os]];
      lines.set(k, [Math.min(l[0], t[o]), Math.max(l[1], t[o] + t[os])]);
    }
    for (const [at, [a, b]] of lines) out.push(axis === 'x' ? { x1: at, y1: a, x2: at, y2: b } : { x1: a, y1: at, x2: b, y2: at });
  }
  return out;
}

export function snapBox(box: Rect, targets: Rect[], s: BoardSettings, tol: number): { dx: number; dy: number; guides: Guide[] } {
  const gx = s.guides ? nearest(stops(box, 'x'), targets, 'x', tol) : null;
  const gy = s.guides ? nearest(stops(box, 'y'), targets, 'y', tol) : null;
  const grid = (v: number) => (s.snapToGrid ? Math.round(v / s.gridSize) * s.gridSize - v : 0);
  const dx = gx ?? grid(box.x);
  const dy = gy ?? grid(box.y);
  const moved = { ...box, x: box.x + dx, y: box.y + dy };
  return { dx, dy, guides: guidesFor(moved, (a) => stops(moved, a), targets, { x: gx !== null, y: gy !== null }) };
}

/** Snaps a dragged corner or edge. Axes that are not being dragged are passed as false. */
export function snapPoint(p: Pt, use: { x: boolean; y: boolean }, targets: Rect[], s: BoardSettings, tol: number): Pt & { guides: Guide[] } {
  const gx = use.x && s.guides ? nearest([p.x], targets, 'x', tol) : null;
  const gy = use.y && s.guides ? nearest([p.y], targets, 'y', tol) : null;
  const grid = (v: number) => (s.snapToGrid ? Math.round(v / s.gridSize) * s.gridSize : v);
  const q = { x: gx !== null ? p.x + gx : use.x ? grid(p.x) : p.x, y: gy !== null ? p.y + gy : use.y ? grid(p.y) : p.y };
  return { ...q, guides: guidesFor({ ...q, w: 0, h: 0 }, (a) => [q[a]], targets, { x: gx !== null, y: gy !== null }) };
}
