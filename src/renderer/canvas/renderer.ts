import type { BoardElement } from '../../shared/types';
import { BOARD_BG, css, type ThemeName } from './colors';
import { outlineOf, portPoint, portsOf } from './connectors';
import type { Editor, EditorState } from './editor';
import { corners, intersects, paintBounds, type Pt, type Rect } from './geometry';
import { selectionFrame } from './handles';
import { type ImageSource, paintElement } from './painter';
import type { Guide } from './snapping';

export interface InkDraft { path: Path2D; fill: boolean; color: string; width: number; opacity: number }

/** Transient visuals owned by the pointer interaction. */
export interface OverlayState {
  ink: InkDraft | null;
  marquee: Rect | null;
  guides: Guide[];
  /** Element whose connection points are shown, and the one that would be used. */
  bindTo: { el: BoardElement; port: number } | null;
  eraser: { p: Pt; r: number } | null;
  /** Hide handles while dragging. */
  busy: boolean;
}
export const emptyOverlay = (): OverlayState => ({ ink: null, marquee: null, guides: [], bindTo: null, eraser: null, busy: false });

export const ACCENT: Record<ThemeName, string> = { light: '#0b7a5b', dark: '#45cf9f' };
const GRID: Record<ThemeName, [string, string]> = { light: ['#cdd6d2', '#e7ecea'], dark: ['#3a4541', '#222a27'] };

interface Painted { state: EditorState; ox: number; oy: number; s: number }

/** Paints the board. Only the parts that changed are repainted; panning reuses the existing pixels. */
export class Renderer {
  overlay = emptyOverlay();
  private sc: CanvasRenderingContext2D;
  private oc: CanvasRenderingContext2D;
  private W = 0;
  private H = 0;
  private dpr = 1;
  private raf = 0;
  private last: Painted | null = null;
  private heavy = false;
  private frozen: { img: HTMLCanvasElement; at: Painted } | null = null;
  private settle = 0;
  private unsub: () => void;
  /** Last full repaint in ms and number of elements painted, for the performance test. */
  stats = { fullMs: 0, painted: 0, frames: 0 };

  constructor(private ed: Editor, private scene: HTMLCanvasElement, private top: HTMLCanvasElement, private images: ImageSource) {
    this.sc = scene.getContext('2d', { alpha: false })!;
    this.oc = top.getContext('2d')!;
    this.unsub = ed.subscribe(() => this.request());
  }
  destroy() {
    this.unsub();
    cancelAnimationFrame(this.raf);
    clearTimeout(this.settle);
  }
  resize(w: number, h: number, dpr: number) {
    this.dpr = dpr;
    this.W = Math.max(1, Math.round(w * dpr));
    this.H = Math.max(1, Math.round(h * dpr));
    for (const c of [this.scene, this.top]) {
      c.width = this.W;
      c.height = this.H;
      c.style.width = `${w}px`;
      c.style.height = `${h}px`;
    }
    this.last = null;
    this.frozen = null;
    cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.frame();
  }
  request() { if (!this.raf) this.raf = requestAnimationFrame(this.frame); }
  /** Forces a complete repaint, e.g. after an image finished loading. */
  invalidate = () => { this.last = null; this.request(); };

  private frame = () => {
    this.raf = 0;
    this.stats.frames++;
    this.paintScene();
    this.paintOverlay();
  };

