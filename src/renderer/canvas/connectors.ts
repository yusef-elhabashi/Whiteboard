import type { Binding, BoardElement, LineElement, LineEnd, Routing } from '../../shared/types';
import { boundsOf, center, corners, inflate, inRect, pointsRect, type Pt, type Rect, rotatePt, round2, segmentsCross, toPts } from './geometry';
import { BOX_PORTS, type Port, shapeDef, shapePorts } from './shapes';

export const canBind = (el: BoardElement) => el.type !== 'line' && el.type !== 'stroke';
export interface PortPoint extends Pt { dx: number; dy: number }

export const portsOf = (el: BoardElement): Port[] => (el.type === 'shape' ? shapePorts(el.shape) : BOX_PORTS);

export function portPoint(el: BoardElement, port: Port): PortPoint {
  const c = center(el);
  const p = rotatePt({ x: el.x + port[0] * el.w, y: el.y + port[1] * el.h }, c, el.rotation);
  const d = rotatePt({ x: port[2], y: port[3] }, { x: 0, y: 0 }, el.rotation);
  return { ...p, dx: d.x, dy: d.y };
}

/** Outline of the element as a polygon in board coordinates. */
export function outlineOf(el: BoardElement): Pt[] {
  const o = el.type === 'shape' ? shapeDef(el.shape).outline : undefined;
  if (!o) return corners(el, el.rotation);
  const pts = o === 'ellipse'
    ? Array.from({ length: 48 }, (_, i) => [0.5 + Math.cos((i * Math.PI) / 24) / 2, 0.5 + Math.sin((i * Math.PI) / 24) / 2])
    : o;
  const c = center(el);
  return pts.map(([x, y]) => rotatePt({ x: el.x + x * el.w, y: el.y + y * el.h }, c, el.rotation));
}

/** Where the segment from the element's centre towards `to` leaves its outline. */
export function outlinePoint(el: BoardElement, to: Pt): Pt {
  const c = center(el);
  const poly = outlineOf(el);
  let best: Pt | null = null;
  let bestD = -1;
  for (let i = 0; i < poly.length; i++) {
    const hit = segmentsCross(c, to, poly[i], poly[(i + 1) % poly.length]);
    if (!hit) continue;
    const d = (hit.x - c.x) ** 2 + (hit.y - c.y) ** 2;
    if (d > bestD) [best, bestD] = [hit, d];
  }
  return best ?? to;
}

/** Snap a direction to the nearest axis; elbow routes only run horizontally and vertically. */
function axis(d: { dx: number; dy: number }): Pt {
  return Math.abs(d.dx) >= Math.abs(d.dy) ? { x: Math.sign(d.dx) || 1, y: 0 } : { x: 0, y: Math.sign(d.dy) };
}

const STUB = 22;

interface Anchor { p: Pt; dir: Pt | null; box: Rect | null }

const insideStrict = (a: Pt, b: Pt, r: Rect) => {
  const e = 0.5;
  const x0 = Math.min(a.x, b.x), x1 = Math.max(a.x, b.x), y0 = Math.min(a.y, b.y), y1 = Math.max(a.y, b.y);
  return x0 < r.x + r.w - e && x1 > r.x + e && y0 < r.y + r.h - e && y1 > r.y + e;
};

/** Finds the tidiest right-angled path by scoring a small set of candidates. */
export function routeElbow(a: Anchor, b: Anchor): { pts: Pt[]; score: number } {
  const stub = (n: Anchor) => (n.dir ? { x: n.p.x + n.dir.x * STUB, y: n.p.y + n.dir.y * STUB } : n.p);
  const s = stub(a);
  const e = stub(b);
  const boxes = [a.box, b.box].filter((r): r is Rect => !!r);
  const xs = new Set([s.x, e.x, (s.x + e.x) / 2]);
  const ys = new Set([s.y, e.y, (s.y + e.y) / 2]);
  for (const r of boxes) {
    xs.add(r.x - STUB).add(r.x + r.w + STUB);
    ys.add(r.y - STUB).add(r.y + r.h + STUB);
  }
  if (a.box && b.box) {
    // Run down the middle of the gap between the two shapes when there is one.
    const [l, r] = a.box.x < b.box.x ? [a.box, b.box] : [b.box, a.box];
    if (r.x > l.x + l.w) xs.add((l.x + l.w + r.x) / 2);
    const [t, u] = a.box.y < b.box.y ? [a.box, b.box] : [b.box, a.box];
    if (u.y > t.y + t.h) ys.add((t.y + t.h + u.y) / 2);
  }
  const mids: Pt[][] = [];
  for (const x of xs) mids.push([{ x, y: s.y }, { x, y: e.y }]);
  for (const y of ys) mids.push([{ x: s.x, y }, { x: e.x, y }]);
  for (const x of xs) for (const y of ys) {
    mids.push([{ x, y: s.y }, { x, y }, { x: e.x, y }]);
    mids.push([{ x: s.x, y }, { x, y }, { x, y: e.y }]);
  }
  let best: Pt[] = [a.p, b.p];
  let bestScore = Infinity;
  for (const m of mids) {
    const raw = tidy([a.p, s, ...m, e, b.p]);
    let score = 0;
    for (let i = 1; i < raw.length; i++) {
      const p = raw[i - 1], q = raw[i];
      score += Math.abs(p.x - q.x) + Math.abs(p.y - q.y) + 18;
      for (const r of boxes) if (insideStrict(p, q, r)) score += 4000;
      if (i > 1) {
        const o = raw[i - 2];
        if ((p.x - o.x) * (q.x - p.x) < 0 || (p.y - o.y) * (q.y - p.y) < 0) score += 3000; // doubles back
      }
    }
    // Prefer bends in the middle over bends hugging one end.
    if (m.length === 2) score += Math.abs(Math.hypot(m[0].x - s.x, m[0].y - s.y) - Math.hypot(m[1].x - e.x, m[1].y - e.y)) * 0.02;
    if (score < bestScore - 1e-6) [best, bestScore] = [raw, score];
  }
  return { pts: best, score: bestScore };
}