  private paintScene() {
    const st = this.ed.state;
    const s = st.view.zoom * this.dpr;
    const now: Painted = { state: st, s, ox: Math.round(-st.view.x * s), oy: Math.round(-st.view.y * s) };
    const old = this.last;
    const same = old && old.state.theme === st.theme && old.state.settings === st.settings;

    if (same && old.s !== s && this.heavy) {
      // Too much to redraw on every zoom frame: scale the last picture and sharpen when the gesture ends.
      if (!this.frozen) {
        const img = document.createElement('canvas');
        img.width = this.W;
        img.height = this.H;
        img.getContext('2d')!.drawImage(this.scene, 0, 0);
        this.frozen = { img, at: old };
      }
      const f = this.frozen;
      const k = s / f.at.s;
      this.sc.setTransform(1, 0, 0, 1, 0, 0);
      this.sc.fillStyle = BOARD_BG[st.theme];
      this.sc.fillRect(0, 0, this.W, this.H);
      this.sc.drawImage(f.img, now.ox - f.at.ox * k, now.oy - f.at.oy * k, this.W * k, this.H * k);
      this.last = now;
      clearTimeout(this.settle);
      this.settle = window.setTimeout(() => { this.frozen = null; this.invalidate(); }, 150);
      return;
    }
    if (this.frozen) {
      this.frozen = null;
      this.last = null;
      clearTimeout(this.settle);
    }
    if (!this.last || !same || old.s !== s) {
      const t = performance.now();
      this.paintArea({ x: 0, y: 0, w: this.W, h: this.H }, now);
      this.stats.fullMs = performance.now() - t;
      this.heavy = this.stats.fullMs > 6 || this.stats.painted > 500;
      this.last = now;
      return;
    }
    const areas: Rect[] = [];
    const dx = now.ox - old.ox, dy = now.oy - old.oy;
    if (dx || dy) {
      if (Math.abs(dx) >= this.W || Math.abs(dy) >= this.H) areas.push({ x: 0, y: 0, w: this.W, h: this.H });
      else {
        this.sc.setTransform(1, 0, 0, 1, 0, 0);
        this.sc.globalAlpha = 1;
        this.sc.globalCompositeOperation = 'copy';
        this.sc.drawImage(this.scene, dx, dy);
        this.sc.globalCompositeOperation = 'source-over';
        if (dx) areas.push({ x: dx > 0 ? 0 : this.W + dx, y: 0, w: Math.abs(dx), h: this.H });
        if (dy) areas.push({ x: 0, y: dy > 0 ? 0 : this.H + dy, w: this.W, h: Math.abs(dy) });
      }
    }
    const changed = this.changes(old.state, st);
    if (changed) {
      const x0 = Math.max(0, Math.floor(changed.x * s + now.ox) - 2), y0 = Math.max(0, Math.floor(changed.y * s + now.oy) - 2);
      const x1 = Math.min(this.W, Math.ceil((changed.x + changed.w) * s + now.ox) + 2), y1 = Math.min(this.H, Math.ceil((changed.y + changed.h) * s + now.oy) + 2);
      if (x1 > x0 && y1 > y0) areas.push({ x: x0, y: y0, w: x1 - x0, h: y1 - y0 });
    }
    for (const a of areas) this.paintArea(a, now);
    this.last = now;
  }

  /** Board area touched by the difference between two states. */
  private changes(a: EditorState, b: EditorState): Rect | null {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    const grow = (e: BoardElement) => {
      const r = paintBounds(e);
      x0 = Math.min(x0, r.x); y0 = Math.min(y0, r.y);
      x1 = Math.max(x1, r.x + r.w); y1 = Math.max(y1, r.y + r.h);
    };
    const p = a.elements, q = b.elements;
    if (p !== q) {
      let i = 0;
      while (i < p.length && i < q.length && p[i] === q[i]) i++;
      let j = p.length, k = q.length;
      while (j > i && k > i && p[j - 1] === q[k - 1]) { j--; k--; }
      if (j - i === k - i) {
        for (let n = i; n < j; n++) if (p[n] !== q[n]) { grow(p[n]); grow(q[n]); }
      } else {
        for (let n = i; n < j; n++) grow(p[n]);
        for (let n = i; n < k; n++) grow(q[n]);
      }
    }
    if (a.editing !== b.editing) {
      for (const id of [a.editing, b.editing]) {
        const e = id && q.find((x) => x.id === id);
        if (e) grow(e);
      }
    }
    return x1 >= x0 ? { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } : null;
  }