/** Drops repeated points and points in the middle of a straight run. */
function tidy(pts: Pt[]): Pt[] {
  const out: Pt[] = [];
  for (const p of pts) {
    const l = out[out.length - 1];
    if (l && Math.abs(l.x - p.x) < 0.01 && Math.abs(l.y - p.y) < 0.01) continue;
    const k = out[out.length - 2];
    if (k && ((Math.abs(k.x - l.x) < 0.01 && Math.abs(l.x - p.x) < 0.01 && (l.y - k.y) * (p.y - l.y) > 0) ||
      (Math.abs(k.y - l.y) < 0.01 && Math.abs(l.y - p.y) < 0.01 && (l.x - k.x) * (p.x - l.x) > 0))) out.pop();
    out.push(p);
  }
  return out;
}

type Lookup = (id: string) => BoardElement | undefined;

function target(end: LineEnd, get: Lookup): BoardElement | null {
  const el = end.bind && get(end.bind.id);
  return el && canBind(el) ? el : null;
}

/** All places an end may attach: the chosen port, every port of an automatic end, or the free point. */
function anchors(end: LineEnd, el: BoardElement | null): Anchor[] {
  if (!el) return [{ p: { x: end.x, y: end.y }, dir: null, box: null }];
  const box = boundsOf(el);
  const ports = portsOf(el);
  const fixed = end.bind!.port >= 0 ? ports[end.bind!.port] : undefined;
  return (fixed ? [fixed] : ports).map((port) => {
    const p = portPoint(el, port);
    return { p, dir: axis(p), box };
  });
}

/** Recomputes the end points and the path of a line from what it is attached to. */
export function resolveLine(line: LineElement, get: Lookup): LineElement {
  const a = target(line.start, get);
  const b = target(line.end, get);
  const start: LineEnd = { ...line.start, bind: a ? line.start.bind : null };
  const end: LineEnd = { ...line.end, bind: b ? line.end.bind : null };
  const aim = (e: LineEnd, el: BoardElement | null): Pt => {
    if (!el) return e;
    const port = e.bind!.port >= 0 ? portsOf(el)[e.bind!.port] : undefined;
    return port ? portPoint(el, port) : center(el);
  };
  let pts: Pt[];
  if (line.routing === 'straight') {
    const pa = aim(start, a);
    const pb = aim(end, b);
    const auto = (e: LineEnd) => e.bind && !(e.bind.port >= 0);
    pts = [a && auto(start) ? outlinePoint(a, pb) : pa, b && auto(end) ? outlinePoint(b, pa) : pb];
  } else {
    let best: { pts: Pt[]; score: number } | null = null;
    let bestPair: [Anchor, Anchor] | null = null;
    for (const p of anchors(start, a)) {
      for (const q of anchors(end, b)) {
        const r = line.routing === 'elbow' ? routeElbow(p, q) : { pts: [p.p, q.p], score: curveScore(p, q) };
        if (!best || r.score < best.score - 0.01) [best, bestPair] = [r, [p, q]];
      }
    }
    pts = best!.pts;
    if (line.routing === 'curve') pts = curvePts(...bestPair!);
  }
  const first = pts[0];
  const last = pts[pts.length - 1];
  const box = pointsRect(line.routing === 'curve' ? sampleCurve(pts, 16) : pts);
  return {
    ...line,
    start: { ...start, x: round2(first.x), y: round2(first.y) },
    end: { ...end, x: round2(last.x), y: round2(last.y) },
    path: pts.flatMap((p) => [round2(p.x), round2(p.y)]),
    x: box.x, y: box.y, w: box.w, h: box.h, rotation: 0,
  };
}