  private paintArea(a: Rect, at: Painted) {
    const { sc } = this;
    const { state: st, s, ox, oy } = at;
    sc.save();
    sc.setTransform(1, 0, 0, 1, 0, 0);
    sc.beginPath();
    sc.rect(a.x, a.y, a.w, a.h);
    sc.clip();
    sc.fillStyle = BOARD_BG[st.theme];
    sc.fillRect(a.x, a.y, a.w, a.h);
    this.paintGrid(a, at);
    sc.setTransform(s, 0, 0, s, ox, oy);
    const area: Rect = { x: (a.x - ox) / s, y: (a.y - oy) / s, w: a.w / s, h: a.h / s };
    const o = { theme: st.theme, board: BOARD_BG[st.theme], images: this.images, scale: s, hideTextOf: st.editing };
    let n = 0;
    for (const e of st.elements) {
      if (!intersects(area, paintBounds(e))) continue;
      paintElement(sc, e, o);
      n++;
    }
    this.stats.painted = n;
    sc.restore();
  }

  private paintGrid(a: Rect, { state: st, s, ox, oy }: Painted) {
    const { grid, gridSize } = st.settings;
    if (grid === 'none') return;
    const { sc } = this;
    let step = gridSize * s;
    while (step < 13 * this.dpr) step *= 5;
    const i0 = Math.floor((a.x - ox) / step), i1 = Math.ceil((a.x + a.w - ox) / step);
    const j0 = Math.floor((a.y - oy) / step), j1 = Math.ceil((a.y + a.h - oy) / step);
    const [major, minor] = GRID[st.theme];
    if (grid === 'dots') {
      const r = Math.max(1, Math.round(1.4 * this.dpr));
      sc.fillStyle = major;
      sc.beginPath();
      for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) sc.rect(Math.round(ox + i * step) - (r >> 1), Math.round(oy + j * step) - (r >> 1), r, r);
      sc.fill();
      return;
    }
    const w = Math.max(1, Math.round(this.dpr));
    for (const pass of [false, true]) {
      sc.fillStyle = pass ? major : minor;
      for (let i = i0; i <= i1; i++) if ((i % 5 === 0) === pass) sc.fillRect(Math.round(ox + i * step), a.y, w, a.h);
      for (let j = j0; j <= j1; j++) if ((j % 5 === 0) === pass) sc.fillRect(a.x, Math.round(oy + j * step), a.w, w);
    }
  }

  private paintOverlay() {
    const { oc, ed, overlay: o } = this;
    const st = ed.state;
    const accent = ACCENT[st.theme];
    oc.setTransform(1, 0, 0, 1, 0, 0);
    oc.clearRect(0, 0, this.W, this.H);
    const s = st.view.zoom * this.dpr;

    if (o.ink) {
      oc.setTransform(s, 0, 0, s, Math.round(-st.view.x * s), Math.round(-st.view.y * s));
      oc.globalAlpha = o.ink.opacity;
      oc.lineCap = oc.lineJoin = 'round';
      const c = css(o.ink.color, st.theme);
      if (o.ink.fill) { oc.fillStyle = c; oc.fill(o.ink.path); }
      else { oc.strokeStyle = c; oc.lineWidth = o.ink.width; oc.stroke(o.ink.path); }
      oc.globalAlpha = 1;
    }

    oc.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    oc.lineCap = 'butt';
    oc.strokeStyle = accent;
    oc.lineWidth = 1.25;
    const trace = (pts: Pt[]) => {
      oc.beginPath();
      pts.forEach((p, i) => { const q = ed.toScreen(p); if (i) oc.lineTo(q.x, q.y); else oc.moveTo(q.x, q.y); });
      oc.closePath();
      oc.stroke();
    };
    const dot = (p: Pt, r: number, fill: string) => {
      oc.beginPath();
      oc.arc(p.x, p.y, r, 0, Math.PI * 2);
      oc.fillStyle = fill;
      oc.fill();
      oc.stroke();
    };
    const surface = st.theme === 'dark' ? '#1b211f' : '#ffffff';

    const f = selectionFrame(ed);
    if (f) {
      if (f.locked) oc.setLineDash([4, 4]);
      if (!f.single) {
        oc.globalAlpha = 0.45;
        for (const e of ed.selection()) if (e.type !== 'line') trace(corners(e, e.rotation));
        oc.globalAlpha = 1;
      }
      if (f.single?.type !== 'line') trace(corners(f.box, f.rotation));
      oc.setLineDash([]);
      if (f.locked) {
        const p = ed.toScreen(corners(f.box, f.rotation)[1]);
        this.lockBadge(p.x + 12, p.y - 12, accent, surface);
      }
      if (!o.busy) {
        for (const h of f.handles) {
          if (h.id.startsWith('link')) { oc.globalAlpha = 0.9; dot(h, 4, accent); oc.globalAlpha = 1; }
          else if (h.id === 'start' || h.id === 'end') dot(h, 5.5, surface);
          else if (h.id === 'rotate') {
            dot(h, 7.5, surface);
            oc.beginPath();
            oc.arc(h.x, h.y, 3.4, -0.3, 4.4);
            oc.stroke();
          } else {
            oc.beginPath();
            oc.roundRect(h.x - 4.5, h.y - 4.5, 9, 9, 2.5);
            oc.fillStyle = surface;
            oc.fill();
            oc.stroke();
          }
        }
      }
    }
    if (o.bindTo) {
      const { el, port } = o.bindTo;
      oc.lineWidth = 2;
      trace(outlineOf(el));
      oc.lineWidth = 1.25;
      portsOf(el).forEach((q, i) => dot(ed.toScreen(portPoint(el, q)), i === port ? 6.5 : 4, i === port ? accent : surface));
    }
    if (o.guides.length) {
      oc.strokeStyle = '#e0449a';
      oc.lineWidth = 1;
      oc.beginPath();
      for (const g of o.guides) {
        const a = ed.toScreen({ x: g.x1, y: g.y1 }), b = ed.toScreen({ x: g.x2, y: g.y2 });
        oc.moveTo(a.x, a.y);
        oc.lineTo(b.x, b.y);
      }
      oc.stroke();
    }
    if (o.marquee) {
      const a = ed.toScreen(o.marquee);
      const z = st.view.zoom;
      oc.strokeStyle = oc.fillStyle = accent;
      oc.lineWidth = 1;
      oc.globalAlpha = 0.1;
      oc.fillRect(a.x, a.y, o.marquee.w * z, o.marquee.h * z);
      oc.globalAlpha = 1;
      oc.strokeRect(a.x, a.y, o.marquee.w * z, o.marquee.h * z);
    }
    if (o.eraser) {
      oc.strokeStyle = st.theme === 'dark' ? '#c9d4cf' : '#4a5853';
      oc.lineWidth = 1.25;
      oc.beginPath();
      oc.arc(o.eraser.p.x, o.eraser.p.y, o.eraser.r, 0, Math.PI * 2);
      oc.stroke();
    }
  }

  private lockBadge(x: number, y: number, accent: string, surface: string) {
    const { oc } = this;
    oc.beginPath();
    oc.arc(x, y, 9, 0, Math.PI * 2);
    oc.fillStyle = accent;
    oc.fill();
    oc.save();
    oc.strokeStyle = oc.fillStyle = surface;
    oc.lineWidth = 1.4;
    oc.fillRect(x - 3.5, y - 0.8, 7, 5);
    oc.beginPath();
    oc.arc(x, y - 1, 2.2, Math.PI, 0);
    oc.stroke();
    oc.restore();
  }
}