function curveDir(n: Anchor, o: Anchor): Pt {
  if (n.dir) return n.dir;
  // A free end leaves along the dominant direction towards the other end.
  const dx = o.p.x - n.p.x, dy = o.p.y - n.p.y;
  return Math.abs(dx) >= Math.abs(dy) ? { x: Math.sign(dx) || 1, y: 0 } : { x: 0, y: Math.sign(dy) };
}
function curvePts(a: Anchor, b: Anchor): Pt[] {
  const k = Math.max(20, Math.hypot(a.p.x - b.p.x, a.p.y - b.p.y) * 0.45);
  const da = curveDir(a, b), db = curveDir(b, a);
  return [a.p, { x: a.p.x + da.x * k, y: a.p.y + da.y * k }, { x: b.p.x + db.x * k, y: b.p.y + db.y * k }, b.p];
}
function curveScore(a: Anchor, b: Anchor): number {
  const dx = b.p.x - a.p.x, dy = b.p.y - a.p.y;
  const l = Math.hypot(dx, dy) || 1;
  const away = (n: Anchor, s: number) => (n.dir ? 1 - (s * (n.dir.x * dx + n.dir.y * dy)) / l : 0);
  return l * (1 + away(a, 1) + away(b, -1));
}

const bez = (p: Pt[], t: number): Pt => {
  const u = 1 - t;
  const f = (k: 'x' | 'y') => u * u * u * p[0][k] + 3 * u * u * t * p[1][k] + 3 * u * t * t * p[2][k] + t * t * t * p[3][k];
  return { x: f('x'), y: f('y') };
};
const sampleCurve = (p: Pt[], n: number) => Array.from({ length: n + 1 }, (_, i) => bez(p, i / n));

/** The line as a polyline, for hit testing and label placement. */
export function linePolyline(line: LineElement): Pt[] {
  const pts = toPts(line.path);
  return line.routing === 'curve' && pts.length === 4 ? sampleCurve(pts, 24) : pts;
}

/** Point halfway along the line, where its label sits. */
export function lineMiddle(line: LineElement): Pt {
  const pts = linePolyline(line);
  const seg = pts.slice(1).map((p, i) => Math.hypot(p.x - pts[i].x, p.y - pts[i].y));
  let rest = seg.reduce((s, v) => s + v, 0) / 2;
  for (let i = 0; i < seg.length; i++) {
    if (rest <= seg[i] && seg[i] > 0) {
      const t = rest / seg[i];
      return { x: pts[i].x + (pts[i + 1].x - pts[i].x) * t, y: pts[i].y + (pts[i + 1].y - pts[i].y) * t };
    }
    rest -= seg[i];
  }
  return pts[0];
}

/** Finds what a dragged line end would attach to at `p`: the topmost solid element, or the smallest open shape. */
export function findBinding(p: Pt, els: readonly BoardElement[], tol: number, exclude: Set<string>): { el: BoardElement; bind: Binding } | null {
  let found: BoardElement | null = null;
  for (let i = els.length - 1; i >= 0; i--) {
    const el = els[i];
    if (!canBind(el) || exclude.has(el.id)) continue;
    if (!inRect(p, inflate(boundsOf(el), tol))) continue;
    if (!found || el.w * el.h < found.w * found.h) found = el;
    if (el.type !== 'shape' || el.fill !== 'none') break;
  }
  if (!found) return null;
  const el = found;
  let port = -1;
  let best = tol * 1.3;
  portsOf(el).forEach((q, k) => {
    const pp = portPoint(el, q);
    const d = Math.hypot(pp.x - p.x, pp.y - p.y);
    if (d < best) [best, port] = [d, k];
  });
  return { el, bind: { id: el.id, port } };
}

/** Re-resolves every line attached to one of `changed` (or to something that disappeared). */
export function updateLines(els: BoardElement[], changed: Set<string>): BoardElement[] {
  let map: Map<string, BoardElement> | null = null;
  let out: BoardElement[] | null = null;
  for (let i = 0; i < els.length; i++) {
    const el = els[i];
    if (el.type !== 'line') continue;
    const s = el.start.bind?.id;
    const e = el.end.bind?.id;
    if (!(changed.has(el.id) || (s && changed.has(s)) || (e && changed.has(e)))) continue;
    map ??= new Map(els.map((x) => [x.id, x]));
    out ??= els.slice();
    out[i] = resolveLine(el, (id) => map!.get(id));
  }
  return out ?? els;
}

export const DEFAULT_ROUTING: Record<'line' | 'arrow' | 'connector', Routing> = { line: 'straight', arrow: 'straight', connector: 'elbow' };
